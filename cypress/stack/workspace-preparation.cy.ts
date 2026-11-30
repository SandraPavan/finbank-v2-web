// Jornada real contra o Compose: preparação de turma nova pela tela do facilitador e primeiro acesso de um cliente.
// Cria uma turma, clientes e créditos definitivos no projeto informado.
import { $, expectNoTraces, open } from '../support/helpers';

const { facilitatorEmail, password } = Cypress.expose() as Record<string, string>;
const NEW_PASSWORD = 'senha nova do cliente preparado';
const alias = `prep-${Date.now()}`;

it('prepara uma turma pela tela e o cliente entra com a credencial, troca a senha e vê o crédito inicial', () => {
  cy.clearAllCookies();
  open('/facilitador');
  cy.get($('field-email')).type(facilitatorEmail ?? '');
  cy.get($('field-password')).type(`${password ?? ''}{enter}`, { log: false });
  cy.get($('prepare-workspace-link')).click();
  cy.get($('field-new-alias')).type(alias);
  cy.get($('field-customers')).clear().type('2');
  cy.get($('field-initial-credit')).clear().type('100,00');
  cy.get($('prepare')).click();
  cy.get($('confirm-question')).should('contain.text', `Preparar a turma ${alias} com 2 clientes`);
  cy.get($('confirm')).click();
  cy.get($('prepared-customer')).should('have.length', 2);
  cy.get($('prepared-email')).first().invoke('text').then((email) => {
    cy.get($('prepared-credential')).first().invoke('text').then((credential) => {
      expect(credential).to.match(/^[0-9A-HJKMNP-TV-Z]{4}(-[0-9A-HJKMNP-TV-Z]{4}){4}$/);
      expectNoTraces([credential]);
      cy.get($('prepared-workspace-link')).click();
      cy.get($('customer')).should('have.length', 2);

      cy.clearAllCookies();
      open(`/t/${alias}`);
      cy.get($('field-email')).type(email);
      cy.get($('field-password')).type(`${credential}{enter}`, { log: false });
      cy.location('pathname').should('eq', '/recuperar');
      cy.get($('field-new-password')).type(NEW_PASSWORD, { log: false });
      cy.get($('field-repeat-password')).type(`${NEW_PASSWORD}{enter}`, { log: false });
      cy.get($('balance')).should('have.text', 'R$ 100,00');
      cy.get($('statement-item')).should('have.length', 1).first().should('contain.text', 'Crédito educacional');
      expectNoTraces([credential, NEW_PASSWORD]);
    });
  });
});
