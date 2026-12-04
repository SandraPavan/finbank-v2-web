// Jornada real contra o Compose: o facilitador lê e muda o modo educacional da turma pela tela. Cobre leitura, troca para
// todos os permitidos (a contagem mostrada é conferida contra a configuração devolvida pela API, qualquer que seja o
// catálogo vigente) e volta ao padrão, código desconhecido recusado e conflito de revisão (provocado por uma gravação
// direta na API com a mesma sessão). Termina no padrão, sem nada ativo.
import { TEXTS } from '../../src/texts';
import { $, checkA11y, expectNoTraces, open } from '../support/helpers';

const { alias, facilitatorEmail, password } = Cypress.expose() as Record<string, string>;
const API = '/api/v1';
const UNKNOWN_CODE = 'ZZZZ-ZZZZ-ZZZZ';

function revisionShown(): Cypress.Chainable<number> {
  return cy.get($('education-revision')).invoke('text').then((text) => Number.parseInt(text, 10));
}

it('modo educacional pela tela: leitura, todos os permitidos, código recusado, conflito e volta ao padrão', () => {
  cy.clearAllCookies();
  open('/facilitador');
  cy.get($('field-email')).type(facilitatorEmail ?? '');
  cy.get($('field-password')).type(`${password ?? ''}{enter}`, { log: false });
  cy.get($('workspace')).contains(alias ?? '').click();
  cy.get($('menu-education')).click();
  cy.get('h1').should('have.text', 'Modo educacional');
  cy.get($('education-environment')).should('have.text', 'Isolado (instância de uma pessoa)');
  cy.get($('education-active')).should('have.text', 'Nenhum defeito ativo');
  checkA11y();

  revisionShown().then((start) => {
    cy.get($('education-choice-all')).check();
    cy.get($('education-save')).click();
    cy.get($('confirm')).click();
    cy.get($('education-saved')).should('have.text', `Revisão ${start + 1} gravada.`);
    cy.get($('education-preset')).should('have.text', 'Todos os permitidos neste ambiente');
    // Todos os permitidos: a tela mostra a contagem que a API resolveu, igual à lista do que o ambiente permite.
    cy.location('pathname').then((pathname) => {
      cy.request(`${API}/facilitator/workspaces/${pathname.split('/')[3] ?? ''}/flags`).then(({ body }: { body: { enabledDefectIds: string[]; availableDefectIds: string[] } }) => {
        expect([...body.enabledDefectIds].sort()).to.deep.equal([...body.availableDefectIds].sort());
        cy.get($('education-active')).should('have.text', TEXTS.educationActive(body.enabledDefectIds.length));
      });
    });

    cy.get($('education-choice-lab')).check();
    cy.get($('field-lab-code')).type(`${UNKNOWN_CODE}{enter}`);
    cy.get($('error-lab-code')).should('have.text', 'Código não aceito.');
    cy.get($('field-lab-code')).should('have.value', '');
    cy.get($('education-revision')).should('have.text', String(start + 1));
    expectNoTraces([UNKNOWN_CODE]);

    // Outra gravação chega antes: a tela ainda mostra a revisão anterior.
    cy.location('pathname').then((pathname) => {
      const workspaceId = pathname.split('/')[3] ?? '';
      cy.request(`${API}/auth/csrf`).then(({ body }: { body: { csrfToken: string } }) => {
        cy.request({
          method: 'PATCH', url: `${API}/facilitator/workspaces/${workspaceId}/flags`, headers: { 'x-csrf-token': body.csrfToken },
          body: { baseRevision: start + 1, configuration: { mode: 'CONTROLLED', enabledDefectIds: [] } },
        }).its('body.revision').should('equal', start + 2);
      });
    });
    cy.get($('education-choice-none')).check();
    cy.get($('education-save')).click();
    cy.get($('problem')).should('contain.text', 'A configuração mudou enquanto você editava.');
    cy.get($('education-revision')).should('have.text', String(start + 2));
    cy.get($('education-mode')).should('have.text', 'Controlado');

    cy.get($('education-choice-none')).check();
    cy.get($('education-save')).click();
    cy.get($('education-saved')).should('have.text', `Revisão ${start + 3} gravada.`);
    cy.get($('education-preset')).should('have.text', 'Padrão, sem defeitos');
    checkA11y();
  });
});
