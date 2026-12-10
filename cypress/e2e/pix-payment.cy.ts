import { $, checkA11y, expectNoTraces, open, press } from '../support/helpers';

const TOKEN = 'T'.repeat(43);
const KEY_REF = '44444444-4444-4444-8444-444444444444';
const PAYMENT = '55555555-5555-4555-8555-555555555555';
const session = { identityId: 'i', profile: 'CUSTOMER', workspaceId: 'w', passwordChangeRequired: false, idleExpiresAt: '2026-01-01T00:00:00.000Z', absoluteExpiresAt: '2026-01-01T00:00:00.000Z' };
const api = (method: 'GET' | 'POST', path: string, reply: object) => cy.intercept(method, `/api/v1${path}`, reply);
const payment = (extra: object = {}) => ({
  paymentId: PAYMENT, status: 'COMPLETED', rejectionReason: null, modality: 'PIX_KEY', keyType: 'CPF', amount: '150.07', currency: 'BRL',
  recipient: { name: 'Ana Souza', document: '***.982.247-**' }, createdAt: '2026-11-30T15:00:00.000Z', ...extra,
});

beforeEach(() => {
  api('GET', '/auth/csrf', { body: { csrfToken: TOKEN } });
  api('GET', '/auth/me', { body: session });
  api('GET', '/accounts/me', { body: { accountId: 'a1', status: 'ACTIVE', integrityHold: false, balance: '200.00', currency: 'BRL' } });
  api('GET', '/accounts/me/statement*', { body: { accountId: 'a1', items: [], nextCursor: null } });
});

