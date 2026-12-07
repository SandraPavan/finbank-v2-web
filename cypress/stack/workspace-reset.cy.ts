// Jornada real contra o Compose: reiniciar uma turma pela tela do facilitador. A turma anterior fica arquivada, só para
// consulta; os clientes dela perdem o acesso e os da turma nova entram com a credencial mostrada uma única vez.
// Cria duas turmas, clientes e créditos definitivos no projeto informado.
import { $, expectNoTraces, open } from '../support/helpers';

const { facilitatorEmail, password } = Cypress.expose() as Record<string, string>;
const NEW_PASSWORD = 'senha nova do cliente reiniciado';
const OLD_PASSWORD = 'senha do cliente da turma anterior';
const alias = `rein-${Date.now()}`;
const CREDENTIAL = /^[0-9A-HJKMNP-TV-Z]{4}(-[0-9A-HJKMNP-TV-Z]{4}){4}$/;

function facilitatorLogin(): void {
  cy.clearAllCookies();
  open('/facilitador');
  cy.get($('field-email')).type(facilitatorEmail ?? '');
  cy.get($('field-password')).type(`${password ?? ''}{enter}`, { log: false });
}

function customerLogin(email: string, secret: string): void {
  cy.clearAllCookies();
  open(`/t/${alias}`);
  cy.get($('field-email')).type(email);
  cy.get($('field-password')).type(`${secret}{enter}`, { log: false });
}

/** Percorre a lista com Carregar mais até achar o texto. */
function findInList(text: string): void {
  cy.get($('workspaces')).then((list) => {
    if (list.text().includes(text)) {
      return;
    }
    cy.get($('load-more')).click();
    findInList(text);
  });
}

it('reinicia a turma pela tela: credenciais novas, clientes antigos sem acesso e a anterior só para consulta', () => {
  // 1. Turma preparada e um cliente dela entra.
  facilitatorLogin();
  cy.get($('prepare-workspace-link')).click();
  cy.get($('field-new-alias')).type(alias);
  cy.get($('field-customers')).clear().type('2');
  cy.get($('field-initial-credit')).clear().type('100,00');
  cy.get($('prepare')).click();
  cy.get($('confirm')).click();
  cy.get($('prepared-email')).first().invoke('text').as('oldEmail', { type: 'static' });
  cy.get($('prepared-credential')).first().invoke('text').as('oldCredential', { type: 'static' });
  cy.get($('prepared-workspace-link')).click();
  cy.location('pathname').as('oldPath', { type: 'static' });
  cy.get<string>('@oldEmail').then((oldEmail) => {
    cy.get<string>('@oldCredential').then((oldCredential) => {
      customerLogin(oldEmail, oldCredential);
      cy.location('pathname').should('eq', '/recuperar');
      cy.get($('field-new-password')).type(OLD_PASSWORD, { log: false });
      cy.get($('field-repeat-password')).type(`${OLD_PASSWORD}{enter}`, { log: false });
      cy.get($('balance')).should('have.text', 'R$ 100,00');
    });
  });

  // 2. Reinício pela tela, com o código digitado.
  facilitatorLogin();
  cy.get<string>('@oldPath').then((oldPath) => open(`${oldPath}/configuracoes`));
  cy.get($('field-reset-customers')).clear().type('2');
  cy.get($('field-reset-initial-credit')).clear().type('50,00');
  cy.get($('reset')).click();
  cy.get($('reset-question')).should('contain.text', `Reiniciar a turma ${alias} com 2 clientes novos e R$ 50,00`);
  cy.get($('field-reset-confirmation')).type('codigo-errado');
  cy.get($('confirm-reset')).click();
  cy.get($('reset-confirm-form')).should('contain.text', 'O código digitado não é o código desta turma.');
  cy.get($('field-reset-confirmation')).clear().type(alias);
  cy.get($('confirm-reset')).click();
  cy.get($('reset-result')).should('contain.text', 'Turma reiniciada');
  cy.get($('alias')).should('have.text', `Turma ${alias} (arquivada)`);
  cy.get($('workspace-archived')).should('be.visible');
  cy.get($('prepared-customer')).should('have.length', 2);
  cy.get($('prepared-email')).first().invoke('text').as('newEmail', { type: 'static' });
  cy.get($('prepared-credential')).first().invoke('text').as('newCredential', { type: 'static' });
  cy.get('@newCredential').then((credential) => {
    expect(String(credential)).to.match(CREDENTIAL);
    expectNoTraces([String(credential)]);
  });

  // 3. A turma nova mostra a origem; a anterior abre só para consulta.
  cy.get($('reset-workspace-link')).click();
  cy.get($('alias')).should('have.text', `Turma ${alias}`);
  cy.get($('customer')).should('have.length', 2);
  cy.get($('menu-settings')).click();
  cy.get($('reset-section')).should('exist');
  cy.get($('previous-workspace-link')).click();
  cy.get($('alias')).should('have.text', `Turma ${alias} (arquivada)`);
  cy.get($('workspace-archived')).should('be.visible');
  cy.get($('customer')).should('have.length', 2);
  cy.get($('toggle-status')).should('not.exist');
  cy.get($('issue-credential')).should('not.exist');
  cy.get($('menu-settings')).click();
  cy.get($('reset-section')).should('not.exist');
  cy.get($('menu-integrity')).click();
  cy.get($('integrity-intro')).should('be.visible');
  cy.get($('reconcile')).should('not.exist');
  cy.get($('menu-education')).click();
  cy.get($('education-current')).should('be.visible');
  cy.get($('education-change')).should('not.exist');
  open('/facilitador/workspaces');
  findInList(`${alias} (arquivada)`);

  // 4. O cliente antigo não entra; o novo entra com a credencial, troca a senha e vê o crédito da turma nova.
  cy.get<string>('@oldEmail').then((oldEmail) => {
    customerLogin(oldEmail, OLD_PASSWORD);
    cy.get($('problem')).should('contain.text', 'Não foi possível entrar');
  });
  cy.get<string>('@newEmail').then((newEmail) => {
    cy.get<string>('@newCredential').then((newCredential) => {
      customerLogin(newEmail, newCredential);
      cy.location('pathname').should('eq', '/recuperar');
      cy.get($('field-new-password')).type(NEW_PASSWORD, { log: false });
      cy.get($('field-repeat-password')).type(`${NEW_PASSWORD}{enter}`, { log: false });
      cy.get($('balance')).should('have.text', 'R$ 50,00');
      expectNoTraces([newCredential, NEW_PASSWORD]);
    });
  });
});
