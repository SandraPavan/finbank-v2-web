import { $, checkA11y, expectNoTraces, open, press } from '../support/helpers';

const TOKEN = 'T'.repeat(43);
const session = (profile: string) => ({
  identityId: 'i', profile, workspaceId: profile === 'CUSTOMER' ? 'w' : null, passwordChangeRequired: false,
  idleExpiresAt: '2026-01-01T00:00:00.000Z', absoluteExpiresAt: '2026-01-01T00:00:00.000Z',
});
const problem = (statusCode: number, code: string) => ({
  statusCode, headers: { 'content-type': 'application/problem+json' }, body: { status: statusCode, code, correlationId: 'corr-12345678' },
});
const api = (method: 'GET' | 'POST' | 'DELETE', path: string, reply: object) => cy.intercept(method, `/api/v1${path}`, reply);
const key = (id: string, type: string, value: string) => ({ id, type, value, status: 'ACTIVE', createdAt: '2026-11-30T12:00:00.000Z', deletedAt: null });
const CPF = key('k1', 'CPF', '52998224725');
const RANDOM = key('k2', 'RANDOM', '3f2a6c1e-8b4d-4e2f-9a7c-1d2e3f4a5b6c');
const account = (status = 'ACTIVE') => ({ body: { accountId: 'a1', status, integrityHold: false, balance: '0.00', currency: 'BRL' } });

beforeEach(() => {
  api('GET', '/auth/csrf', { body: { csrfToken: TOKEN } });
  api('GET', '/auth/me', { body: session('CUSTOMER') });
  api('GET', '/accounts/me/statement', { body: { accountId: 'a1', items: [], nextCursor: null } });
});

describe('chaves PIX do cliente', () => {
  it('da área do cliente ao cadastro e à exclusão, só com o teclado', () => {
    api('GET', '/accounts/me', account());
    let listed: unknown[] = [];
    cy.intercept('GET', '/api/v1/pix/keys', (request) => request.reply({ body: { items: listed } })).as('list');
    cy.intercept('POST', '/api/v1/pix/keys', (request) => {
      listed = [CPF];
      request.reply({ statusCode: 201, body: CPF });
    }).as('create');
    cy.intercept('DELETE', '/api/v1/pix/keys/k1', (request) => {
      listed = [];
      request.reply({ body: { ...CPF, status: 'DELETED', deletedAt: '2026-11-30T13:00:00.000Z' } });
    }).as('delete');

    open('/inicio');
    cy.get($('pix-keys-link')).focus();
    press('Enter');
    cy.location('pathname').should('eq', '/inicio/chaves');
    cy.focused().should('match', 'h1').and('contain.text', 'Chaves PIX');
    cy.get($('pix-keys-empty')).should('contain.text', 'Você ainda não tem chaves PIX.');
    checkA11y();

    cy.get($('pix-key-type-CPF')).focus().check();
    cy.get($('pix-key-create')).focus().type('{enter}');
    cy.get($('confirm-question')).should('have.text', 'Cadastrar uma chave CPF? O valor vem do seu cadastro.');
    checkA11y();
    cy.get($('confirm')).focus().type('{enter}');
    cy.wait('@create').then(({ request }) => {
      expect(request.body).to.deep.equal({ type: 'CPF' });
      expect(request.headers['idempotency-key']).to.match(/^[A-Za-z0-9_-]{22}$/);
      expect(request.headers).to.include({ 'x-csrf-token': TOKEN });
    });
    cy.get($('pix-key-notice')).should('have.text', 'Chave CPF cadastrada: 529.982.247-25.');
    cy.get($('pix-key-text')).should('contain.text', '529.982.247-25');
    cy.get($('pix-key-type-CPF')).should('be.disabled');
    checkA11y();

    cy.get($('pix-key-delete')).focus().type('{enter}');
    cy.get($('confirm-question')).should('have.text', 'Excluir a chave CPF 529.982.247-25? Ela deixará de receber transferências.');
    cy.get($('confirm')).focus().type('{enter}');
    cy.wait('@delete');
    cy.get($('pix-key-notice')).should('have.text', 'Chave excluída.');
    cy.get($('pix-keys-empty')).should('exist');
    expectNoTraces(['52998224725', '529.982.247-25']);
  });

  it('limite, recusa de dado indisponível e conta bloqueada: estados acessíveis', () => {
    api('GET', '/accounts/me', account());
    api('GET', '/pix/keys', { body: { items: [CPF, RANDOM, key('k3', 'RANDOM', '4a2a6c1e-8b4d-4e2f-9a7c-1d2e3f4a5b6c'), key('k4', 'RANDOM', '5a2a6c1e-8b4d-4e2f-9a7c-1d2e3f4a5b6c'), key('k5', 'EMAIL', 'ana@example.test')] } });
    open('/inicio/chaves');
    cy.get($('pix-keys-full')).should('contain.text', 'Você já tem 5 chaves.');
    cy.get($('pix-key-count')).should('have.text', '5 de 5 chaves');
    checkA11y();

    api('GET', '/pix/keys', { body: { items: [] } });
    api('POST', '/pix/keys', problem(422, 'PIX_KEY_DATA_UNAVAILABLE'));
    open('/inicio/chaves');
    cy.get($('pix-key-type-PHONE')).check();
    cy.get($('pix-key-create')).click();
    cy.get($('confirm')).click();
    cy.get($('problem')).should('contain.text', 'Seu cadastro não tem celular válido para chave PIX.');
    checkA11y();

    api('GET', '/accounts/me', account('BLOCKED'));
    api('GET', '/pix/keys', { body: { items: [CPF] } });
    open('/inicio/chaves');
    cy.get($('pix-keys-blocked')).should('contain.text', 'Sua conta está bloqueada');
    cy.get($('pix-key-form')).should('not.exist');
    cy.get($('pix-key-delete')).should('exist');
    checkA11y();
  });
});
