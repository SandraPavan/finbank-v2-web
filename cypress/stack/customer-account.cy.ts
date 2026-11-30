// Jornada real contra o Compose, pela interface do facilitador: conta do cliente, crédito e bloqueio.
// Cria um cliente pela abertura de conta e concede um crédito definitivo na turma informada; o bloqueio é desfeito ao fim.
import { $, expectNoTraces, open } from '../support/helpers';

const { alias, facilitatorEmail, password } = Cypress.expose() as Record<string, string>;
const CUSTOMER_PASSWORD = 'senha do cliente na jornada';
const CREDIT_REASON = 'Saldo inicial da jornada da conta';
const BLOCK_REASON = 'Bloqueio de teste da jornada';
const run = Date.now();

/** CPF sintético com dígitos verificadores válidos, diferente a cada execução. */
function syntheticCpf(seed: number): string {
  const base = String(seed).padStart(9, '0').slice(-9).split('').map(Number);
  const digit = (numbers: number[]): number => {
    const rest = (numbers.reduce((total, n, i) => total + n * (numbers.length + 1 - i), 0) * 10) % 11;
    return rest === 10 ? 0 : rest;
  };
  const first = digit(base);
  return [...base, first, digit([...base, first])].join('');
}

it('crédito, bloqueio e desbloqueio pela conta do cliente; o cliente vê o mesmo saldo', () => {
  const email = `conta-${run}@jornada.test`;

  // Cliente aprovado pela abertura de conta (política automática, turma sem código vigente).
  cy.clearAllCookies();
  open(`/t/${alias}/abrir-conta`);
  cy.get($('field-name')).type('Pessoa da Conta');
  cy.get($('field-cpf')).type(syntheticCpf(run + 7));
  cy.get($('field-birth-date')).type('1990-05-20');
  cy.get($('field-email')).type(email);
  cy.get($('field-phone')).type('11987654321');
  cy.get($('field-password')).type(CUSTOMER_PASSWORD, { log: false });
  cy.get($('field-repeat-password')).type(CUSTOMER_PASSWORD, { log: false });
  cy.get($('submit')).click();
  cy.get($('onboarding-approved')).should('be.visible');

  // Facilitador: da lista à conta.
  cy.clearAllCookies();
  open('/facilitador');
  cy.get($('field-email')).type(facilitatorEmail ?? '');
  cy.get($('field-password')).type(`${password ?? ''}{enter}`, { log: false });
  cy.get($('workspace')).contains(alias ?? '').click();
  cy.get($('customer')).should('exist');
  const openAccount = (): void => {
    cy.get('body').then((body) => {
      const row = [...body.find('[data-testid="customer"]')].find((element) => element.textContent?.includes(email));
      if (row === undefined) {
        cy.get($('load-more')).click();
        openAccount();
        return;
      }
      cy.wrap(row).find($('customer-account-link')).click();
    });
  };
  openAccount();
  cy.get($('customer-label')).should('have.text', `Cliente: ${email}`);
  cy.get($('balance')).should('have.text', 'R$ 0,00');

  cy.get($('field-credit-amount')).type('150,07');
  cy.get($('field-credit-justification')).type(CREDIT_REASON);
  cy.get($('credit')).click();
  cy.get($('confirm-question')).should('contain.text', 'Conceder R$ 150,07');
  cy.get($('confirm')).click();
  cy.get($('credit-notice')).should('have.text', 'Crédito de R$ 150,07 concedido.');
  cy.get($('balance')).should('have.text', 'R$ 150,07');
  cy.get($('statement-item')).should('have.length', 1).first().should('contain.text', '+ R$ 150,07');

  cy.get($('field-status-justification')).type(BLOCK_REASON);
  cy.get($('change-status')).click();
  cy.get($('confirm')).click();
  cy.get($('account-status')).should('have.text', 'Bloqueada');
  cy.get($('history-item')).first().should('contain.text', BLOCK_REASON);
  cy.get($('credit-form')).should('not.exist');
  expectNoTraces([CREDIT_REASON, BLOCK_REASON]);

  cy.get($('field-status-justification')).type('Desbloqueio ao fim da jornada');
  cy.get($('change-status')).click();
  cy.get($('confirm')).click();
  cy.get($('account-status')).should('have.text', 'Ativa');
  cy.get($('history-item')).should('have.length', 2);

  // O cliente vê o mesmo saldo e o lançamento.
  cy.clearAllCookies();
  open(`/t/${alias}`);
  cy.get($('field-email')).type(email);
  cy.get($('field-password')).type(`${CUSTOMER_PASSWORD}{enter}`, { log: false });
  cy.get($('balance')).should('have.text', 'R$ 150,07');
  cy.get($('statement-item')).should('have.length', 1);
});
