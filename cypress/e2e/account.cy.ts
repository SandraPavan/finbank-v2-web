import { $, checkA11y, expectNoTraces, open, press } from '../support/helpers';

const PASSWORD = 'senha de teste longa';
const TOKEN = 'T'.repeat(43);
const REQUEST = '44444444-4444-4444-8444-444444444444';
const CREDENTIAL = 'ABCD-EFGH-JKMN-PQRS-TVWX';

const session = (profile: string) => ({
  identityId: 'i', profile, workspaceId: profile === 'CUSTOMER' ? 'w' : null, passwordChangeRequired: false,
  idleExpiresAt: '2026-01-01T00:00:00.000Z', absoluteExpiresAt: '2026-01-01T00:00:00.000Z',
});
const problem = (statusCode: number, code: string, fields: string[] = []) => ({
  statusCode, headers: { 'content-type': 'application/problem+json' },
  body: { status: statusCode, code, correlationId: 'corr-12345678', ...(fields.length === 0 ? {} : { errors: fields.map((field) => ({ field })) }) },
});
const api = (method: 'GET' | 'POST', path: string, reply: object) => cy.intercept(method, `/api/v1${path}`, reply);
const item = (n: number, extra: object = {}) => ({
  entryId: `e${n}`, operationId: `o${n}`, type: 'EDUCATIONAL_CREDIT', modality: null, direction: 'CREDIT', amount: '1.00',
  status: 'COMPLETED', reversesOperationId: null, occurredAt: '2026-11-29T12:00:00.000Z', ...extra,
});

function fill(): void {
  cy.get($('field-name')).type('Ana Souza');
  cy.get($('field-cpf')).type('529.982.247-25');
  cy.get($('field-birth-date')).type('2000-01-31');
  cy.get($('field-email')).type('ana@example.test');
  cy.get($('field-phone')).type('11987654321');
  cy.get($('field-password')).type(PASSWORD, { log: false });
  cy.get($('field-repeat-password')).type(PASSWORD, { log: false });
}

beforeEach(() => {
  api('GET', '/auth/csrf', { body: { csrfToken: TOKEN } });
});

