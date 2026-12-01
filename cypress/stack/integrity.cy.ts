// Jornada real contra o Compose: o facilitador reconcilia a turma pela tela. A turma preparada só por caminhos normais é
// consistente; divergência exige ajuste do dono do banco e fica coberta pelo contrato. Grava uma evidência de reconciliação.
import { $, checkA11y, open } from '../support/helpers';

const { alias, facilitatorEmail, password } = Cypress.expose() as Record<string, string>;

it('reconciliar a turma pela tela: consistente, sem bloqueio, e a execução aparece na lista', () => {
  cy.clearAllCookies();
  open('/facilitador');
  cy.get($('field-email')).type(facilitatorEmail ?? '');
  cy.get($('field-password')).type(`${password ?? ''}{enter}`, { log: false });
  cy.get($('workspace')).contains(alias ?? '').click();
  cy.get($('menu-integrity')).click();
  cy.get('h1').should('have.text', 'Integridade da turma');
  cy.get($('holds-empty')).should('be.visible');
  cy.get($('reconcile')).click();
  cy.get($('confirm')).click();
  cy.get($('reconcile-consistent')).should('have.text', 'Turma consistente; nenhum bloqueio criado.');
  cy.get($('run')).first().within(() => {
    cy.get($('run-purpose')).should('have.text', 'Verificação');
    cy.get($('run-trigger')).should('have.text', 'Disparada pelo facilitador');
    cy.get($('run-result')).should('have.text', 'Consistente');
  });
  cy.get($('holds-empty')).should('be.visible');
  checkA11y();
});
