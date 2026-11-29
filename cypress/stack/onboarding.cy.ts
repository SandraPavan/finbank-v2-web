// Jornada real contra o Compose: abertura de conta, acompanhamento, saldo e extrato. Cria clientes,
// um código de inscrição e um crédito na turma informada, e devolve a política de aprovação a AUTOMATIC.
import { $, expectNoTraces, open } from '../support/helpers';

const { alias, facilitatorEmail, password } = Cypress.expose() as Record<string, string>;
const API = '/api/v1';
const NEW_PASSWORD = 'senha da abertura na jornada';
const run = Date.now();

/** CPF sintético com dígitos verificadores válidos, diferente a cada execução. */
function syntheticCpf(seed: number): string {
  const base = String(seed).padStart(9, '0').slice(-9).split('').map(Number);
  if (new Set(base).size === 1) {
    base[0] = (base[0] ?? 0) === 9 ? 1 : (base[0] ?? 0) + 1;
  }
  const digit = (numbers: number[]): number => {
    const sum = numbers.reduce((total, n, i) => total + n * (numbers.length + 1 - i), 0);
    const rest = (sum * 10) % 11;
    return rest === 10 ? 0 : rest;
  };
  const first = digit(base);
  return [...base, first, digit([...base, first])].join('');
}

interface Desk {
  readonly token: string;
  readonly workspaceId: string;
}

/** Facilitador por HTTP, só para preparar o que esta história não tem tela: política, código, aprovação e crédito. */
function asFacilitator(work: (desk: Desk) => void): void {
  cy.clearAllCookies();
  cy.request(`${API}/auth/csrf`).then(({ body: pre }: { body: { csrfToken: string } }) => {
    cy.request({ method: 'POST', url: `${API}/auth/facilitator/login`, headers: { 'x-csrf-token': pre.csrfToken }, body: { email: facilitatorEmail, password } })
      .then(({ body: opened }: { body: { csrfToken: string } }) => {
        cy.request(`${API}/facilitator/workspaces?offset=0`).then(({ body }: { body: { items: { workspaceId: string; alias: string | null }[] } }) => {
          const workspace = body.items.find((item) => item.alias === alias);
          expect(workspace, 'turma da jornada').to.not.equal(undefined);
          work({ token: opened.csrfToken, workspaceId: workspace?.workspaceId ?? '' });
        });
      });
  });
  cy.clearAllCookies();
}

function write(desk: Desk, method: 'POST' | 'PATCH', path: string, body?: object, headers: Record<string, string> = {}) {
  return cy.request({ method, url: `${API}/facilitator/workspaces/${desk.workspaceId}${path}`, headers: { 'x-csrf-token': desk.token, ...headers }, ...(body === undefined ? {} : { body }) });
}

function setPolicy(desk: Desk, mode: 'AUTOMATIC' | 'MANUAL'): void {
  cy.request(`${API}/facilitator/workspaces/${desk.workspaceId}/onboarding-policy`).then(({ body }: { body: { mode: string; revision: number } }) => {
    if (body.mode !== mode) {
      write(desk, 'PATCH', '/onboarding-policy', { baseRevision: body.revision, mode });
    }
  });
}

function findCustomer(desk: Desk, email: string, offset = 0): Cypress.Chainable<string> {
  return cy.request(`${API}/facilitator/workspaces/${desk.workspaceId}/customers?offset=${offset}`).then(({ body }: { body: { items: { customerId: string; email: string }[]; nextOffset: number | null } }) => {
    const found = body.items.find((item) => item.email === email);
    if (found !== undefined) {
      return cy.wrap(found.customerId);
    }
    expect(body.nextOffset, `cliente ${email}`).to.not.equal(null);
    return findCustomer(desk, email, body.nextOffset ?? 0);
  });
}

