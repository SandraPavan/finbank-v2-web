import { describe, expect, it } from 'vitest';
import { Api } from '../api/api';
import { ApiError, Http } from '../api/http';
import { type Answer, fakeApi, opened, OTHER_TOKEN, problem, sessionBody, TOKEN } from './support';

function setup(routes: Record<string, Answer | Answer[]>) {
  const fake = fakeApi(routes);
  return { ...fake, api: new Api(new Http({ fetch: fake.send })) };
}

async function failure(work: Promise<unknown>): Promise<ApiError> {
  const error = await work.then(() => undefined, (e: unknown) => e);
  expect(error).toBeInstanceOf(ApiError);
  return error as ApiError;
}

describe('token CSRF', () => {
  it('é obtido antes da primeira escrita e renovado pelo login', async () => {
    const s = setup({ 'POST /auth/customer/login': opened('CUSTOMER'), 'POST /auth/logout-all': { status: 204 } });
    await s.api.loginCustomer('turma', 'a@b', 'x');
    await s.api.logoutAll();
    expect(s.calls.map((c) => [c.method, c.path, c.token])).toEqual([
      ['GET', '/auth/csrf', null], ['POST', '/auth/customer/login', TOKEN], ['POST', '/auth/logout-all', OTHER_TOKEN],
    ]);
  });

  it('depois de sair é obtido de novo', async () => {
    const s = setup({ 'POST /auth/logout': { status: 204 }, 'POST /auth/facilitator/login': opened('FACILITATOR') });
    await s.api.logout();
    await s.api.loginFacilitator('a@b', 'x');
    expect(s.calls.map((c) => c.path)).toEqual(['/auth/csrf', '/auth/logout', '/auth/csrf', '/auth/facilitator/login']);
  });

  it('recusa renova o token e não reenvia a escrita', async () => {
    const s = setup({
      'GET /auth/csrf': [{ body: { csrfToken: TOKEN } }, { body: { csrfToken: OTHER_TOKEN } }],
      'POST /auth/password/change': [problem(403, 'CSRF_VALIDATION_FAILED'), opened('CUSTOMER')],
    });
    expect((await failure(s.api.changePassword('a', 'b'))).code).toBe('CSRF_VALIDATION_FAILED');
    expect(s.calls.filter((c) => c.method === 'POST')).toHaveLength(1);
    await s.api.changePassword('a', 'b');
    expect(s.calls.at(-1)?.token).toBe(OTHER_TOKEN);
  });

  it('leituras não levam token', async () => {
    const s = setup({ 'GET /auth/me': { body: sessionBody('CUSTOMER') } });
    await s.api.me();
    expect(s.calls[0]?.token).toBeNull();
  });
});

describe('requisições', () => {
  it('usam a própria origem, sem cache nem redirecionamento, e codificam o caminho', async () => {
    const s = setup({ 'GET /facilitator/workspaces/a%2F..%2Fb': { body: { workspaceId: 'x', alias: null } } });
    await s.api.workspace('a/../b');
    const [url, init] = (s.send as unknown as { mock: { calls: [string, RequestInit][] } }).mock.calls[0] ?? [];
    expect(url).toBe('/api/v1/facilitator/workspaces/a%2F..%2Fb');
    expect(init).toMatchObject({ credentials: 'same-origin', cache: 'no-store', redirect: 'error' });
  });
});

