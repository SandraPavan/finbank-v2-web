import { $, checkA11y, expectNoTraces, open, press } from '../support/helpers';

const TOKEN = 'T'.repeat(43);
const AUTH = '66666666-6666-4666-8666-666666666666';
const OCC = '77777777-7777-4777-8777-777777777777';
const NOTE = '88888888-8888-4888-8888-888888888888';
const session = { identityId: 'i', profile: 'CUSTOMER', workspaceId: 'w', passwordChangeRequired: false, idleExpiresAt: '2026-01-01T00:00:00.000Z', absoluteExpiresAt: '2026-01-01T00:00:00.000Z' };
const api = (method: 'GET' | 'POST' | 'PATCH', path: string, reply: object) => cy.intercept(method, `/api/v1${path}`, reply);
const authorization = (extra: object = {}) => ({
  authorizationId: AUTH, role: 'RECEIVER', status: 'PENDING', statusChangedBy: null, frequency: 'MONTHLY', description: 'Mensalidade do curso',
  defaultAmount: '10.00', suggestedLimit: '20.00', approvedLimit: null, currency: 'BRL', dueDay: 5, startDate: '2027-01-10', endDate: null,
  counterpart: { name: 'p***@exemplo.test', document: null }, createdAt: '2026-12-01T12:00:00.000Z', statusChangedAt: null, ...extra,
});
const occurrence = (extra: object = {}) => ({
  occurrenceId: OCC, authorizationId: AUTH, competence: '2027-02', dueDate: '2027-02-05', amount: '10.00', currency: 'BRL', status: 'SCHEDULED',
  operationId: null, rejectionReason: null, ...extra,
});
const empty = { body: { items: [], nextCursor: null } };

beforeEach(() => {
  api('GET', '/auth/csrf', { body: { csrfToken: TOKEN } });
  api('GET', '/auth/me', { body: session });
  api('GET', '/accounts/me', { body: { accountId: 'a1', status: 'ACTIVE', integrityHold: false, balance: '200.00', currency: 'BRL' } });
  api('GET', '/accounts/me/statement*', { body: { accountId: 'a1', items: [], nextCursor: null } });
  api('GET', '/notifications/unread-count', { body: { unread: 0 } });
});