function apply(email: string, cpf: string, code: string): void {
  open(`/t/${alias}`);
  cy.get($('onboarding-link')).click();
  cy.get($('field-name')).type('Pessoa da Jornada');
  cy.get($('field-cpf')).type(cpf);
  cy.get($('field-birth-date')).type('1990-05-20');
  cy.get($('field-email')).type(email);
  cy.get($('field-phone')).type('11987654321');
  cy.get($('field-password')).type(NEW_PASSWORD, { log: false });
  cy.get($('field-repeat-password')).type(NEW_PASSWORD, { log: false });
  cy.get($('field-enrollment-code')).type(code);
  cy.get($('submit')).click();
}

function status(requestId: string, credential: string, expected: string): void {
  open(`/t/${alias}/solicitacao`);
  cy.get($('field-request-id')).type(requestId);
  cy.get($('field-status-credential')).type(`${credential}{enter}`);
  cy.get($('onboarding-status')).should('have.text', expected);
}

it('abertura automática, saldo e extrato; abertura pendente com acompanhamento até a aprovação', () => {
  const approved = `abertura-${run}@jornada.test`;
  const pending = `pendente-${run}@jornada.test`;
  let code = '';

  asFacilitator((desk) => {
    setPolicy(desk, 'AUTOMATIC');
    write(desk, 'POST', '/enrollment-code').then(({ body }: { body: { code: string } }) => {
      code = body.code;
    });
  });

  // Aprovação automática: conta aberta com saldo zero.
  cy.then(() => apply(approved, syntheticCpf(run), code));
  cy.get($('onboarding-approved')).should('be.visible');
  cy.get($('login-link')).click();
  cy.get($('field-email')).type(approved);
  cy.get($('field-password')).type(`${NEW_PASSWORD}{enter}`, { log: false });
  cy.get($('balance')).should('have.text', 'R$ 0,00');
  cy.get($('account-status')).should('have.text', 'Ativa');
  cy.get($('statement-empty')).should('be.visible');
  expectNoTraces([NEW_PASSWORD]);

  // Crédito pelo facilitador; o cliente vê o saldo e o lançamento.
  asFacilitator((desk) => {
    findCustomer(desk, approved).then((customerId) => {
      write(desk, 'POST', `/customers/${customerId}/account/educational-credits`, { amount: '150.07', justification: 'Saldo inicial da jornada de abertura' }, { 'idempotency-key': `jornada-${run}` });
    });
    setPolicy(desk, 'MANUAL');
  });
  open(`/t/${alias}`);
  cy.get($('field-email')).type(approved);
  cy.get($('field-password')).type(`${NEW_PASSWORD}{enter}`, { log: false });
  cy.get($('balance')).should('have.text', 'R$ 150,07');
  cy.get($('statement-item')).should('have.length', 1).first().should('contain.text', 'Crédito educacional').and('contain.text', '+ R$ 150,07');

  // Aprovação manual: credencial de consulta mostrada uma vez.
  cy.clearAllCookies();
  cy.then(() => apply(pending, syntheticCpf(run + 1), code));
  cy.get($('onboarding-pending')).should('be.visible');
  cy.get($('request-id')).invoke('text').then((requestId) => {
    cy.get($('status-credential')).invoke('text').then((credential) => {
      expect(credential).to.match(/^[0-9A-HJKMNP-TV-Z]{4}(-[0-9A-HJKMNP-TV-Z]{4}){4}$/);
      expectNoTraces([credential, NEW_PASSWORD]);
      status(requestId, credential, 'Em análise.');
      expectNoTraces([credential]);
      asFacilitator((desk) => {
        write(desk, 'POST', `/onboarding-requests/${requestId}/approve`);
        setPolicy(desk, 'AUTOMATIC');
      });
      status(requestId, credential, 'Aprovada: você já pode entrar.');
      cy.get($('enter-link')).click();
      cy.get($('field-email')).type(pending);
      cy.get($('field-password')).type(`${NEW_PASSWORD}{enter}`, { log: false });
      cy.get($('balance')).should('have.text', 'R$ 0,00');
    });
  });
});