describe('falhas', () => {
  it.each([
    ['rede', 'network', 'TEMPORARY_UNAVAILABLE'],
    ['proxy sem API', { status: 502, body: '<html>502</html>' }, 'TEMPORARY_UNAVAILABLE'],
    ['503 da API', problem(503, 'TEMPORARY_UNAVAILABLE'), 'TEMPORARY_UNAVAILABLE'],
    ['500', problem(500, 'INTERNAL_ERROR'), 'INTERNAL_ERROR'],
    ['404 sem problema', { status: 404, body: 'x' }, 'UNEXPECTED_RESPONSE'],
    ['código estranho', { status: 400, body: { code: '<b>x</b>' } }, 'UNEXPECTED_RESPONSE'],
    ['HTML com 200', { body: '<html></html>' }, 'UNEXPECTED_RESPONSE'],
    ['campo ausente', { body: { ...sessionBody('CUSTOMER'), profile: undefined } }, 'UNEXPECTED_RESPONSE'],
    ['perfil desconhecido', { body: { ...sessionBody('CUSTOMER'), profile: 'ADMIN' } }, 'UNEXPECTED_RESPONSE'],
    ['sinal ausente', { body: { ...sessionBody('CUSTOMER'), passwordChangeRequired: 'sim' } }, 'UNEXPECTED_RESPONSE'],
  ] as [string, Answer, string][])('%s', async (_label, answer, code) => {
    const s = setup({ 'GET /auth/me': answer });
    expect((await failure(s.api.me())).code).toBe(code);
  });

  it('correlação e espera só em formato conhecido', async () => {
    const s = setup({ 'GET /auth/me': [problem(429, 'RATE_LIMIT_EXCEEDED', { 'Retry-After': '30' }), { status: 429, headers: { 'Retry-After': 'amanhã', 'X-Correlation-ID': '<img>' }, body: { code: 'RATE_LIMIT_EXCEEDED' } }] });
    expect(await failure(s.api.me())).toMatchObject({ correlationId: 'corr-12345678', retryAfterSeconds: 30 });
    expect(await failure(s.api.me())).toMatchObject({ correlationId: null, retryAfterSeconds: null });
  });

  it.each([
    { items: {}, nextOffset: null }, { items: [], nextOffset: '20' }, { items: [{ workspaceId: 1, alias: null }], nextOffset: null },
  ])('página fora do contrato nunca vira dado parcial: %j', async (body) => {
    const s = setup({ 'GET /facilitator/workspaces?offset=0': { body } });
    expect((await failure(s.api.workspaces(0))).code).toBe('UNEXPECTED_RESPONSE');
  });

  it.each([{ temporaryCredential: 'X', expiresAt: 'x' }, { expiresAt: '2026-01-01T00:00:00Z' }])('credencial fora do contrato: %j', async (body) => {
    const s = setup({ 'POST /facilitator/workspaces/w/customers/c/password-reset': { body } });
    expect((await failure(s.api.resetCustomerPassword('w', 'c'))).code).toBe('UNEXPECTED_RESPONSE');
  });
});

describe('campos recusados', () => {
  it('lê só nomes de campo em formato conhecido, sem valores e sem repetição', async () => {
    const body = { code: 'VALIDATION_ERROR', correlationId: 'corr-12345678', errors: [{ field: 'cpf' }, { field: 'cpf' }, { field: 'birthDate' }, { field: '<b>x</b>' }, { field: 7 }, 'name', null] };
    const s = setup({ 'POST /onboarding/requests': { status: 400, body } });
    const error = await failure(s.api.submitOnboarding(FORM));
    expect(error.fields).toEqual(['cpf', 'birthDate']);
  });

  it('sem código conhecido, nenhum campo', async () => {
    const s = setup({ 'POST /onboarding/requests': { status: 400, body: { code: '<x>', errors: [{ field: 'cpf' }] } } });
    expect(await failure(s.api.submitOnboarding(FORM))).toMatchObject({ code: 'UNEXPECTED_RESPONSE', fields: [] });
  });
});

const FORM = { alias: 'turma-a', enrollmentCode: '', name: 'Ana', cpf: '529.982.247-25', birthDate: '2000-01-31', email: 'a@b.test', phone: '11987654321', password: 'senha de teste longa' };
const CREDENTIAL = 'ABCD-EFGH-JKMN-PQRS-TVWX';

describe('abertura de conta', () => {
  it('envia exatamente os campos, com o código só quando preenchido', async () => {
    const s = setup({ 'POST /onboarding/requests': { status: 201, body: { requestId: 'r1', status: 'APPROVED' } } });
    expect(await s.api.submitOnboarding(FORM)).toEqual({ status: 'APPROVED', requestId: 'r1' });
    const expected: Partial<typeof FORM> = { ...FORM };
    delete expected.enrollmentCode;
    expect(s.calls.at(-1)).toMatchObject({ token: TOKEN });
    expect(s.calls.at(-1)?.body).toEqual(expected);
    await s.api.submitOnboarding({ ...FORM, enrollmentCode: 'ABCD-1234' });
    expect(s.calls.at(-1)?.body).toEqual({ ...FORM, enrollmentCode: 'ABCD-1234' });
  });

  it('pendente traz a credencial de consulta', async () => {
    const body = { requestId: 'r1', status: 'PENDING', statusCredential: CREDENTIAL, statusCredentialExpiresAt: '2026-11-30T12:00:00.000Z' };
    const s = setup({ 'POST /onboarding/requests': { status: 201, body } });
    expect(await s.api.submitOnboarding(FORM)).toEqual({ status: 'PENDING', requestId: 'r1', statusCredential: CREDENTIAL, statusCredentialExpiresAt: body.statusCredentialExpiresAt });
  });

  it.each([
    { requestId: 'r1', status: 'REJECTED' },
    { requestId: 'r1', status: 'PENDING' },
    { requestId: 'r1', status: 'PENDING', statusCredential: 'abcd', statusCredentialExpiresAt: '2026-11-30T12:00:00.000Z' },
    { requestId: 'r1', status: 'PENDING', statusCredential: CREDENTIAL, statusCredentialExpiresAt: 'amanhã' },
  ])('resposta fora do contrato: %j', async (body) => {
    const s = setup({ 'POST /onboarding/requests': { status: 201, body } });
    expect((await failure(s.api.submitOnboarding(FORM))).code).toBe('UNEXPECTED_RESPONSE');
  });

  it('consulta envia número e credencial e devolve só o estado', async () => {
    const s = setup({ 'POST /onboarding/requests/status': [{ body: { requestId: 'r1', status: 'REJECTED' } }, { body: { requestId: 'r1', status: 'OUTRO' } }] });
    expect(await s.api.onboardingStatus('r1', CREDENTIAL)).toBe('REJECTED');
    expect(s.calls.at(-1)?.body).toEqual({ requestId: 'r1', credential: CREDENTIAL });
    expect((await failure(s.api.onboardingStatus('r1', CREDENTIAL))).code).toBe('UNEXPECTED_RESPONSE');
  });
});

