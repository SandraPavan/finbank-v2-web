import { $, checkA11y, expectNoTraces, open, press } from '../support/helpers';

const TOKEN = 'T'.repeat(43);
const W = '/facilitator/workspaces/w1';
const OCC = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

const session = {
  identityId: 'i', profile: 'FACILITATOR', workspaceId: null, passwordChangeRequired: false,
  idleExpiresAt: '2026-01-01T00:00:00.000Z', absoluteExpiresAt: '2026-01-01T00:00:00.000Z',
};
const api = (method: 'GET' | 'POST', path: string, reply: object) => cy.intercept(method, `/api/v1${path}`, reply);
const scheduler = (paused: boolean) => ({ workspaceId: 'w1', paused, changedAt: paused ? '2027-02-06T12:00:00.000Z' : null, lastCycleAt: '2027-02-05T12:00:00.000Z', activeClaims: 1 });
const recovery = (suspended: boolean) => ({
  series: suspended ? 1 : 2, attempts: suspended ? 3 : 0, lastFailureClass: 'TIMEOUT', lastFailureAt: '2027-02-05T12:00:00.000Z', nextAttemptAt: null,
  suspended, suspendedAt: suspended ? '2027-02-05T12:00:00.000Z' : null, suspensionReason: suspended ? 'EXHAUSTED' : null,
});
const occurrence = (suspended: boolean) => ({
  occurrenceId: OCC, authorizationId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', competence: '2027-02', dueDate: '2027-02-05', amount: '10.00', currency: 'BRL',
  status: 'DUE', statusChangedBy: null, createdAt: '2027-01-02T12:00:00.000Z', statusChangedAt: null, amountChangedAt: null, operationId: null, rejectionReason: null,
  recovery: recovery(suspended), authorization: { description: 'Academia', payerEmail: 'pagador@example.test', receiverEmail: 'recebedor@example.test' },
});

beforeEach(() => {
  api('GET', '/auth/csrf', { body: { csrfToken: TOKEN } });
  api('GET', '/auth/me', { body: session });
  api('GET', W, { body: { workspaceId: 'w1', alias: 'turma-a', modality: 'ISOLATED', status: 'ACTIVE', enrollment: { active: false, revision: 0, required: false } } });
  api('GET', `${W}/customers?offset=0`, { body: { items: [], nextOffset: null } });
});

describe('PIX Automático da turma', () => {
  it('do menu à pausa e à varredura só com o teclado: diálogo, resultado anunciado e estado relido', () => {
    let reads = 0;
    cy.intercept('GET', `/api/v1${W}/scheduler`, (request) => {
      reads += 1;
      request.reply({ body: scheduler(reads > 1) });
    });
    api('GET', `${W}/pix/automatic/occurrences`, { body: { items: [], nextCursor: null } });
    api('POST', `${W}/scheduler/pause`, { body: scheduler(true) }).as('pause');
    api('POST', `${W}/scheduler/rescan`, { body: { generated: 1, due: 2, scheduled: 0 } }).as('rescan');

    open('/facilitador/workspaces/w1');
    cy.get($('menu-pix-automatic')).focus();
    press('Enter');
    cy.location('pathname').should('eq', '/facilitador/workspaces/w1/pix-automatico');
    cy.focused().should('match', 'h1').and('have.text', 'PIX Automático da turma');
    cy.get($('menu-pix-automatic')).should('have.attr', 'aria-current', 'page');
    cy.get($('processing-status')).should('have.text', 'Ativo');
    cy.get($('fac-occurrences-empty')).should('be.visible');
    checkA11y();

    cy.get($('processing-pause')).focus().type('{enter}');
    cy.get($('dialog')).should('be.visible');
    cy.get($('dialog-question')).should('contain.text', 'A execução em curso termina normalmente.');
    checkA11y();
    cy.get($('dialog-confirm')).focus().type('{enter}');
    cy.wait('@pause').then(({ request }) => {
      expect(request.headers['x-csrf-token']).to.equal(TOKEN);
      expect(request.body).to.equal('');
    });
    cy.get($('fac-action-result')).should('contain.text', 'Processamento pausado.');
    cy.focused().should('have.attr', 'data-testid', 'fac-action-result');
    cy.get($('processing-status')).should('contain.text', 'Pausado');
    cy.get($('processing-resume')).should('be.visible');

    cy.get($('processing-rescan')).focus().type('{enter}');
    cy.wait('@rescan');
    cy.get($('dialog')).should('not.exist');
    cy.get($('fac-action-result')).should('contain.text', 'Varredura feita: 1 competência(s) gerada(s), 2 vencida(s) e 0 agendada(s).');
    cy.get($('fac-action-note')).should('have.text', 'A turma está pausada: nada será pago até a retomada.');
    expectNoTraces([TOKEN]);
    checkA11y();
  });

  it('nova série para competência suspensa: Voltar devolve o foco; confirmada relê a lista', () => {
    let lists = 0;
    cy.intercept('GET', `/api/v1${W}/pix/automatic/occurrences`, (request) => {
      lists += 1;
      request.reply({ body: { items: [occurrence(lists === 1)], nextCursor: null } });
    });
    api('GET', `${W}/scheduler`, { body: scheduler(false) });
    api('POST', `${W}/pix/automatic/occurrences/${OCC}/retry`, { body: occurrence(false) }).as('retry');

    open('/facilitador/workspaces/w1/pix-automatico');
    cy.get($('fac-occurrence-parties')).should('contain.text', 'De pagador@example.test para recebedor@example.test');
    cy.get($('fac-occurrence-suspended')).should('contain.text', 'Suspensa: tentativas esgotadas.');
    checkA11y();
    cy.get($('fac-occurrence-retry')).focus().type('{enter}');
    cy.get($('dialog')).should('be.visible').and('contain.text', 'Nova série para a competência 02/2027?');
    cy.get($('dialog-cancel')).focus().type('{enter}');
    cy.get($('dialog')).should('not.exist');
    cy.focused().should('have.attr', 'data-testid', 'fac-occurrence-retry');

    cy.get($('fac-occurrence-retry')).focus().type('{enter}');
    cy.get($('dialog-confirm')).focus().type('{enter}');
    cy.wait('@retry');
    cy.get($('fac-action-result')).should('contain.text', 'Nova série pedida.');
    cy.get($('fac-occurrence-retry')).should('not.exist');
    cy.get($('fac-occurrence-recovery')).should('contain.text', 'Série 2');
    checkA11y();
  });
});
