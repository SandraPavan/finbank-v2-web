// Jornada real contra o Compose: um cliente gera um código; outro paga por Copia e Cola e por imagem de QR.
// Cria dois clientes pela abertura de conta na turma informada; o crédito e os pagamentos são definitivos no projeto descartável.
import { $, expectNoTraces, open } from '../support/helpers';
import { qrPng } from '../support/qr-file';

const { alias, facilitatorEmail, password } = Cypress.expose() as Record<string, string>;
const CUSTOMER_PASSWORD = 'senha do cliente do codigo';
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

it('BR Code de ponta a ponta: gerar, pagar por Copia e Cola e por imagem; histórico e extrato com a modalidade', () => {
  const payerEmail = `pagador-codigo-${run}@jornada.test`;
  const payeeEmail = `recebedor-codigo-${run}@jornada.test`;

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

  openAccount('Pessoa Pagadora', payerEmail, syntheticCpf(run + 31));
  openAccount('Pessoa Recebedora', payeeEmail, syntheticCpf(run + 37));

  // O recebedor cadastra a chave CPF e gera um código de R$ 10,00.
  asCustomer(payeeEmail, '/inicio/chaves');
  cy.get($('pix-key-type-CPF')).check();
  cy.get($('pix-key-create')).click();
  cy.get($('confirm')).click();
  cy.get($('pix-key-notice')).should('contain.text', 'cadastrada');
  open('/inicio');
  cy.get($('pix-receive-link')).click();
  cy.get($('receive-key-CPF')).check();
  cy.get($('field-receive-amount')).type('10,00');
  cy.get($('receive-generate')).click();
  cy.get($('receive-merchant')).should('have.text', 'PESSOA RECEBEDORA');
  cy.get($('qr-image')).should('be.visible');
  cy.get($('receive-code')).invoke('val').should('match', /^000201/).as('payload');

  // O facilitador credita o pagador.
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
  cy.get($('field-credit-justification')).type('Saldo inicial da jornada do código');
  cy.get($('credit')).click();
  cy.get($('confirm')).click();
  cy.get($('balance')).should('have.text', 'R$ 100,00');

  // O pagador cola o código, altera o valor sugerido e paga.
  asCustomer(payerEmail);
  cy.get($('pix-code-link')).click();
  cy.get<string>('@payload').then((payload) => {
    cy.get($('field-pix-code')).type(payload, { delay: 0 });
  });
  cy.get($('pix-code-read')).click();
  cy.get($('pix-recipient')).should('have.text', 'Pessoa Recebedora');
  cy.get($('field-pix-code-amount')).should('have.value', '10,00').clear().type('7,50');
  cy.get($('pix-confirm')).click();
  cy.get($('pix-completed')).should('have.text', 'PIX de R$ 7,50 concluído.');

  // O mesmo código, agora por imagem de QR, com o valor sugerido.
  open('/inicio/pix/codigo');
  cy.get<string>('@payload').then((payload) => {
    qrPng(payload).then((file) => {
      cy.get($('field-pix-code-image')).selectFile(file);
    });
  });
  cy.get($('pix-review-modality')).should('have.text', 'PIX por QR Code');
  cy.get($('field-pix-code-amount')).should('have.value', '10,00');
  cy.get($('pix-confirm')).click();
  cy.get($('pix-completed')).should('have.text', 'PIX de R$ 10,00 concluído.');

  open('/inicio/pix/historico');
  cy.get($('pix-history-modality')).should('have.length', 2);
  cy.get($('pix-history-modality')).first().should('have.text', '(PIX por QR Code, CPF)');
  cy.get($('pix-history-modality')).eq(1).should('have.text', '(PIX Copia e Cola, CPF)');
  open('/inicio');
  cy.get($('balance')).should('have.text', 'R$ 82,50');
  cy.get<string>('@payload').then((payload) => {
    expectNoTraces([payload, CUSTOMER_PASSWORD]);
  });

  // O recebedor vê os dois créditos com a modalidade.
  asCustomer(payeeEmail);
  cy.get($('balance')).should('have.text', 'R$ 17,50');
  cy.get($('statement-item')).first().should('contain.text', '+ R$ 10,00').and('contain.text', 'PIX por QR Code');
  cy.get($('statement-item')).eq(1).should('contain.text', '+ R$ 7,50').and('contain.text', 'PIX Copia e Cola');
});
