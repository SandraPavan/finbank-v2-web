import { $, checkA11y, expectNoTraces, open, press } from '../support/helpers';
import { bigPng, blankPng, gifAsPng, qrPng } from '../support/qr-file';

const TOKEN = 'T'.repeat(43);
const KEY_ID = '33333333-3333-4333-8333-333333333333';
const KEY_REF = '44444444-4444-4444-8444-444444444444';
const PAYMENT = '55555555-5555-4555-8555-555555555555';
const CODE = '00020126330014br.gov.bcb.pix0111529982247255204000053039865406150.075802BR5914NOME DO CODIGO6009SAO PAULO62070503***6304ABCD';
const session = { identityId: 'i', profile: 'CUSTOMER', workspaceId: 'w', passwordChangeRequired: false, idleExpiresAt: '2026-01-01T00:00:00.000Z', absoluteExpiresAt: '2026-01-01T00:00:00.000Z' };
const api = (method: 'GET' | 'POST', path: string, reply: object) => cy.intercept(method, `/api/v1${path}`, reply);
const interpreted = { modality: 'STATIC', keyType: 'CPF', keyRef: KEY_REF, amount: '150.07', currency: 'BRL', recipient: { name: 'Ana Souza', document: '***.982.247-**' } };
const payment = (extra: object = {}) => ({
  paymentId: PAYMENT, status: 'COMPLETED', rejectionReason: null, modality: 'PIX_COPY_PASTE', keyType: 'CPF', amount: '120.00', currency: 'BRL',
  recipient: { name: 'Ana Souza', document: '***.982.247-**' }, createdAt: '2026-11-30T15:00:00.000Z', ...extra,
});

beforeEach(() => {
  api('GET', '/auth/csrf', { body: { csrfToken: TOKEN } });
  api('GET', '/auth/me', { body: session });
  api('GET', '/accounts/me', { body: { accountId: 'a1', status: 'ACTIVE', integrityHold: false, balance: '200.00', currency: 'BRL' } });
  api('GET', '/accounts/me/statement*', { body: { accountId: 'a1', items: [], nextCursor: null } });
  api('GET', '/pix/keys', { body: { items: [{ id: KEY_ID, type: 'CPF', value: '52998224725', status: 'ACTIVE', createdAt: '2026-11-30T15:00:00.000Z', deletedAt: null }] } });
  // Nenhuma requisição leva arquivo: só JSON.
  cy.intercept({ url: '/api/v1/**' }, (request) => {
    expect(String(request.headers['content-type'] ?? 'application/json')).to.match(/^application\/json/);
  });
});