describe('abertura de conta', () => {
  beforeEach(() => {
    api('GET', '/auth/me', problem(401, 'AUTH_SESSION_REQUIRED'));
  });

  it('do login da turma à conta aberta, só com o teclado', () => {
    api('POST', '/onboarding/requests', { statusCode: 201, body: { requestId: REQUEST, status: 'APPROVED' } }).as('submit');
    open('/t/turma-a');
    cy.get($('onboarding-link')).focus();
    press('Enter');
    cy.location('pathname').should('eq', '/t/turma-a/abrir-conta');
    cy.focused().should('match', 'h1').and('contain.text', 'Abrir conta');
    checkA11y();
    // Ordem de foco segue a dos campos; a data nativa tem paradas internas, cujo número varia com o navegador.
    const order = ['field-cpf', 'field-birth-date', 'field-email', 'field-phone', 'field-password', 'field-repeat-password', 'field-enrollment-code', 'submit'];
    const leaveDate = (left: number): void => {
      cy.focused().then((element) => {
        if (element.attr('data-testid') === 'field-birth-date' && left > 0) {
          press('Tab');
          leaveDate(left - 1);
        }
      });
    };
    cy.get($('field-name')).focus();
    for (const id of order) {
      press('Tab');
      if (id === 'field-email') {
        leaveDate(5);
      }
      cy.focused().should('have.attr', 'data-testid', id);
    }
    fill();
    cy.get($('submit')).focus().type('{enter}');
    cy.wait('@submit').then(({ request }) => {
      expect(request.headers).to.include({ 'x-csrf-token': TOKEN });
      expect(request.body).to.deep.equal({
        alias: 'turma-a', name: 'Ana Souza', cpf: '529.982.247-25', birthDate: '2000-01-31', email: 'ana@example.test', phone: '11987654321', password: PASSWORD,
      });
    });
    cy.focused().should('match', 'h1').and('contain.text', 'Conta aberta');
    checkA11y();
    expectNoTraces([PASSWORD]);
    cy.get($('login-link')).click();
    cy.location('pathname').should('eq', '/t/turma-a');
  });

  it('recusas no campo e foco no primeiro erro', () => {
    api('POST', '/onboarding/requests', problem(409, 'ONBOARDING_DUPLICATE', ['email']));
    open('/t/turma-a/abrir-conta');
    cy.get($('submit')).click();
    cy.focused().should('have.attr', 'data-testid', 'field-name');
    checkA11y();
    fill();
    cy.get($('submit')).click();
    cy.get($('error-email')).should('contain.text', 'com este e-mail nesta turma');
    cy.focused().should('have.attr', 'data-testid', 'field-email');
    cy.get($('field-password')).should('have.value', '');
    checkA11y();
  });

  it('pendente: credencial mostrada uma vez, sem rastro, e acompanhamento', () => {
    api('POST', '/onboarding/requests', {
      statusCode: 201, body: { requestId: REQUEST, status: 'PENDING', statusCredential: CREDENTIAL, statusCredentialExpiresAt: '2026-11-30T12:00:00.000Z' },
    });
    api('POST', '/onboarding/requests/status', { body: { requestId: REQUEST, status: 'PENDING' } }).as('status');
    open('/t/turma-a/abrir-conta');
    fill();
    cy.get($('submit')).click();
    cy.get($('status-credential')).should('have.text', CREDENTIAL);
    cy.get($('request-id')).should('have.text', REQUEST);
    checkA11y();
    expectNoTraces([CREDENTIAL, PASSWORD]);
    cy.get($('status-link')).click();
    cy.location('pathname').should('eq', '/t/turma-a/solicitacao');
    cy.contains(CREDENTIAL).should('not.exist');
    cy.go('back');
    cy.get($('onboarding-form')).should('be.visible');
    cy.contains(CREDENTIAL).should('not.exist');
    cy.go('forward');
    cy.get($('field-request-id')).type(REQUEST);
    cy.get($('field-status-credential')).type(`${CREDENTIAL}{enter}`);
    cy.wait('@status').its('request.body').should('deep.equal', { requestId: REQUEST, credential: CREDENTIAL });
    cy.get($('onboarding-status')).should('have.text', 'Em análise.');
    cy.get($('field-status-credential')).should('have.value', '');
    checkA11y();
    expectNoTraces([CREDENTIAL, PASSWORD]);
  });
});

describe('sua conta', () => {
  it('saldo, extrato com "Carregar mais" e conta bloqueada', () => {
    api('GET', '/auth/me', { body: session('CUSTOMER') });
    api('GET', '/accounts/me', { body: { accountId: 'a1', status: 'BLOCKED', integrityHold: false, balance: '90071992547409.93', currency: 'BRL' } });
    api('GET', '/accounts/me/statement', { body: { accountId: 'a1', items: Array.from({ length: 20 }, (_, i) => item(25 - i)), nextCursor: 's1.1.e6' } });
    api('GET', '/accounts/me/statement?cursor=s1.1.e6', {
      body: { accountId: 'a1', items: [item(5, { type: 'TRANSFER', modality: 'PIX_KEY', direction: 'DEBIT', amount: '10.50' }), item(4)], nextCursor: null },
    }).as('more');
    open('/inicio');
    cy.title().should('eq', 'Sua conta — FinBank V2');
    cy.get($('balance')).should('have.text', 'R$ 90.071.992.547.409,93');
    cy.get($('account-blocked')).should('be.visible');
    cy.get($('statement-item')).should('have.length', 20);
    checkA11y();
    cy.get($('load-more')).focus().type('{enter}');
    cy.wait('@more');
    cy.get($('statement-item')).should('have.length', 22);
    cy.get($('load-more')).should('not.exist');
    cy.get($('statement-item')).eq(20).should('contain.text', 'Transferência (PIX por chave)').and('contain.text', '− R$ 10,50');
    checkA11y();
  });

  it('cliente sem conta', () => {
    api('GET', '/auth/me', { body: session('CUSTOMER') });
    api('GET', '/accounts/me', problem(404, 'RESOURCE_NOT_FOUND'));
    open('/inicio');
    cy.get($('no-account')).should('contain.text', 'ainda não tem conta');
    checkA11y();
  });
});
