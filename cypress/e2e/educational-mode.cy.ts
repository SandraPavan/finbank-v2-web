import { $, checkA11y, expectNoTraces, open, press } from '../support/helpers';

const TOKEN = 'T'.repeat(43);
const W = '/facilitator/workspaces/w1';
const PAGE = '/facilitador/workspaces/w1/modo-educacional';
const ID_1 = 'd-0123456789abcdef';
const ID_2 = 'd-fedcba9876543210';
const CODE = 'WXYZ-2345-QRST';

const session = (profile: 'FACILITATOR' | 'CUSTOMER') => ({
  identityId: 'i', profile, workspaceId: profile === 'CUSTOMER' ? 'w1' : null, passwordChangeRequired: false,
  idleExpiresAt: '2026-01-01T00:00:00.000Z', absoluteExpiresAt: '2026-01-01T00:00:00.000Z',
});
const config = (extra: object = {}) => ({
  workspaceId: 'w1', revision: 0, catalogVersion: '2026.11.1', stale: false, mode: 'STUDENT', preset: { kind: 'NONE' },
  enabledDefectIds: [], environment: 'ISOLATED', availableDefectIds: [], ...extra,
});
const api = (method: 'GET' | 'PATCH', path: string, reply: object) => cy.intercept(method, `/api/v1${path}`, reply);

function asFacilitator(): void {
  api('GET', '/auth/csrf', { body: { csrfToken: TOKEN } });
  api('GET', '/auth/me', { body: session('FACILITATOR') });
  api('GET', W, { body: { workspaceId: 'w1', alias: 'turma-a', modality: 'ISOLATED', status: 'ACTIVE', enrollment: { active: false, revision: 0, required: false } } });
  api('GET', `${W}/customers?offset=0`, { body: { items: [], nextOffset: null } });
}