const ITEM = { entryId: 'e1', operationId: 'o1', type: 'EDUCATIONAL_CREDIT', modality: null, direction: 'CREDIT', amount: '150.07', status: 'COMPLETED', reversesOperationId: null, occurredAt: '2026-11-29T12:00:00.000Z' };

describe('conta e extrato', () => {
  it('conta própria com saldo em texto', async () => {
    const s = setup({ 'GET /accounts/me': { body: { accountId: 'a1', status: 'BLOCKED', balance: '90071992547409.93', currency: 'BRL' } } });
    expect(await s.api.ownAccount()).toEqual({ accountId: 'a1', status: 'BLOCKED', balance: '90071992547409.93' });
  });

  it.each([
    { accountId: 'a1', status: 'ACTIVE', balance: 150.07, currency: 'BRL' },
    { accountId: 'a1', status: 'ACTIVE', balance: '150.1', currency: 'BRL' },
    { accountId: 'a1', status: 'ACTIVE', balance: '-1.00', currency: 'BRL' },
    { accountId: 'a1', status: 'ACTIVE', balance: '1.00', currency: 'USD' },
    { accountId: 'a1', status: 'CLOSED', balance: '1.00', currency: 'BRL' },
  ])('conta fora do contrato: %j', async (body) => {
    const s = setup({ 'GET /accounts/me': { body } });
    expect((await failure(s.api.ownAccount())).code).toBe('UNEXPECTED_RESPONSE');
  });

  it('extrato: primeira página sem cursor; a seguinte repassa o cursor opaco como veio', async () => {
    const cursor = 's1.1764417600000.e1/+?&=';
    const s = setup({
      'GET /accounts/me/statement': { body: { accountId: 'a1', items: [ITEM], nextCursor: cursor } },
      [`GET /accounts/me/statement?cursor=${encodeURIComponent(cursor)}`]: { body: { accountId: 'a1', items: [], nextCursor: null } },
    });
    const first = await s.api.ownStatement('');
    expect(first).toEqual({ items: [{ entryId: 'e1', type: 'EDUCATIONAL_CREDIT', modality: null, direction: 'CREDIT', amount: '150.07', occurredAt: ITEM.occurredAt }], next: cursor });
    expect(await s.api.ownStatement(first.next ?? '')).toEqual({ items: [], next: null });
    expect(s.calls.map((c) => c.path)).toEqual(['/accounts/me/statement', `/accounts/me/statement?cursor=${encodeURIComponent(cursor)}`]);
  });

  it.each([
    { accountId: 'a1', items: [ITEM], nextCursor: '' },
    { accountId: 'a1', items: [ITEM], nextCursor: 3 },
    { accountId: 'a1', items: {}, nextCursor: null },
    { accountId: 'a1', items: [{ ...ITEM, amount: 150.07 }], nextCursor: null },
    { accountId: 'a1', items: [{ ...ITEM, direction: 'IN' }], nextCursor: null },
    { accountId: 'a1', items: [{ ...ITEM, status: 'FAILED' }], nextCursor: null },
    { accountId: 'a1', items: [{ ...ITEM, modality: 'BOLETO' }], nextCursor: null },
    { accountId: 'a1', items: [{ ...ITEM, occurredAt: 'ontem' }], nextCursor: null },
  ])('extrato fora do contrato nunca vira dado parcial: %j', async (body) => {
    const s = setup({ 'GET /accounts/me/statement': { body } });
    expect((await failure(s.api.ownStatement(''))).code).toBe('UNEXPECTED_RESPONSE');
  });
});