describe('BR Code', () => {
  it('receber: gerar com valor só pelo teclado, Copia e Cola, imagem QR e cópia anunciada', () => {
    api('POST', '/pix/br-codes/generate', { body: { payload: CODE, keyType: 'CPF', key: '52998224725', amount: '150.07', merchantName: 'ANA SOUZA', merchantCity: 'SAO PAULO' } }).as('generate');
    open('/inicio');
    cy.get($('pix-receive-link')).focus();
    press('Enter');
    cy.location('pathname').should('eq', '/inicio/pix/receber');
    cy.focused().should('match', 'h1').and('contain.text', 'Receber com código');
    checkA11y();
    cy.get($('receive-key-CPF')).focus().check();
    cy.get($('field-receive-amount')).focus().type('150,07');
    cy.get($('receive-generate')).focus().type('{enter}');
    cy.wait('@generate').its('request.body').should('deep.equal', { keyId: KEY_ID, amount: '150.07' });
    cy.focused().should('contain.text', 'Código para receber');
    cy.get($('receive-code')).should('have.value', CODE);
    cy.get($('qr-image')).should('be.visible').and('have.attr', 'role', 'img');
    cy.window().then((win) => {
      cy.stub(win.navigator.clipboard, 'writeText').as('copy').resolves();
    });
    cy.get($('receive-copy')).focus().type('{enter}');
    cy.get('@copy').should('have.been.calledWith', CODE);
    cy.get($('receive-copy-status')).should('have.text', 'Código copiado.');
    checkA11y();
  });

  it('pagar por Copia e Cola só pelo teclado: revisão com o nome resolvido, valor alterado e comprovante com a modalidade', () => {
    api('POST', '/pix/br-codes/interpret', { body: interpreted }).as('interpret');
    api('POST', '/pix/payments', { statusCode: 201, body: payment() }).as('confirm');
    api('GET', `/pix/payments/${PAYMENT}`, { body: payment() });
    open('/inicio');
    cy.get($('pix-code-link')).focus();
    press('Enter');
    cy.focused().should('match', 'h1').and('contain.text', 'Pagar com código');
    cy.get($('field-pix-code')).focus().type(CODE, { delay: 0 });
    cy.get($('pix-code-read')).focus().type('{enter}');
    cy.wait('@interpret').its('request.body').should('deep.equal', { payload: CODE });
    cy.focused().should('contain.text', 'Revisão');
    // Alterar devolve o foco ao campo de origem.
    cy.get($('pix-change')).focus().type('{enter}');
    cy.get($('pix-review-section')).should('not.exist');
    cy.focused().should('have.attr', 'data-testid', 'field-pix-code').and('have.value', CODE);
    cy.get($('pix-code-read')).focus().type('{enter}');
    cy.focused().should('contain.text', 'Revisão');
    cy.get($('pix-recipient')).should('have.text', 'Ana Souza');
    cy.contains('NOME DO CODIGO').should('not.exist');
    cy.get($('field-pix-code-amount')).should('have.value', '150,07');
    checkA11y();
    cy.get($('field-pix-code-amount')).focus().clear().type('120{enter}');
    cy.wait('@confirm').then(({ request }) => {
      expect(request.body).to.deep.equal({ modality: 'PIX_COPY_PASTE', payload: CODE, amount: '120.00', keyRef: KEY_REF });
      expect(request.headers['idempotency-key']).to.match(/^[A-Za-z0-9_-]{22}$/);
    });
    cy.focused().should('contain.text', 'Resultado');
    cy.get($('pix-completed')).should('have.text', 'PIX de R$ 120,00 concluído.');
    checkA11y();
    cy.get($('pix-receipt-link')).focus();
    press('Enter');
    cy.get($('pix-receipt-modality')).should('have.text', 'PIX Copia e Cola');
    expectNoTraces([CODE, '52998224725', KEY_REF, 'Ana Souza']);
  });

  it('pagar por imagem: o QR é lido no navegador e só o texto vai para a API; imagens recusadas no campo', () => {
    api('POST', '/pix/br-codes/interpret', { body: interpreted }).as('interpret');
    api('POST', '/pix/payments', { statusCode: 201, body: payment({ modality: 'PIX_QR_STATIC', amount: '150.07' }) }).as('confirm');
    open('/inicio/pix/codigo');
    cy.get($('field-pix-code-image')).selectFile(gifAsPng);
    cy.get($('error-pix-code-image')).should('have.text', 'Escolha uma imagem PNG ou JPEG.');
    cy.focused().should('have.attr', 'data-testid', 'field-pix-code-image');
    cy.get($('field-pix-code-image')).selectFile(bigPng());
    cy.get($('error-pix-code-image')).should('have.text', 'A imagem passa de 2 MB.');
    blankPng().then((file) => {
      cy.get($('field-pix-code-image')).selectFile(file);
    });
    cy.get($('error-pix-code-image')).should('contain.text', 'Não encontramos um QR Code legível');
    checkA11y();
    qrPng(CODE).then((file) => {
      cy.get($('field-pix-code-image')).selectFile(file);
    });
    cy.wait('@interpret').its('request.body').should('deep.equal', { payload: CODE });
    cy.get($('error-pix-code-image')).should('not.exist');
    cy.get($('pix-review-modality')).should('have.text', 'PIX por QR Code');
    cy.get($('pix-confirm')).focus().type('{enter}');
    cy.wait('@confirm').its('request.body').should('deep.equal', { modality: 'PIX_QR_STATIC', payload: CODE, amount: '150.07', keyRef: KEY_REF });
    cy.get($('pix-completed')).should('exist');
    checkA11y();
  });
});