describe('modo educacional da turma', () => {
  beforeEach(asFacilitator);

  it('do menu a todos os permitidos e de volta ao padrão só com o teclado, com confirmação e foco no resultado', () => {
    let reads = 0;
    cy.intercept('GET', `/api/v1${W}/flags`, (request) => {
      reads += 1;
      request.reply({ body: config() });
    });
    let writes = 0;
    cy.intercept('PATCH', `/api/v1${W}/flags`, (request) => {
      writes += 1;
      request.reply({ body: writes === 1 ? config({ revision: 1, preset: { kind: 'ALL' } }) : config({ revision: 2 }) });
    }).as('change');

    open('/facilitador/workspaces/w1');
    cy.get($('menu-education')).focus();
    press('Enter');
    cy.location('pathname').should('eq', PAGE);
    cy.focused().should('match', 'h1').and('have.text', 'Modo educacional');
    cy.get($('menu-education')).should('have.attr', 'aria-current', 'page');
    cy.get($('education-revision')).should('have.text', '0 (padrão)');
    checkA11y();

    cy.get($('education-choice-all')).focus().type(' ');
    cy.get($('education-save')).focus().type('{enter}');
    cy.get($('dialog')).should('be.visible');
    cy.get($('confirm-question')).should('contain.text', 'todos os participantes da turma');
    checkA11y();
    cy.get($('confirm')).focus().type('{enter}');
    cy.wait('@change').then(({ request }) => {
      expect(request.headers['x-csrf-token']).to.equal(TOKEN);
      expect(request.body).to.deep.equal({ baseRevision: 0, configuration: { mode: 'STUDENT', preset: { kind: 'ALL' } } });
    });
    cy.get($('education-saved')).should('have.text', 'Revisão 1 gravada.');
    cy.focused().find($('education-saved')).should('exist');
    cy.get($('education-preset')).should('have.text', 'Todos os permitidos neste ambiente');

    cy.get($('education-choice-none')).focus().type(' ');
    cy.get($('education-save')).focus().type('{enter}');
    cy.wait('@change').its('request.body').should('deep.equal', { baseRevision: 1, configuration: { mode: 'STUDENT', preset: { kind: 'NONE' } } });
    cy.get($('education-saved')).should('have.text', 'Revisão 2 gravada.');
    cy.then(() => expect(reads).to.equal(1));
    checkA11y();
  });

  it('cancelar a confirmação devolve o foco e não envia nada', () => {
    api('GET', `${W}/flags`, { body: config() });
    cy.intercept('PATCH', `/api/v1${W}/flags`, () => {
      throw new Error('não devia gravar');
    });
    open(PAGE);
    cy.get($('education-choice-all')).focus().type(' ');
    cy.get($('education-save')).focus().type('{enter}');
    cy.get($('dialog')).trigger('cancel');
    cy.get($('dialog')).should('not.exist');
    cy.focused().should('have.attr', 'data-testid', 'education-save');
  });

  it('código recusado sem eco e apagado; aceito com o código só no corpo; nada fica no navegador', () => {
    api('GET', `${W}/flags`, { body: config() });
    let writes = 0;
    cy.intercept('PATCH', `/api/v1${W}/flags`, (request) => {
      writes += 1;
      request.reply(writes === 1
        ? { statusCode: 422, headers: { 'content-type': 'application/problem+json' }, body: { type: 'urn:x', title: 't', status: 422, code: 'EDUCATIONAL_CONFIG_INVALID', correlationId: 'corr-12345678' } }
        : { body: config({ revision: 1, preset: { kind: 'LAB' }, enabledDefectIds: [ID_1] }) });
    }).as('change');
    open(PAGE);
    cy.get($('education-choice-lab')).focus().type(' ');
    cy.get($('field-lab-code')).type(`${CODE}{enter}`);
    cy.wait('@change').its('request.body.configuration').should('deep.equal', { mode: 'STUDENT', preset: { kind: 'LAB', code: CODE } });
    cy.get($('error-lab-code')).should('have.text', 'Código não aceito.');
    cy.get($('field-lab-code')).should('have.value', '').and('have.focus');
    checkA11y();
    cy.get($('field-lab-code')).type(`${CODE.toLowerCase()}{enter}`);
    cy.wait('@change').its('request.body.configuration.preset.code').should('equal', CODE);
    cy.get($('education-saved')).should('have.text', 'Revisão 1 gravada.');
    cy.get($('education-active')).should('have.text', '1 defeito ativo');
    cy.get('body').should('not.contain.text', CODE);
    expectNoTraces([CODE, CODE.toLowerCase()]);
  });

  it('conflito recarrega o estado atual sem reenviar; seleção controlada com identificadores opacos', () => {
    let reads = 0;
    cy.intercept('GET', `/api/v1${W}/flags`, (request) => {
      reads += 1;
      request.reply({ body: reads === 1 ? config({ availableDefectIds: [ID_1, ID_2] }) : config({ revision: 3, preset: { kind: 'ALL' }, availableDefectIds: [ID_1, ID_2] }) });
    });
    let writes = 0;
    cy.intercept('PATCH', `/api/v1${W}/flags`, (request) => {
      writes += 1;
      request.reply(writes === 1
        ? { statusCode: 409, headers: { 'content-type': 'application/problem+json' }, body: { type: 'urn:x', title: 't', status: 409, code: 'CONFIGURATION_CONFLICT', correlationId: 'corr-12345678' } }
        : { body: config({ revision: 4, mode: 'CONTROLLED', preset: null, enabledDefectIds: [ID_2], availableDefectIds: [ID_1, ID_2] }) });
    }).as('change');
    open(PAGE);
    cy.get($('education-choice-controlled')).focus().type(' ');
    cy.get($('education-defect')).should('have.length', 2).last().focus().type(' ');
    cy.get($('education-save')).focus().type('{enter}');
    cy.wait('@change').its('request.body').should('deep.equal', { baseRevision: 0, configuration: { mode: 'CONTROLLED', enabledDefectIds: [ID_2] } });
    cy.get($('problem')).should('contain.text', 'A configuração mudou enquanto você editava.');
    cy.focused().find($('problem')).should('exist');
    cy.get($('education-revision')).should('have.text', '3');
    cy.then(() => expect(writes).to.equal(1));
    cy.get($('education-choice-controlled')).focus().type(' ');
    cy.get($('education-defect')).last().focus().type(' ');
    cy.get($('education-save')).focus().type('{enter}');
    cy.wait('@change').its('request.body.baseRevision').should('equal', 3);
    cy.get($('education-mode')).should('have.text', 'Controlado');
    checkA11y();
  });
});

describe('modo educacional pelo cliente', () => {
  it('o roteador recusa a página e nada é pedido à rota do facilitador', () => {
    api('GET', '/auth/csrf', { body: { csrfToken: TOKEN } });
    api('GET', '/auth/me', { body: session('CUSTOMER') });
    cy.intercept('GET', '/api/v1/facilitator/**', () => {
      throw new Error('não devia consultar');
    });
    open(PAGE);
    cy.get($('message')).should('contain.text', 'não tem acesso');
    cy.get($('education-form')).should('not.exist');
  });
});
