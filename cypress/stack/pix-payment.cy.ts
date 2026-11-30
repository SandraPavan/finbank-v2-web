// Jornada real contra o Compose: crédito, chave, PIX por chave, comprovante, tentativa recusada e crédito do recebedor.
// Cria dois clientes pela abertura de conta na turma informada; o crédito e o PIX são definitivos no projeto descartável.
import { $, expectNoTraces, open } from '../support/helpers';

const { alias, facilitatorEmail, password } = Cypress.expose() as Record<string, string>;
const CUSTOMER_PASSWORD = 'senha do cliente do pix';
const run = Date.now();

function syntheticCpf(seed: number): string {
  const base = String(seed).padStart(9, '0').slice(-9).split('').map(Number);
  const digit = (numbers: number[]): number => {
    const rest = (numbers.reduce((total, n, i) => total + n * (numbers.length + 1 - i), 0) * 10) % 11;
    return rest === 10 ? 0 : rest;
  };
  const first = digit(base);
  return [...base, first, digit([...base, first])].join('');
}

function asFacilitator(): void {
  cy.clearAllCookies();
  open('/facilitador');
  cy.get($('field-email')).type(facilitatorEmail ?? '');
  cy.get($('field-password')).type(`${password ?? ''}{enter}`, { log: false });
  cy.get($('workspace')).contains(alias ?? '').click();
}

function asCustomer(email: string, path = '/inicio'): void {
  cy.clearAllCookies();
  open(`/t/${alias}`);
  cy.get($('field-email')).type(email);
  cy.get($('field-password')).type(`${CUSTOMER_PASSWORD}{enter}`, { log: false });
  cy.get($('customer-area')).should('be.visible');
  if (path !== '/inicio') {
    open(path);
  }
}

function openAccount(name: string, email: string, cpf: string): void {
  cy.clearAllCookies();
  open(`/t/${alias}/abrir-conta`);
  cy.get($('field-name')).type(name);
  cy.get($('field-cpf')).type(cpf);
  cy.get($('field-birth-date')).type('1990-07-10');
  cy.get($('field-email')).type(email);
  cy.get($('field-phone')).type('11987654321');
  cy.get($('field-password')).type(CUSTOMER_PASSWORD, { log: false });
  cy.get($('field-repeat-password')).type(CUSTOMER_PASSWORD, { log: false });
  cy.get($('submit')).click();
  cy.get($('onboarding-approved')).should('be.visible');
}

function pix(cpf: string, amount: string): void {
  cy.get($('pix-type-CPF')).check();
  cy.get($('field-pix-key')).clear().type(cpf);
  cy.get($('field-pix-amount')).clear().type(amount);
  cy.get($('pix-review')).click();
  cy.get($('pix-recipient')).should('have.text', 'Pessoa Recebedora');
  cy.get($('pix-confirm')).click();
}

it('PIX por chave de ponta a ponta: concluído com comprovante, tentativa recusada sem lançamento, crédito do recebedor', () => {
  const payerEmail = `pagador-${run}@jornada.test`;
  const payeeEmail = `recebedor-${run}@jornada.test`;
  const payeeCpf = syntheticCpf(run + 23);

  // Outras jornadas podem deixar um código de inscrição vigente: revogado antes das aberturas.
  asFacilitator();
  cy.get($('menu-settings')).click();
  cy.get($('enrollment-status')).invoke('text').then((status) => {
    if (status === 'Há um código vigente.') {
      cy.get($('revoke-code')).click();
      cy.get($('confirm')).click();
    }
  });
  cy.get($('enrollment-status')).should('have.text', 'Nenhum código vigente.');

  openAccount('Pessoa Pagadora', payerEmail, syntheticCpf(run + 17));
  openAccount('Pessoa Recebedora', payeeEmail, payeeCpf);

  // O recebedor cadastra a chave CPF.
  asCustomer(payeeEmail, '/inicio/chaves');
  cy.get($('pix-key-type-CPF')).check();
  cy.get($('pix-key-create')).click();
  cy.get($('confirm')).click();
  cy.get($('pix-key-notice')).should('contain.text', 'cadastrada');

  // 1. O facilitador credita o pagador.
  asFacilitator();
  const openPayer = (): void => {
    cy.get('body').then((body) => {
      const row = [...body.find('[data-testid="customer"]')].find((element) => element.textContent?.includes(payerEmail));
      if (row === undefined) {
        cy.get($('load-more')).click();
        openPayer();
        return;
      }
      cy.wrap(row).find($('customer-account-link')).click();
    });
  };
  openPayer();
  cy.get($('field-credit-amount')).type('100,00');
  cy.get($('field-credit-justification')).type('Saldo inicial da jornada do PIX');
  cy.get($('credit')).click();
  cy.get($('confirm')).click();
  cy.get($('balance')).should('have.text', 'R$ 100,00');

  // 3. O pagador faz o PIX, vê o resultado e o comprovante.
  asCustomer(payerEmail);
  cy.get($('pix-payment-link')).click();
  pix(payeeCpf, '12,34');
  cy.get($('pix-completed')).should('have.text', 'PIX de R$ 12,34 concluído.');
  cy.get($('pix-receipt-link')).click();
  cy.get($('pix-receipt-amount')).should('have.text', 'R$ 12,34');
  cy.get($('pix-receipt-status')).should('have.text', 'Concluído');
  cy.get($('pix-print')).should('be.visible');

  // 4. Uma tentativa acima do saldo fica recusada, sem lançamento.
  open('/inicio/pix');
  pix(payeeCpf, '500,00');
  cy.get($('pix-rejected')).should('have.text', 'PIX não realizado: saldo insuficiente.');
  open('/inicio/pix/historico');
  cy.get($('pix-history-status')).should('have.length', 2).first().should('have.text', 'Recusado: saldo insuficiente');
  cy.get($('pix-history-status')).eq(1).should('have.text', 'Concluído');
  open('/inicio');
  cy.get($('balance')).should('have.text', 'R$ 87,66');
  cy.get($('statement-item')).should('have.length', 2).first().should('contain.text', '− R$ 12,34');
  expectNoTraces([payeeCpf, CUSTOMER_PASSWORD]);

  // 5. O recebedor vê o crédito.
  asCustomer(payeeEmail);
  cy.get($('balance')).should('have.text', 'R$ 12,34');
  cy.get($('statement-item')).first().should('contain.text', '+ R$ 12,34').and('contain.text', 'PIX por chave');
});
