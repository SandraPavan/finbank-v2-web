// Jornada real contra o Compose: chaves PIX do cliente e consulta pelo facilitador.
// Cria um cliente pela abertura de conta na turma informada; o bloqueio da conta é desfeito ao fim.
import { $, expectNoTraces, open } from '../support/helpers';

const { alias, facilitatorEmail, password } = Cypress.expose() as Record<string, string>;
const CUSTOMER_PASSWORD = 'senha do cliente das chaves';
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

const formatted = (cpf: string): string => cpf.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4');

function enterAsCustomer(email: string): void {
  cy.clearAllCookies();
  open(`/t/${alias}`);
  cy.get($('field-email')).type(email);
  cy.get($('field-password')).type(`${CUSTOMER_PASSWORD}{enter}`, { log: false });
  cy.get($('pix-keys-link')).click();
  cy.location('pathname').should('eq', '/inicio/chaves');
}

function enterAsFacilitatorOn(email: string): void {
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
}

/** Outras jornadas podem deixar um código de inscrição vigente: revogado pela tela, para a abertura sem código. */
function withoutEnrollmentCode(): void {
  cy.clearAllCookies();
  open('/facilitador');
  cy.get($('field-email')).type(facilitatorEmail ?? '');
  cy.get($('field-password')).type(`${password ?? ''}{enter}`, { log: false });
  cy.get($('workspace')).contains(alias ?? '').click();
  cy.get($('menu-settings')).click();
  cy.get($('enrollment-status')).should('exist').invoke('text').then((status) => {
    if (status === 'Há um código vigente.') {
      cy.get($('revoke-code')).click();
      cy.get($('confirm')).click();
    }
  });
  cy.get($('enrollment-status')).should('have.text', 'Nenhum código vigente.');
}

function register(type: string): void {
  cy.get($(`pix-key-type-${type}`)).check();
  cy.get($('pix-key-create')).click();
  cy.get($('confirm')).click();
  cy.get($('pix-key-notice')).should('contain.text', 'cadastrada');
}

it('cliente cadastra e exclui chaves; facilitador consulta; conta bloqueada exclui mas não cadastra', () => {
  const email = `chaves-${run}@jornada.test`;
  const cpf = syntheticCpf(run + 11);

  // Cliente aprovado pela abertura de conta: CPF e celular vêm desse cadastro.
  withoutEnrollmentCode();
  cy.clearAllCookies();
  open(`/t/${alias}/abrir-conta`);
  cy.get($('field-name')).type('Pessoa das Chaves');
  cy.get($('field-cpf')).type(cpf);
  cy.get($('field-birth-date')).type('1991-03-15');
  cy.get($('field-email')).type(email);
  cy.get($('field-phone')).type('11987654321');
  cy.get($('field-password')).type(CUSTOMER_PASSWORD, { log: false });
  cy.get($('field-repeat-password')).type(CUSTOMER_PASSWORD, { log: false });
  cy.get($('submit')).click();
  cy.get($('onboarding-approved')).should('be.visible');

  // 1. Três chaves: CPF, e-mail e aleatória.
  enterAsCustomer(email);
  cy.get($('pix-keys-empty')).should('exist');
  register('CPF');
  register('EMAIL');
  register('RANDOM');
  cy.get($('pix-key-text')).should('have.length', 3);
  cy.get($('pix-key-text')).eq(0).should('contain.text', formatted(cpf));
  cy.get($('pix-key-text')).eq(1).should('contain.text', email);
  cy.get($('pix-key-count')).should('have.text', '3 de 5 chaves');

  // 2. Exclui a aleatória.
  cy.get($('pix-key-delete')).eq(2).click();
  cy.get($('confirm-question')).should('contain.text', 'Excluir a chave Chave aleatória');
  cy.get($('confirm')).click();
  cy.get($('pix-key-notice')).should('have.text', 'Chave excluída.');
  cy.get($('pix-key-text')).should('have.length', 2);
  expectNoTraces([cpf, formatted(cpf), CUSTOMER_PASSWORD]);

  // 3. O facilitador vê as duas ativas, sem ações; 4. bloqueia a conta.
  enterAsFacilitatorOn(email);
  cy.get($('customer-pix-keys')).find($('pix-key-text')).should('have.length', 2);
  cy.get($('customer-pix-keys')).find('button').should('not.exist');
  cy.get($('field-status-justification')).type('Bloqueio da jornada de chaves');
  cy.get($('change-status')).click();
  cy.get($('confirm')).click();
  cy.get($('account-status')).should('have.text', 'Bloqueada');

  // O cliente não cadastra, mas exclui.
  enterAsCustomer(email);
  cy.get($('pix-keys-blocked')).should('be.visible');
  cy.get($('pix-key-form')).should('not.exist');
  cy.get($('pix-key-delete')).eq(1).click();
  cy.get($('confirm')).click();
  cy.get($('pix-key-notice')).should('have.text', 'Chave excluída.');
  cy.get($('pix-key-text')).should('have.length', 1);

  // Desbloqueio ao fim, para não deixar a turma alterada.
  enterAsFacilitatorOn(email);
  cy.get($('field-status-justification')).type('Desbloqueio ao fim da jornada');
  cy.get($('change-status')).click();
  cy.get($('confirm')).click();
  cy.get($('account-status')).should('have.text', 'Ativa');
});
