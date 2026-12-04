// Jornada real contra o Compose, pela interface do facilitador: política, código de inscrição, decisões e relógio.
// Cria solicitações e um cliente na turma informada; devolve política, código e data do ambiente ao fim.
import { $, expectNoTraces, open } from '../support/helpers';

const { alias, facilitatorEmail, password } = Cypress.expose() as Record<string, string>;
const APPLICANT_PASSWORD = 'senha da solicitação na jornada';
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

function enterAsFacilitator(): void {
  cy.clearAllCookies();
  open('/facilitador');
  cy.get($('field-email')).type(facilitatorEmail ?? '');
  cy.get($('field-password')).type(`${password ?? ''}{enter}`, { log: false });
  cy.get($('workspace')).contains(alias ?? '').click();
  cy.get($('workspace-menu')).should('be.visible');
}

function apply(email: string, cpf: string, code: string): void {
  cy.clearAllCookies();
  open(`/t/${alias}/abrir-conta`);
  cy.get($('field-name')).type(`Pessoa ${email.split('@')[0] ?? ''}`);
  cy.get($('field-cpf')).type(cpf);
  cy.get($('field-birth-date')).type('1990-05-20');
  cy.get($('field-email')).type(email);
  cy.get($('field-phone')).type('11987654321');
  cy.get($('field-password')).type(APPLICANT_PASSWORD, { log: false });
  cy.get($('field-repeat-password')).type(APPLICANT_PASSWORD, { log: false });
  cy.get($('field-enrollment-code')).type(code);
  cy.get($('submit')).click();
  cy.get($('onboarding-pending')).should('be.visible');
}

function decide(email: string, action: 'approve' | 'reject', shown: string): void {
  cy.contains($('request'), email).within(() => cy.get($(action)).click());
  cy.get($('confirm')).click();
  cy.contains($('request'), email).find($('request-status')).should('have.text', shown);
}

function changeDate(date: string, shown: string): void {
  cy.get($('field-new-date')).clear().type(date);
  cy.get($('change-clock')).click();
  cy.get($('confirm')).click();
  cy.get($('clock-date')).should('have.text', `Data atual: ${shown}`);
}

it('política manual, código, aprovação e rejeição, relógio e restauração pela interface do facilitador', () => {
  const approved = `aprovada-${run}@jornada.test`;
  const rejected = `rejeitada-${run}@jornada.test`;

  enterAsFacilitator();
  cy.get($('menu-settings')).click();
  cy.get($('mode-manual')).check();
  cy.get($('save-policy')).click();
  cy.get($('policy-saved')).should('be.visible');
  cy.get($('issue-code')).click();
  cy.get($('confirm')).click();
  cy.get($('enrollment-code')).invoke('text').then((code) => {
    expect(code).to.match(/^[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}$/);
    expectNoTraces([code]);
    cy.get($('close')).click();
    cy.contains(code).should('not.exist');
    cy.get($('enrollment-status')).should('have.text', 'Há um código vigente.');

    apply(approved, syntheticCpf(run), code);
    apply(rejected, syntheticCpf(run + 1), code);
  });

  enterAsFacilitator();
  cy.get($('menu-requests')).click();
  decide(approved, 'approve', 'Aprovada');
  decide(rejected, 'reject', 'Rejeitada');
  cy.get($('menu-customers')).click();
  cy.contains($('customer'), approved).should('be.visible');

  cy.get($('menu-settings')).click();
  cy.get($('clock-date')).invoke('text').then((text) => {
    const [day = '', month = '', year = ''] = text.replace('Data atual: ', '').split('/');
    const plus = (days: number): [string, string] => {
      const iso = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day) + days)).toISOString().slice(0, 10);
      return [iso, `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`];
    };
    // Avança no máximo 366 dias por mudança: além disso a API recusa e a tela mostra no campo, sem mudar a data.
    cy.get($('field-new-date')).clear().type(plus(367)[0]);
    cy.get($('change-clock')).click();
    cy.get($('confirm')).click();
    cy.get($('error-new-date')).should('have.text', 'A data avança no máximo 366 dias por vez. Para ir mais longe, mude em etapas.');
    cy.focused().should('have.attr', 'data-testid', 'field-new-date');
    cy.get($('clock-date')).should('have.text', `Data atual: ${day}/${month}/${year}`);
    changeDate(...plus(366));
    changeDate(`${year}-${month}-${day}`, `${day}/${month}/${year}`);
  });
  cy.get($('revoke-code')).click();
  cy.get($('confirm')).click();
  cy.get($('enrollment-status')).should('have.text', 'Nenhum código vigente.');
  cy.get($('mode-automatic')).check();
  cy.get($('save-policy')).click();
  cy.get($('policy-saved')).should('be.visible');
});