describe('PIX por chave', () => {
  it('da área do cliente ao comprovante, só com o teclado; resposta perdida repetida com a mesma chave', () => {
    api('POST', '/pix/payments/preview', { body: { keyType: 'CPF', keyRef: KEY_REF, amount: '150.07', currency: 'BRL', recipient: { name: 'Ana Souza', document: '***.982.247-**' } } }).as('preview');
    let attempt = 0;
    cy.intercept('POST', '/api/v1/pix/payments', (request) => {
      attempt += 1;
      if (attempt === 1) {
        // Resposta perdida no caminho (gateway): o resultado é desconhecido para a interface.
        request.reply({ statusCode: 503, body: '' });
        return;
      }
      request.reply({ statusCode: 200, body: payment() });
    }).as('confirm');
    api('GET', `/pix/payments/${PAYMENT}`, { body: payment() });

    open('/inicio');
    cy.get($('pix-payment-link')).focus();
    press('Enter');
    cy.location('pathname').should('eq', '/inicio/pix');
    cy.focused().should('match', 'h1').and('contain.text', 'Fazer PIX');
    checkA11y();
    cy.get($('pix-type-CPF')).focus().check();
    cy.get($('field-pix-key')).focus().type('529.982.247-25');
    cy.get($('field-pix-amount')).focus().type('150,07');
    cy.get($('pix-review')).focus().type('{enter}');
    cy.wait('@preview').its('request.body').should('deep.equal', { keyType: 'CPF', key: '529.982.247-25', amount: '150.07' });
    cy.get($('pix-recipient')).should('have.text', 'Ana Souza');
    checkA11y();
    cy.get($('pix-confirm')).focus().type('{enter}');
    cy.get($('pix-unknown')).should('contain.text', 'O PIX pode ter sido feito');
    cy.get($('pix-confirm')).focus().type('{enter}');
    cy.wait('@confirm');
    cy.wait('@confirm').then(({ request }) => {
      expect(request.body).to.deep.equal({ keyType: 'CPF', key: '529.982.247-25', amount: '150.07', keyRef: KEY_REF });
      expect(request.headers['idempotency-key']).to.match(/^[A-Za-z0-9_-]{22}$/);
    });
    cy.get($('pix-replayed')).should('exist');
    cy.get($('pix-completed')).should('have.text', 'PIX de R$ 150,07 concluído.');
    checkA11y();
    cy.get($('pix-receipt-link')).focus();
    press('Enter');
    cy.location('pathname').should('eq', `/inicio/pix/${PAYMENT}`);
    cy.get($('pix-receipt-amount')).should('have.text', 'R$ 150,07');
    checkA11y();
    expectNoTraces(['529.982.247-25', '52998224725', KEY_REF, 'Ana Souza']);
  });

  it('erros juntos com o foco no primeiro; revisão e Alterar levam o foco junto, só com o teclado', () => {
    api('POST', '/pix/payments/preview', { body: { keyType: 'CPF', keyRef: KEY_REF, amount: '150.07', currency: 'BRL', recipient: { name: 'Ana Souza', document: '***.982.247-**' } } });
    open('/inicio/pix');
    cy.get($('pix-review')).focus().type('{enter}');
    cy.get($('error-pix-type')).should('have.text', 'Escolha o tipo de chave.');
    cy.get($('error-pix-key')).should('have.text', 'Informe a chave PIX.');
    cy.get($('error-pix-amount')).should('exist');
    cy.focused().should('have.attr', 'data-testid', 'pix-type-CPF');
    checkA11y();
    cy.get($('pix-type-CPF')).check();
    cy.get($('pix-review')).focus().type('{enter}');
    cy.focused().should('have.attr', 'data-testid', 'field-pix-key').type('529.982.247-25');
    cy.get($('pix-review')).focus().type('{enter}');
    cy.focused().should('have.attr', 'data-testid', 'field-pix-amount').type('150,07{enter}');
    cy.focused().should('match', 'h2').and('have.text', 'Revisão');
    checkA11y();
    // Do título, o próximo Tab já é a confirmação.
    press('Tab');
    cy.focused().should('have.attr', 'data-testid', 'pix-confirm');
    cy.get($('pix-change')).focus().type('{enter}');
    cy.get($('pix-review-section')).should('not.exist');
    cy.focused().should('have.attr', 'data-testid', 'field-pix-amount').and('have.value', '150,07');
  });

  it('histórico com recusa distinta e filtro; comprovante impresso sem navegação nem botões', () => {
    api('GET', '/pix/payments', { body: { items: [payment(), payment({ paymentId: KEY_REF, status: 'REJECTED', rejectionReason: 'INSUFFICIENT_FUNDS', amount: '999.00' })], nextCursor: null } });
    api('GET', '/pix/payments?status=REJECTED', { body: { items: [], nextCursor: null } }).as('filtered');
    api('GET', `/pix/payments/${PAYMENT}`, { body: payment() });
    open('/inicio/pix/historico');
    cy.get($('pix-history-status')).eq(1).should('have.text', 'Recusado: saldo insuficiente');
    checkA11y();
    cy.get($('field-pix-history-status')).select('REJECTED');
    cy.get($('pix-history-apply')).click();
    cy.wait('@filtered');
    cy.get($('pix-history-empty')).should('have.text', 'Nenhum PIX no filtro escolhido.');
    checkA11y();
    open(`/inicio/pix/${PAYMENT}`);
    cy.get($('pix-print')).should('be.visible').and('have.attr', 'data-print', 'hide');
    checkA11y();
    // Regras de impressão aplicadas à página: navegação, botões e o que é marcado para esconder somem.
    cy.document().then((doc) => {
      const printRules = [...doc.styleSheets].flatMap((sheet) => [...sheet.cssRules])
        // A regra vem do iframe da aplicação: comparada pelo tipo, não pela classe da janela do teste.
        .filter((rule): rule is CSSMediaRule => rule.type === CSSRule.MEDIA_RULE && (rule as CSSMediaRule).media.mediaText.includes('print'))
        .map((rule) => rule.cssText).join(' ');
      for (const selector of ['header', 'nav', 'button', '[data-print="hide"]']) {
        expect(printRules).to.contain(selector);
      }
      expect(printRules).to.match(/display:\s*none/);
    });
  });

  it('extrato com período vai para a API', () => {
    api('GET', '/accounts/me/statement?from=2026-11-30', { body: { accountId: 'a1', items: [], nextCursor: null } }).as('period');
    open('/inicio');
    cy.get($('field-statement-from')).type('2026-11-30');
    cy.get($('statement-apply')).click();
    cy.wait('@period');
    cy.get($('statement-empty')).should('have.text', 'Nenhuma movimentação no período.');
    checkA11y();
  });
});