describe('PIX Automático', () => {
  it('recebedor pede a autorização só com o teclado; resposta perdida repetida com a mesma chave', () => {
    api('GET', '/pix/automatic/authorizations', empty);
    let attempt = 0;
    cy.intercept('POST', '/api/v1/pix/automatic/authorizations', (request) => {
      attempt += 1;
      if (attempt === 1) {
        request.reply({ statusCode: 503, body: '' });
        return;
      }
      request.reply({ statusCode: 200, body: authorization() });
    }).as('request');
    api('GET', `/pix/automatic/authorizations/${AUTH}`, { body: authorization() });
    api('GET', `/pix/automatic/authorizations/${AUTH}/occurrences`, empty);

    open('/inicio');
    cy.get($('pix-automatic-link')).focus();
    press('Enter');
    cy.location('pathname').should('eq', '/inicio/pix/automatico');
    cy.focused().should('match', 'h1').and('contain.text', 'PIX Automático');
    cy.get($('authorizations-empty')).should('exist');
    checkA11y();
    cy.get($('pix-automatic-new-link')).focus();
    press('Enter');
    cy.location('pathname').should('eq', '/inicio/pix/automatico/nova');
    cy.get($('auto-type-EMAIL')).focus().check();
    cy.get($('field-auto-payer-key')).focus().type('pagador@exemplo.test');
    cy.get($('field-auto-description')).focus().type('Mensalidade do curso');
    cy.get($('field-auto-default-amount')).focus().type('10,00');
    cy.get($('field-auto-suggested-limit')).focus().type('20,00');
    cy.get($('field-auto-due-day')).focus().type('5');
    cy.get($('field-auto-start-date')).focus().type('2027-01-10');
    checkA11y();
    cy.get($('auto-request-submit')).focus().type('{enter}');
    cy.get($('auto-unknown')).should('exist');
    cy.get($('auto-request-submit')).focus().type('{enter}');
    cy.wait('@request').then(({ request }) => {
      cy.wrap(request.headers['idempotency-key']).as('firstKey');
    });
    cy.wait('@request').then(({ request }) => {
      expect(request.body).to.deep.equal({
        payerKeyType: 'EMAIL', payerKey: 'pagador@exemplo.test', description: 'Mensalidade do curso', defaultAmount: '10.00', suggestedLimit: '20.00', dueDay: 5, startDate: '2027-01-10',
      });
      expect(request.headers['idempotency-key']).to.match(/^[A-Za-z0-9_-]{22}$/);
      cy.get('@firstKey').should('equal', request.headers['idempotency-key']);
    });
    cy.focused().should('have.attr', 'data-testid', 'auto-request-result');
    checkA11y();
    cy.get($('auto-result-link')).focus();
    press('Enter');
    cy.location('pathname').should('eq', `/inicio/pix/automatico/${AUTH}`);
    cy.get($('auto-counterpart')).should('have.text', 'p***@exemplo.test');
    cy.get($('auto-cancel')).should('exist');
    cy.get($('auto-decide')).should('not.exist');
    checkA11y();
    expectNoTraces(['pagador@exemplo.test']);
  });

  it('pagador aprova com limite menor; foco no diálogo; competência ajustável só pelo recebedor', () => {
    const payer = authorization({ role: 'PAYER', counterpart: { name: 'Bruno Lima', document: '***.982.247-**' } });
    api('GET', `/pix/automatic/authorizations/${AUTH}`, { body: payer });
    api('GET', `/pix/automatic/authorizations/${AUTH}/occurrences`, { body: { items: [occurrence()], nextCursor: null } });
    api('POST', `/pix/automatic/authorizations/${AUTH}/approve`, { body: { ...payer, status: 'ACTIVE', statusChangedBy: 'PAYER', approvedLimit: '15.00', statusChangedAt: '2026-12-02T12:00:00.000Z' } }).as('approve');

    open(`/inicio/pix/automatico/${AUTH}`);
    cy.get($('auto-counterpart')).should('have.text', 'Bruno Lima · ***.982.247-**');
    cy.get($('occurrence-adjust')).should('not.exist');
    checkA11y();
    cy.get($('field-auto-approved-limit')).focus().clear().type('25,00');
    cy.get($('auto-approve')).focus().type('{enter}');
    cy.get($('error-auto-approved-limit')).should('exist');
    cy.focused().should('have.attr', 'id', 'auto-approved-limit');
    cy.get($('field-auto-approved-limit')).clear().type('15,00');
    cy.get($('auto-approve')).focus().type('{enter}');
    cy.get($('dialog')).should('be.visible');
    cy.get($('dialog-question')).should('contain.text', 'R$ 15,00');
    checkA11y();
    // Modal nativo: o foco entra no diálogo ao abrir.
    cy.focused().closest($('dialog')).should('exist');
    cy.get($('dialog-confirm')).focus().type('{enter}');
    cy.wait('@approve').its('request.body').should('deep.equal', { approvedLimit: '15.00' });
    cy.get($('auto-action-result')).should('have.text', 'Autorização aprovada.');
    cy.focused().should('have.attr', 'data-testid', 'auto-action-result');
    cy.get($('auto-status')).should('have.text', 'Ativa');
    cy.get($('auto-limit')).should('have.text', 'R$ 15,00');
    checkA11y();
  });

  it('recebedor ajusta o valor da competência; acima do limite fica no campo', () => {
    const active = authorization({ status: 'ACTIVE', statusChangedBy: 'PAYER', approvedLimit: '15.00', statusChangedAt: '2026-12-02T12:00:00.000Z' });
    api('GET', `/pix/automatic/authorizations/${AUTH}`, { body: active });
    let round = 0;
    cy.intercept('GET', `/api/v1/pix/automatic/authorizations/${AUTH}/occurrences`, (request) => {
      round += 1;
      request.reply({ body: { items: [occurrence(round > 1 ? { amount: '12.00' } : {})], nextCursor: null } });
    });
    let attempt = 0;
    cy.intercept('PATCH', `/api/v1/pix/automatic/occurrences/${OCC}/amount`, (request) => {
      attempt += 1;
      request.reply(attempt === 1
        ? { statusCode: 422, headers: { 'content-type': 'application/problem+json' }, body: { type: 'about:blank', title: 'x', status: 422, code: 'PIX_AUTOMATIC_AMOUNT_ABOVE_LIMIT' } }
        : { body: occurrence({ amount: '12.00' }) });
    }).as('adjust');

    open(`/inicio/pix/automatico/${AUTH}`);
    cy.get($('occurrence-adjust')).focus().type('{enter}');
    cy.focused().should('have.attr', 'id', 'occurrence-amount');
    cy.focused().clear().type('16,00{enter}');
    cy.wait('@adjust').its('request.body').should('deep.equal', { amount: '16.00' });
    cy.get($('error-occurrence-amount')).should('exist');
    checkA11y();
    cy.get($('field-occurrence-amount')).clear().type('12,00{enter}');
    cy.wait('@adjust').its('request.body').should('deep.equal', { amount: '12.00' });
    cy.get($('auto-action-result')).should('have.text', 'Valor da competência atualizado.');
    cy.get($('occurrence-amount')).should('have.text', 'R$ 12,00');
    checkA11y();
  });
});

describe('notificações', () => {
  it('indicador no cabeçalho; abrir marca como lida e leva à autorização', () => {
    const note = {
      notificationId: NOTE, type: 'AUTHORIZATION_REQUESTED', authorizationId: AUTH, occurrenceId: null, competence: null, dueDate: null, amount: null,
      currency: null, rejectionReason: null, createdAt: '2026-12-01T12:00:00.000Z', readAt: null,
    };
    api('GET', '/notifications/unread-count', { body: { unread: 1 } });
    api('GET', '/notifications', {
      body: {
        items: [note],
        nextCursor: null,
      },
    });
    api('POST', `/notifications/${NOTE}/read`, { body: { ...note, readAt: '2026-12-01T13:00:00.000Z' } }).as('read');
    api('GET', `/pix/automatic/authorizations/${AUTH}`, { body: authorization({ role: 'PAYER', counterpart: { name: 'Bruno Lima', document: '***.982.247-**' } }) });
    api('GET', `/pix/automatic/authorizations/${AUTH}/occurrences`, empty);

    open('/inicio');
    cy.get($('unread-count')).should('have.text', '1');
    cy.get($('nav-notifications')).should('contain.text', 'Notificações 1 não lida').and('not.have.attr', 'aria-label');
    cy.get($('nav-notifications')).focus();
    press('Enter');
    cy.location('pathname').should('eq', '/inicio/notificacoes');
    cy.get($('notification-text')).should('have.text', 'Você recebeu um pedido de autorização de PIX Automático.');
    checkA11y();
    cy.get($('notification-open')).focus().type('{enter}');
    cy.wait('@read');
    cy.location('pathname').should('eq', `/inicio/pix/automatico/${AUTH}`);
    cy.get($('auto-decide')).should('exist');
    checkA11y();
  });
});
