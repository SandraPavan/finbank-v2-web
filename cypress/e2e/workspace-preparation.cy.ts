import { $, checkA11y, expectNoTraces, open, press } from '../support/helpers';

const TOKEN = 'T'.repeat(43);
const CREDENTIALS = ['AAAA-BBBB-CCCC-DDDD-EEEE', 'FFFF-GGGG-HHHH-JJJJ-KKKK'];
const session = {
  identityId: 'i', profile: 'FACILITATOR', workspaceId: null, passwordChangeRequired: false,
  idleExpiresAt: '2026-01-01T00:00:00.000Z', absoluteExpiresAt: '2026-01-01T00:00:00.000Z',
};
const api = (method: 'GET' | 'POST', path: string, reply: object) => cy.intercept(method, `/api/v1${path}`, reply);
const customer = (name: string, credential: string) => ({
  reference: `customer:${name}`, customerId: `c-${name}`, email: `${name}@example.test`, accountId: `a-${name}`, initialBalance: '100.00',
  temporaryCredential: credential, credentialExpiresAt: '2026-11-30T12:00:00.000Z',
});

beforeEach(() => {
  api('GET', '/auth/csrf', { body: { csrfToken: TOKEN } });
  api('GET', '/auth/me', { body: session });
  api('GET', '/facilitator/workspaces?offset=0', { body: { items: [], nextOffset: null } });
  api('GET', '/facilitator/seed-catalog', {
    body: { items: [{ seedId: 'turma-basica', version: 1, description: 'Turma básica.', parameters: { customers: { min: 1, max: 10, default: 3 }, initialCredit: { min: '0.00', max: '1000.00', default: '100.00' } }, creates: [] }] },
  });
});

describe('preparar nova turma', () => {
  it('da lista à turma preparada só com o teclado; credenciais uma vez e sem rastro', () => {
    api('POST', '/facilitator/workspace-preparations', {
      statusCode: 201,
      body: {
        preparationId: 'p1', workspaceId: 'w9', alias: 'turma-nova', modality: 'SHARED', seed: { seedId: 'turma-basica', version: 1 },
        parameters: { customers: 2, initialCredit: '100.00' }, createdAt: '2026-11-29T12:00:00.000Z',
        customers: [customer('ana', CREDENTIALS[0] ?? ''), customer('bruno', CREDENTIALS[1] ?? '')],
      },
    }).as('prepare');
    open('/facilitador/workspaces');
    cy.get($('prepare-workspace-link')).focus();
    press('Enter');
    cy.location('pathname').should('eq', '/facilitador/workspaces/nova');
    cy.focused().should('match', 'h1').and('have.text', 'Preparar nova turma');
    cy.get($('field-customers')).should('have.value', '3');
    checkA11y();
    cy.get($('field-new-alias')).type('turma-nova');
    cy.get($('modality-shared')).check();
    cy.get($('field-customers')).clear().type('2{enter}');
    cy.get($('dialog')).should('be.visible');
    checkA11y();
    cy.get($('confirm')).click();
    cy.wait('@prepare').then(({ request }) => {
      expect(request.headers['x-csrf-token']).to.equal(TOKEN);
      expect(request.body).to.deep.equal({ seedId: 'turma-basica', seedVersion: 1, alias: 'turma-nova', modality: 'SHARED', customers: 2, initialCredit: '100.00' });
    });
    cy.focused().should('match', 'h1').and('have.text', 'Turma preparada');
    cy.get($('prepared-credential')).should('have.length', 2);
    checkA11y();
    expectNoTraces(CREDENTIALS);
    cy.get($('prepared-workspace-link')).should('have.attr', 'href', '/facilitador/workspaces/w9');
    cy.go('back');
    cy.go('forward');
    cy.contains(CREDENTIALS[0] ?? '').should('not.exist');
  });

  it('código já usado aparece no campo', () => {
    api('POST', '/facilitator/workspace-preparations', { statusCode: 409, headers: { 'content-type': 'application/problem+json' }, body: { status: 409, code: 'WORKSPACE_ALIAS_TAKEN', correlationId: 'corr-12345678' } });
    open('/facilitador/workspaces/nova');
    cy.get($('field-new-alias')).type('turma-nova');
    cy.get($('prepare')).click();
    cy.get($('confirm')).click();
    cy.get($('error-new-alias')).should('have.text', 'Este código de turma já está em uso.');
    cy.focused().should('have.attr', 'data-testid', 'field-new-alias');
    checkA11y();
  });
});
