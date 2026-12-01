import { $, checkA11y, expectNoTraces, open, press } from '../support/helpers';

const TOKEN = 'T'.repeat(43);
const W = '/facilitator/workspaces/w1';
const C = `${W}/customers/c1`;
const JUSTIFICATION = 'Saldo inicial do exercício';
const BLOCK_REASON = 'Uso fora do combinado';

const session = {
  identityId: 'i', profile: 'FACILITATOR', workspaceId: null, passwordChangeRequired: false,
  idleExpiresAt: '2026-01-01T00:00:00.000Z', absoluteExpiresAt: '2026-01-01T00:00:00.000Z',
};
const api = (method: 'GET' | 'POST', path: string, reply: object) => cy.intercept(method, `/api/v1${path}`, reply);
const account = (balance: string, status = 'ACTIVE', history: object[] = []) => ({
  body: { workspaceId: 'w1', customerId: 'c1', accountId: 'a1', status, integrityHold: false, balance, history },
});
const entry = { entryId: 'e1', operationId: 'o1', type: 'EDUCATIONAL_CREDIT', modality: null, direction: 'CREDIT', amount: '150.07', status: 'COMPLETED', reversesOperationId: null, occurredAt: '2026-11-29T12:00:00.000Z' };

beforeEach(() => {
  api('GET', '/auth/csrf', { body: { csrfToken: TOKEN } });
  api('GET', '/auth/me', { body: session });
  api('GET', W, { body: { workspaceId: 'w1', alias: 'turma-a', modality: 'ISOLATED', status: 'ACTIVE', enrollment: { active: false, revision: 0, required: false } } });
  api('GET', `${W}/customers?offset=0`, { body: { items: [{ customerId: 'c1', email: 'ana@example.test', status: 'ACTIVE' }], nextOffset: null } });
});

describe('conta do cliente', () => {
  it('da lista à conta só com o teclado; crédito confirmado com a chave e sem rastro', () => {
    let accountReads = 0;
    cy.intercept('GET', `/api/v1${C}/account`, (request) => {
      accountReads += 1;
      request.reply(accountReads === 1 ? account('0.00') : account('150.07'));
    });
    let statementReads = 0;
    cy.intercept('GET', `/api/v1${C}/account/statement`, (request) => {
      statementReads += 1;
      request.reply({ body: { accountId: 'a1', items: statementReads === 1 ? [] : [entry], nextCursor: null } });
    });
    api('POST', `${C}/account/educational-credits`, { statusCode: 201, body: { creditId: 'k', operationId: 'o', workspaceId: 'w1', customerId: 'c1', accountId: 'a1', amount: '150.07', replayed: false } }).as('credit');

    open('/facilitador/workspaces/w1');
    cy.get($('customer-account-link')).focus();
    press('Enter');
    cy.location('pathname').should('eq', '/facilitador/workspaces/w1/clientes/c1');
    cy.focused().should('match', 'h1').and('have.text', 'Conta do cliente');
    cy.get($('customer-label')).should('have.text', 'Cliente: ana@example.test');
    cy.get($('menu-customers')).should('have.attr', 'aria-current', 'page');
    cy.get($('balance')).should('have.text', 'R$ 0,00');
    checkA11y();
    cy.get($('field-credit-amount')).type('150,07');
    cy.get($('field-credit-justification')).type(`${JUSTIFICATION}{enter}`);
    cy.get($('dialog')).should('be.visible');
    cy.get($('confirm-question')).should('have.text', 'Conceder R$ 150,07 a ana@example.test? O crédito não pode ser desfeito.');
    checkA11y();
    cy.get($('confirm')).click();
    cy.wait('@credit').then(({ request }) => {
      expect(request.headers['idempotency-key']).to.match(/^[A-Za-z0-9_-]{22}$/);
      expect(request.headers['x-csrf-token']).to.equal(TOKEN);
      expect(request.body).to.deep.equal({ amount: '150.07', justification: JUSTIFICATION });
      expectNoTraces([request.headers['idempotency-key'] as string, JUSTIFICATION, 'ana@example.test']);
    });
    cy.get($('credit-notice')).should('have.text', 'Crédito de R$ 150,07 concedido.');
    cy.get($('balance')).should('have.text', 'R$ 150,07');
    cy.get($('statement-item')).should('have.length', 1);
    checkA11y();
  });

  it('bloqueio com justificativa e confirmação; diálogo devolve o foco ao cancelar', () => {
    let reads = 0;
    cy.intercept('GET', `/api/v1${C}/account`, (request) => {
      reads += 1;
      request.reply(reads === 1 ? account('10.00') : account('10.00', 'BLOCKED', [{ fromStatus: 'ACTIVE', toStatus: 'BLOCKED', justification: BLOCK_REASON, changedBy: 'f', changedAt: '2026-11-29T12:00:00.000Z' }]));
    });
    api('GET', `${C}/account/statement`, { body: { accountId: 'a1', items: [], nextCursor: null } });
    api('POST', `${C}/account/block`, { body: { workspaceId: 'w1', customerId: 'c1', accountId: 'a1', status: 'BLOCKED' } }).as('block');

    open('/facilitador/workspaces/w1/clientes/c1');
    cy.get($('field-status-justification')).type(BLOCK_REASON);
    cy.get($('change-status')).focus().type('{enter}');
    cy.get($('dialog')).should('be.visible');
    cy.get($('dialog')).trigger('cancel');
    cy.get($('dialog')).should('not.exist');
    cy.focused().should('have.attr', 'data-testid', 'change-status');
    cy.get($('change-status')).click();
    cy.get($('confirm')).click();
    cy.wait('@block').its('request.body').should('deep.equal', { justification: BLOCK_REASON });
    cy.get($('account-status')).should('have.text', 'Bloqueada');
    cy.get($('history-item')).should('contain.text', BLOCK_REASON);
    cy.get($('credit-form')).should('not.exist');
    cy.get($('change-status')).should('have.text', 'Desbloquear conta');
    checkA11y();
    expectNoTraces([BLOCK_REASON]);
  });

  it('cliente sem conta', () => {
    api('GET', `${C}/account`, { statusCode: 404, headers: { 'content-type': 'application/problem+json' }, body: { status: 404, code: 'RESOURCE_NOT_FOUND', correlationId: 'corr-12345678' } });
    open('/facilitador/workspaces/w1/clientes/c1');
    cy.get($('no-account')).should('be.visible');
    cy.get($('customer-label')).should('have.text', 'Cliente: este cliente');
    checkA11y();
  });
});
