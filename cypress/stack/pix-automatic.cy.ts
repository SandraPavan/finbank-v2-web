// Jornada real contra o Compose: PIX Automático pelas telas do cliente, com o worker do ambiente. Dois clientes novos
// (abertura de conta); o recebedor pede três autorizações; o pagador aprova uma, rejeita outra e aprova a terceira, que o
// recebedor cancela. O facilitador avança a data da turma até o vencimento e pede uma varredura; o worker paga a
// competência e entrega as notificações. Avança a data da turma e deixa créditos e um pagamento definitivos: use um
// projeto descartável.
import { $, expectNoTraces, open } from '../support/helpers';

const { alias, facilitatorEmail, password } = Cypress.expose() as Record<string, string>;
const API = '/api/v1';
const CUSTOMER_PASSWORD = 'senha do cliente do pix automatico';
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

interface Desk {
  readonly token: string;
  readonly workspaceId: string;
}

/** Facilitador por HTTP, só para o que esta história não tem tela: data da turma e varredura. */
function asFacilitatorApi(work: (desk: Desk) => void): void {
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

/** Espera por condição: recarrega a página até o texto aparecer (worker assíncrono), sem tempo fixo de sucesso. */
function waitForText(path: string, selector: string, text: string, count = 1, attempts = 30): void {
  open(path);
  // Lista carregada (com itens ou vazia) antes de conferir.
  const ready = path.endsWith('/notificacoes') ? `${$('notification')}, ${$('notifications-empty')}` : `${$('occurrence')}, ${$('occurrences-empty')}`;
  cy.get(ready).should('exist');
  cy.get('body').then((body) => {
    if ([...body.find(selector)].filter((element) => element.textContent?.includes(text)).length >= count) {
      return;
    }
    expect(attempts, `${count}× "${text}" em ${path}`).to.be.greaterThan(0);
    cy.wait(1_000);
    waitForText(path, selector, text, count, attempts - 1);
  });
}

function addDays(date: string, days: number): string {
  const value = new Date(`${date}T12:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

/** Pede uma autorização com os termos da jornada e devolve o caminho do detalhe. */
function requestAuthorization(payerEmail: string, description: string, startDate: string, dueDay: number): Cypress.Chainable<string> {
  open('/inicio/pix/automatico/nova');
  cy.get($('auto-type-EMAIL')).check();
  cy.get($('field-auto-payer-key')).type(payerEmail);
  cy.get($('field-auto-description')).type(description);
  cy.get($('field-auto-default-amount')).type('10,00');
  cy.get($('field-auto-suggested-limit')).type('20,00');
  cy.get($('field-auto-due-day')).type(String(dueDay));
  cy.get($('field-auto-start-date')).type(startDate);
  cy.get($('auto-request-submit')).click();
  cy.get($('auto-requested')).should('have.text', 'Solicitação enviada. Aguarde a decisão do pagador.');
  return cy.get($('auto-result-link')).invoke('attr', 'href').then((href) => String(href));
}

it('PIX Automático de ponta a ponta: pedido, decisões, cancelamento, pagamento pelo worker e notificações', () => {
  const payerEmail = `pagador-auto-${run}@jornada.test`;
  const receiverEmail = `recebedor-auto-${run}@jornada.test`;
  const receiverCpf = syntheticCpf(run + 41);
  const paths: string[] = [];
  let today = '';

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

  openAccount('Pessoa Pagadora', payerEmail, syntheticCpf(run + 37));
  openAccount('Pessoa Recebedora', receiverEmail, receiverCpf);

  // O pagador cadastra a chave de e-mail (a que o recebedor informa).
  asCustomer(payerEmail, '/inicio/chaves');
  cy.get($('pix-key-type-EMAIL')).check();
  cy.get($('pix-key-create')).click();
  cy.get($('confirm')).click();
  cy.get($('pix-key-notice')).should('contain.text', 'cadastrada');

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
  cy.get($('field-credit-justification')).type('Saldo inicial da jornada do PIX Automático');
  cy.get($('credit')).click();
  cy.get($('confirm')).click();
  cy.get($('balance')).should('have.text', 'R$ 100,00');

  asFacilitatorApi((desk) => {
    cy.request(`${API}/facilitator/workspaces/${desk.workspaceId}/clock`).then(({ body }: { body: { date: string } }) => {
      today = body.date;
    });
  });

  // 1. O recebedor pede três autorizações, começando amanhã na data da turma.
  asCustomer(receiverEmail);
  cy.then(() => {
    const startDate = addDays(today, 1);
    const dueDay = Math.min(Number(startDate.slice(8, 10)), 28);
    for (const description of ['Mensalidade da jornada', 'Pedido a rejeitar', 'Pedido a cancelar']) {
      requestAuthorization(payerEmail, description, startDate, dueDay).then((path) => paths.push(path));
    }
  });
  open('/inicio/pix/automatico');
  cy.get($('authorization')).should('have.length', 3);
  cy.get($('authorization-status')).each((status) => expect(status.text()).to.equal('Aguardando decisão do pagador'));

  // 2. O pagador recebe os pedidos (entregues pelo worker), aprova o primeiro e o terceiro e rejeita o segundo.
  asCustomer(payerEmail);
  waitForText('/inicio/notificacoes', $('notification-text'), 'Você recebeu um pedido de autorização de PIX Automático.', 3);
  cy.get($('notification-text')).should('have.length', 3);
  cy.then(() => {
    const [main = '', rejected = '', cancelled = ''] = paths;
    for (const path of [main, cancelled]) {
      open(path);
      cy.get($('auto-counterpart')).should('contain.text', 'Pessoa Recebedora');
      cy.get($('field-auto-approved-limit')).clear().type('15,00');
      cy.get($('auto-approve')).click();
      cy.get($('dialog-confirm')).click();
      cy.get($('auto-action-result')).should('have.text', 'Autorização aprovada.');
      cy.get($('auto-status')).should('have.text', 'Ativa');
      cy.get($('occurrence-status')).should('have.text', 'Agendada');
    }
    open(rejected);
    cy.get($('auto-reject')).click();
    cy.get($('dialog-confirm')).click();
    cy.get($('auto-status')).should('have.text', 'Rejeitada');
  });

  // 3. O recebedor vê aprovações e rejeição e cancela a terceira; o pagador é avisado do cancelamento.
  asCustomer(receiverEmail);
  waitForText('/inicio/notificacoes', $('notification-text'), 'aprovada pelo pagador', 2);
  // O worker entrega cada notificação num ciclo seguinte; a lista só muda ao reabrir a página.
  waitForText('/inicio/notificacoes', $('notification-text'), 'Sua solicitação de PIX Automático foi rejeitada pelo pagador.');
  cy.get($('notification-text')).filter(':contains("rejeitada pelo pagador")').should('have.length', 1);
  cy.then(() => {
    open(paths[2] ?? '');
    cy.get($('auto-cancel')).click();
    cy.get($('dialog-confirm')).click();
    cy.get($('auto-status')).should('have.text', 'Cancelada');
    cy.get($('occurrence-status')).should('have.text', 'Cancelada');
  });
  asCustomer(payerEmail);
  waitForText('/inicio/notificacoes', $('notification-text'), 'Uma autorização de PIX Automático foi cancelada pela outra parte.');

  // 4. O facilitador leva a data da turma ao vencimento da competência e pede uma varredura.
  asCustomer(receiverEmail);
  cy.then(() => open(paths[0] ?? ''));
  cy.get($('occurrence-due')).invoke('text').then((shown) => {
    const due = `${shown.slice(6, 10)}-${shown.slice(3, 5)}-${shown.slice(0, 2)}`;
    asFacilitatorApi((desk) => {
      const base = `${API}/facilitator/workspaces/${desk.workspaceId}`;
      cy.request(`${base}/clock`).then(({ body }: { body: { revision: number } }) => {
        cy.request({ method: 'PATCH', url: `${base}/clock`, headers: { 'x-csrf-token': desk.token }, body: { baseRevision: body.revision, date: due } });
      });
      cy.request({ method: 'POST', url: `${base}/scheduler/rescan`, headers: { 'x-csrf-token': desk.token } });
    });
  });

  // 5. O worker paga a competência: as duas partes veem o pagamento, o saldo e a notificação.
  asCustomer(receiverEmail);
  cy.then(() => waitForText(paths[0] ?? '', $('occurrence-status'), 'Paga'));
  cy.get($('occurrence-operation')).should('exist');
  // O worker entrega cada notificação num ciclo seguinte; o aviso de vencimento também cita o valor, então espera a conclusão.
  waitForText('/inicio/notificacoes', $('notification-text'), 'concluído.');
  cy.get($('notification-text')).filter(':contains("concluído")').should('have.length', 1).first().should('contain.text', 'Pagamento de R$ 10,00 da competência');
  open('/inicio');
  cy.get($('balance')).should('have.text', 'R$ 10,00');
  asCustomer(payerEmail);
  cy.get($('balance')).should('have.text', 'R$ 90,00');
  waitForText('/inicio/notificacoes', $('notification-text'), 'concluído');
  cy.get($('nav-notifications')).should('contain.text', 'não lida');
  cy.get($('read-all')).click();
  cy.get($('read-all-result')).should('contain.text', 'marcadas como lidas');
  cy.get($('unread-count')).should('not.exist');
  expectNoTraces([receiverCpf, CUSTOMER_PASSWORD]);

  // A autorização paga é cancelada ao fim: nenhuma cobrança nova em jornadas seguintes.
  cy.then(() => open(paths[0] ?? ''));
  cy.get($('auto-cancel')).click();
  cy.get($('dialog-confirm')).click();
  cy.get($('auto-status')).should('have.text', 'Cancelada');
});
