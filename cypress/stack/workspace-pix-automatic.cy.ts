// Jornada real contra o Compose: PIX Automático da turma pela tela do facilitador, com o worker do ambiente. Dois
// clientes novos; uma autorização aprovada. O facilitador pausa a turma, leva a data ao vencimento e pede uma varredura:
// o worker pula a turma pausada e nada é pago. Retoma e pede outra varredura: o worker paga a competência, vista na lista da turma
// com as partes por e-mail. Avança a data da turma e deixa créditos e um pagamento definitivos: use um projeto
// descartável. Termina com a turma retomada e a autorização cancelada.
import { $, expectNoTraces, open } from '../support/helpers';

const { alias, facilitatorEmail, password } = Cypress.expose() as Record<string, string>;
const API = '/api/v1';
const CUSTOMER_PASSWORD = 'senha do cliente da turma automatica';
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

/** Facilitador por HTTP, só para a data da turma (a tela de configurações já é coberta pela jornada da turma). */
function asFacilitatorApi(work: (desk: { token: string; workspaceId: string }) => void): void {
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

function addDays(date: string, days: number): string {
  const value = new Date(`${date}T12:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

/**
 * Confere uma parte da linha da competência desta jornada na lista da turma, achada pelo pagador e pelo vencimento (há
 * outras competências). As consultas ficam encadeadas para o Cypress repeti-las quando a lista é recarregada.
 */
function checkRow(payerEmail: string, due: () => string, part: string, chainer: string, value?: string): void {
  cy.then(() => {
    const cell = cy.get($('fac-occurrence')).filter(`:contains("${payerEmail}")`).filter(`:contains("${due()}")`).find($(part));
    if (value === undefined) {
      cell.should(chainer);
    } else {
      cell.should(chainer, value);
    }
  });
}

/** Espera por condição pela tela: "Atualizar" até a condição valer (worker assíncrono), sem tempo fixo de sucesso. */
function refreshUntil(check: (body: JQuery<HTMLElement>) => boolean, what: string, attempts = 45): void {
  cy.get($('processing-state')).should('exist');
  cy.get('body').then((body) => {
    if (check(body)) {
      return;
    }
    expect(attempts, what).to.be.greaterThan(0);
    cy.wait(1_000);
    cy.get($('processing-refresh')).click();
    refreshUntil(check, what, attempts - 1);
  });
}

const statusOf = (body: JQuery<HTMLElement>, payerEmail: string, due: string): string =>
  [...body.find($('fac-occurrence'))].find((element) => element.textContent?.includes(payerEmail) && element.textContent.includes(due))
    ?.querySelector($('fac-occurrence-status'))?.textContent ?? '';

it('PIX Automático da turma: pausa sem pagamento, retomada com pagamento pelo worker', () => {
  const payerEmail = `pagador-turma-${run}@jornada.test`;
  const receiverEmail = `recebedor-turma-${run}@jornada.test`;
  let today = '';
  let authorizationPath = '';
  let dueShown = '';

  // Outras jornadas podem deixar um código de inscrição vigente ou a turma pausada.
  asFacilitator();
  cy.get($('menu-settings')).click();
  cy.get($('enrollment-status')).invoke('text').then((status) => {
    if (status === 'Há um código vigente.') {
      cy.get($('revoke-code')).click();
      cy.get($('confirm')).click();
    }
  });
  cy.get($('enrollment-status')).should('have.text', 'Nenhum código vigente.');
  cy.get($('menu-pix-automatic')).click();
  cy.get($('processing-state')).should('exist');
  cy.get('body').then((body) => {
    if (body.find($('processing-resume')).length > 0) {
      cy.get($('processing-resume')).click();
      cy.get($('dialog-confirm')).click();
      cy.get($('processing-status')).should('have.text', 'Ativo');
    }
  });

  openAccount('Pessoa Pagadora', payerEmail, syntheticCpf(run + 53));
  openAccount('Pessoa Recebedora', receiverEmail, syntheticCpf(run + 59));
  asCustomer(payerEmail, '/inicio/chaves');
  cy.get($('pix-key-type-EMAIL')).check();
  cy.get($('pix-key-create')).click();
  cy.get($('confirm')).click();
  cy.get($('pix-key-notice')).should('contain.text', 'cadastrada');

  // Crédito do pagador pela tela do facilitador.
  asFacilitator();
  const openPayer = (): void => {
    cy.get('body').then((body) => {
      const found = [...body.find($('customer'))].find((element) => element.textContent?.includes(payerEmail));
      if (found === undefined) {
        cy.get($('load-more')).click();
        openPayer();
        return;
      }
      cy.wrap(found).find($('customer-account-link')).click();
    });
  };
  openPayer();
  cy.get($('field-credit-amount')).type('50,00');
  cy.get($('field-credit-justification')).type('Saldo inicial da jornada da turma');
  cy.get($('credit')).click();
  cy.get($('confirm')).click();
  cy.get($('balance')).should('have.text', 'R$ 50,00');

  asFacilitatorApi((desk) => {
    cy.request(`${API}/facilitator/workspaces/${desk.workspaceId}/clock`).then(({ body }: { body: { date: string } }) => {
      today = body.date;
    });
  });

  // Recebedor pede, pagador aprova.
  asCustomer(receiverEmail, '/inicio/pix/automatico/nova');
  cy.then(() => {
    const startDate = addDays(today, 1);
    cy.get($('auto-type-EMAIL')).check();
    cy.get($('field-auto-payer-key')).type(payerEmail);
    cy.get($('field-auto-description')).type('Mensalidade da turma');
    cy.get($('field-auto-default-amount')).type('10,00');
    cy.get($('field-auto-suggested-limit')).type('20,00');
    cy.get($('field-auto-due-day')).type(String(Math.min(Number(startDate.slice(8, 10)), 28)));
    cy.get($('field-auto-start-date')).type(startDate);
    cy.get($('auto-request-submit')).click();
  });
  cy.get($('auto-result-link')).invoke('attr', 'href').then((href) => {
    authorizationPath = String(href);
  });
  asCustomer(payerEmail);
  cy.then(() => open(authorizationPath));
  cy.get($('field-auto-approved-limit')).clear().type('15,00');
  cy.get($('auto-approve')).click();
  cy.get($('dialog-confirm')).click();
  cy.get($('auto-status')).should('have.text', 'Ativa');
  cy.get($('occurrence-status')).should('have.text', 'Agendada');
  cy.get($('occurrence-due')).invoke('text').then((shown) => {
    dueShown = shown;
  });

  // 1. Pausa pela tela, com confirmação.
  asFacilitator();
  cy.get($('menu-pix-automatic')).click();
  cy.get($('processing-pause')).click();
  cy.get($('dialog-question')).should('contain.text', 'Nenhuma execução nova começa até a retomada.');
  cy.get($('dialog-confirm')).click();
  cy.get($('fac-action-result')).should('contain.text', 'Processamento pausado.');
  cy.get($('processing-status')).should('contain.text', 'Pausado');
  checkRow(payerEmail, () => dueShown, 'fac-occurrence-status', 'have.text', 'Agendada');
  checkRow(payerEmail, () => dueShown, 'fac-occurrence-parties', 'contain.text', `De ${payerEmail} para ${receiverEmail}`);

  // 2. Data ao vencimento e varredura: o ciclo acontece (último ciclo muda) e nada é pago.
  cy.then(() => {
    const due = `${dueShown.slice(6, 10)}-${dueShown.slice(3, 5)}-${dueShown.slice(0, 2)}`;
    asFacilitatorApi((desk) => {
      const base = `${API}/facilitator/workspaces/${desk.workspaceId}`;
      cy.request(`${base}/clock`).then(({ body }: { body: { revision: number } }) => {
        cy.request({ method: 'PATCH', url: `${base}/clock`, headers: { 'x-csrf-token': desk.token }, body: { baseRevision: body.revision, date: due } });
      });
    });
  });
  asFacilitator();
  cy.get($('menu-pix-automatic')).click();
  cy.get($('processing-last-cycle')).invoke('text').then((before) => {
    cy.get($('processing-rescan')).click();
    cy.get($('fac-action-result')).should('contain.text', 'Varredura feita:');
    cy.get($('fac-action-note')).should('have.text', 'A turma está pausada: nada será pago até a retomada.');
    checkRow(payerEmail, () => dueShown, 'fac-occurrence-status', 'have.text', 'Vencida, aguardando pagamento');
    // Ausência só se prova por um prazo: o worker consome o pedido da varredura em cerca de 1 s (WORKER_WAKE_POLL_MS) e
    // pula a turma pausada, sem registrar ciclo. Depois de 5 s, nada pago e o último ciclo igual.
    cy.wait(5_000);
    cy.get($('processing-refresh')).click();
    cy.get($('processing-last-cycle')).should('have.text', before);
  });
  checkRow(payerEmail, () => dueShown, 'fac-occurrence-status', 'have.text', 'Vencida, aguardando pagamento');
  checkRow(payerEmail, () => dueShown, 'fac-occurrence-operation', 'not.exist');

  // 3. Retomada e varredura: o worker paga.
  cy.get($('processing-resume')).click();
  cy.get($('dialog-confirm')).click();
  cy.get($('fac-action-result')).should('contain.text', 'Processamento retomado.');
  cy.get($('processing-status')).should('have.text', 'Ativo');
  cy.get($('processing-rescan')).click();
  cy.get($('fac-action-result')).should('contain.text', 'Varredura feita:');
  cy.get($('fac-action-note')).should('not.exist');
  refreshUntil((body) => statusOf(body, payerEmail, dueShown).startsWith('Paga'), 'competência paga pelo worker');
  checkRow(payerEmail, () => dueShown, 'fac-occurrence-operation', 'exist');
  checkRow(payerEmail, () => dueShown, 'fac-occurrence-retry', 'not.exist');
  expectNoTraces([CUSTOMER_PASSWORD]);

  asCustomer(payerEmail);
  cy.get($('balance')).should('have.text', 'R$ 40,00');

  // A autorização é cancelada ao fim: nenhuma cobrança nova em jornadas seguintes.
  asCustomer(receiverEmail);
  cy.then(() => open(authorizationPath));
  cy.get($('auto-cancel')).click();
  cy.get($('dialog-confirm')).click();
  cy.get($('auto-status')).should('have.text', 'Cancelada');
});
