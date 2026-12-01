import { $, checkA11y, expectNoTraces, open, press } from '../support/helpers';

const TOKEN = 'T'.repeat(43);
const W = '/facilitator/workspaces/w1';

const session = {
  identityId: 'i', profile: 'FACILITATOR', workspaceId: null, passwordChangeRequired: false,
  idleExpiresAt: '2026-01-01T00:00:00.000Z', absoluteExpiresAt: '2026-01-01T00:00:00.000Z',
};
const api = (method: 'GET' | 'POST', path: string, reply: object) => cy.intercept(method, `/api/v1${path}`, reply);
const divergences = [
  { type: 'BALANCE_MISMATCH', accountId: 'a1', customerId: 'c1', recorded: '50.07', ledger: '50.00', difference: '0.07' },
  { type: 'WORKSPACE_TOTAL_NONZERO', total: '0.07' },
];
const run = { runId: 'r1', workspaceId: 'w1', purpose: 'CHECK', triggeredBy: 'FACILITATOR', consistent: false, accountCount: 3, operationCount: 4, divergences, createdAt: '2026-11-30T15:00:00.000Z' };
const hold = (extra: object = {}) => ({
  holdId: 'h1', scope: 'ACCOUNT', accountId: 'a1', customerId: 'c1', reason: 'BALANCE_MISMATCH', originRunId: 'r1', createdAt: '2026-11-30T15:00:00.000Z',
  status: 'ACTIVE', releasedAt: null, releaseRunId: null, releaseJustification: null, ...extra,
});

beforeEach(() => {
  api('GET', '/auth/csrf', { body: { csrfToken: TOKEN } });
  api('GET', '/auth/me', { body: session });
  api('GET', W, { body: { workspaceId: 'w1', alias: 'turma-a', modality: 'ISOLATED', status: 'ACTIVE', enrollment: { active: false, revision: 0, required: false } } });
  api('GET', `${W}/customers?offset=0`, { body: { items: [], nextOffset: null } });
});

describe('integridade da turma', () => {
  it('do menu à reconciliação só com o teclado: diálogo, resultado divergente anunciado e bloqueios recarregados, sem rastro', () => {
    let holdReads = 0;
    cy.intercept('GET', `/api/v1${W}/integrity-holds?status=ACTIVE`, (request) => {
      holdReads += 1;
      request.reply({ body: { items: holdReads === 1 ? [] : [hold(), hold({ holdId: 'h2', scope: 'WORKSPACE', accountId: null, customerId: null, reason: 'WORKSPACE_TOTAL_NONZERO' })], nextCursor: null } });
    });
    api('GET', `${W}/reconciliations`, { body: { items: [], nextCursor: null } });
    api('POST', `${W}/reconciliations`, { statusCode: 201, body: { run, createdHolds: [hold()] } }).as('reconcile');

    open('/facilitador/workspaces/w1');
    cy.get($('menu-integrity')).focus();
    press('Enter');
    cy.location('pathname').should('eq', '/facilitador/workspaces/w1/integridade');
    cy.focused().should('match', 'h1').and('have.text', 'Integridade da turma');
    cy.get($('menu-integrity')).should('have.attr', 'aria-current', 'page');
    cy.get($('holds-empty')).should('be.visible');
    checkA11y();
    cy.get($('reconcile')).focus().type('{enter}');
    cy.get($('dialog')).should('be.visible');
    cy.get($('confirm-question')).should('contain.text', 'a turma inteira fica congelada');
    checkA11y();
    cy.get($('confirm')).click();
    cy.wait('@reconcile').then(({ request }) => {
      expect(request.headers['x-csrf-token']).to.equal(TOKEN);
      expect(request.body).to.equal('');
    });
    cy.get($('reconcile-divergent')).should('have.text', 'Divergências encontradas: 2. Bloqueios criados: 1.');
    cy.focused().should('have.attr', 'data-testid', 'reconcile-result');
    cy.get($('divergence-difference')).should('have.text', 'R$ 0,07');
    cy.get($('hold')).should('have.length', 2);
    cy.get('button, a').each((element) => {
      expect(element.text()).not.to.match(/liberar|desbloquear/i);
    });
    expectNoTraces(['50.07', 'BALANCE_MISMATCH', 'r1', 'h1']);
    checkA11y();
  });

  it('cancelar o diálogo devolve o foco ao botão e não envia nada', () => {
    api('GET', `${W}/integrity-holds?status=ACTIVE`, { body: { items: [], nextCursor: null } });
    api('GET', `${W}/reconciliations`, { body: { items: [run], nextCursor: null } });
    cy.intercept('POST', `/api/v1${W}/reconciliations`, () => {
      throw new Error('não devia reconciliar');
    });
    open('/facilitador/workspaces/w1/integridade');
    cy.get($('reconcile')).focus().type('{enter}');
    cy.get($('dialog')).trigger('cancel');
    cy.get($('dialog')).should('not.exist');
    cy.focused().should('have.attr', 'data-testid', 'reconcile');
    cy.get($('run-toggle')).focus().type('{enter}');
    cy.get($('run-toggle')).should('have.attr', 'aria-expanded', 'true');
    cy.get($('divergence')).should('have.length', 2);
    checkA11y();
  });
});
