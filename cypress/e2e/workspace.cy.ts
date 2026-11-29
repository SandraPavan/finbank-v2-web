import { $, checkA11y, expectNoTraces, open, press } from '../support/helpers';

const TOKEN = 'T'.repeat(43);
const CODE = 'ABCD-EFGH-JKMN';
const W = '/facilitator/workspaces/w1';

const session = {
  identityId: 'i', profile: 'FACILITATOR', workspaceId: null, passwordChangeRequired: false,
  idleExpiresAt: '2026-01-01T00:00:00.000Z', absoluteExpiresAt: '2026-01-01T00:00:00.000Z',
};
const problem = (statusCode: number, code: string) => ({
  statusCode, headers: { 'content-type': 'application/problem+json' }, body: { status: statusCode, code, correlationId: 'corr-12345678' },
});
const api = (method: 'GET' | 'POST' | 'PATCH' | 'DELETE', path: string, reply: object) => cy.intercept(method, `/api/v1${path}`, reply);
const workspace = (id: string, alias: string, extra: object = {}) => ({
  workspaceId: id, alias, modality: 'ISOLATED', status: 'ACTIVE', enrollment: { active: false, revision: 0, required: false }, ...extra,
});
const request = (n: number) => ({
  requestId: `r${n}`, status: 'PENDING', name: `Pessoa ${n}`, email: `p${n}@example.test`, businessDate: '2030-06-15', createdAt: '2026-11-29T12:00:00.000Z', decidedAt: null,
});

beforeEach(() => {
  api('GET', '/auth/csrf', { body: { csrfToken: TOKEN } });
  api('GET', '/auth/me', { body: session });
  api('GET', W, { body: workspace('w1', 'turma-a') });
  api('GET', `${W}/customers?offset=0`, { body: { items: [], nextOffset: null } });
  api('GET', `${W}/onboarding-policy`, { body: { workspaceId: 'w1', mode: 'AUTOMATIC', revision: 0 } });
  api('GET', `${W}/clock`, { body: { workspaceId: 'w1', date: '2030-06-15', revision: 0, timeZone: 'America/Sao_Paulo' } });
});

describe('turma', () => {
  it('menu da turma só com o teclado, com a página atual indicada', () => {
    api('GET', `${W}/onboarding-requests?status=PENDING&offset=0`, { body: { items: [request(1)], nextOffset: null } });
    open('/facilitador/workspaces/w1');
    cy.get($('menu-customers')).should('have.attr', 'aria-current', 'page');
    checkA11y();
    cy.get($('menu-requests')).focus();
    press('Enter');
    cy.location('pathname').should('eq', '/facilitador/workspaces/w1/solicitacoes');
    cy.focused().should('match', 'h1').and('have.text', 'Solicitações');
    cy.get($('menu-requests')).should('have.attr', 'aria-current', 'page');
    cy.get($('request')).should('have.length', 1);
    checkA11y();
    cy.get($('menu-settings')).focus();
    press('Enter');
    cy.focused().should('match', 'h1').and('have.text', 'Configurações da turma');
    cy.get($('clock-date')).should('have.text', 'Data atual: 15/06/2030');
    checkA11y();
  });

  it('código de inscrição: diálogo prende o foco, código uma vez e sem rastro', () => {
    api('POST', `${W}/enrollment-code`, { body: { workspaceId: 'w1', active: true, revision: 1, required: false, code: CODE } }).as('issue');
    open('/facilitador/workspaces/w1/configuracoes');
    cy.get($('issue-code')).click();
    cy.get($('dialog')).should('be.visible');
    checkA11y();
    cy.get($('confirm')).click();
    cy.wait('@issue').its('request.headers').should('include', { 'x-csrf-token': TOKEN });
    cy.get($('enrollment-code')).should('have.text', CODE);
    cy.focused().should('have.attr', 'data-testid', 'copy');
    checkA11y();
    expectNoTraces([CODE]);
    cy.get($('dialog')).trigger('cancel');
    cy.get($('dialog')).should('not.exist');
    cy.contains(CODE).should('not.exist');
    cy.focused().should('have.attr', 'data-testid', 'issue-code').and('have.text', 'Gerar novo código');
    cy.get($('enrollment-status')).should('have.text', 'Há um código vigente.');
  });

  it('política, relógio e conflito', () => {
    api('PATCH', `${W}/onboarding-policy`, problem(409, 'ONBOARDING_POLICY_CONFLICT')).as('policy');
    api('PATCH', `${W}/clock`, { body: { workspaceId: 'w1', date: '2031-01-01', revision: 1, timeZone: 'America/Sao_Paulo' } }).as('clock');
    open('/facilitador/workspaces/w1/configuracoes');
    cy.get($('mode-manual')).check();
    cy.get($('save-policy')).click();
    cy.wait('@policy').its('request.body').should('deep.equal', { baseRevision: 0, mode: 'MANUAL' });
    cy.get($('problem')).should('contain.text', 'Outra sessão alterou esta configuração.');
    checkA11y();
    cy.get($('field-new-date')).type('2031-01-01');
    cy.get($('change-clock')).click();
    cy.get($('confirm-question')).should('have.text', 'Alterar a data do ambiente para 01/01/2031?');
    cy.get($('confirm')).click();
    cy.wait('@clock').its('request.body').should('deep.equal', { baseRevision: 0, date: '2031-01-01' });
    cy.get($('clock-date')).should('have.text', 'Data atual: 01/01/2031');
    checkA11y();
  });

  it('aprovar e rejeitar com confirmação', () => {
    api('GET', `${W}/onboarding-requests?status=PENDING&offset=0`, { body: { items: [request(1), request(2)], nextOffset: null } });
    api('POST', `${W}/onboarding-requests/r1/approve`, { body: { workspaceId: 'w1', requestId: 'r1', status: 'APPROVED' } }).as('approve');
    api('POST', `${W}/onboarding-requests/r2/reject`, { body: { workspaceId: 'w1', requestId: 'r2', status: 'REJECTED' } }).as('reject');
    open('/facilitador/workspaces/w1/solicitacoes');
    cy.get($('approve')).first().click();
    cy.get($('confirm-question')).should('contain.text', 'Aprovar Pessoa 1');
    cy.get($('confirm')).click();
    cy.wait('@approve');
    cy.get($('request-status')).first().should('have.text', 'Aprovada');
    cy.get($('reject')).click();
    cy.get($('confirm')).click();
    cy.wait('@reject');
    cy.get($('request-status')).eq(1).should('have.text', 'Rejeitada');
    cy.get($('approve')).should('not.exist');
    checkA11y();
  });

  it('duas abas em turmas diferentes não se misturam; turma arquivada só consulta', () => {
    api('GET', '/facilitator/workspaces/w2', { body: workspace('w2', 'turma-b', { status: 'ARCHIVED' }) });
    api('GET', '/facilitator/workspaces/w2/onboarding-policy', { body: { workspaceId: 'w2', mode: 'MANUAL', revision: 3 } });
    api('GET', '/facilitator/workspaces/w2/clock', { body: { workspaceId: 'w2', date: '2040-01-01', revision: 2, timeZone: 'America/Sao_Paulo' } });
    open('/facilitador/workspaces/w2/configuracoes');
    cy.get($('alias')).should('have.text', 'Turma turma-b');
    cy.get($('workspace-archived')).should('be.visible');
    cy.get($('save-policy')).should('not.exist');
    cy.get($('clock-date')).should('have.text', 'Data atual: 01/01/2040');
    checkA11y();
    cy.get($('menu-customers')).should('have.attr', 'href', '/facilitador/workspaces/w2');
  });
});
