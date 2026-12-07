import { describe, expect, it } from 'vitest';
import { Api } from '../api/api';
import { ApiError, Http } from '../api/http';
import { type Answer, fakeApi, opened, OTHER_TOKEN, problem, sessionBody, TOKEN, workspaceBody } from './support';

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
    const s = setup({ 'GET /facilitator/workspaces/a%2F..%2Fb': { body: workspaceBody({ workspaceId: 'x', alias: null }) } });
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
    const s = setup({ 'GET /accounts/me': { body: { accountId: 'a1', status: 'BLOCKED', integrityHold: false, balance: '90071992547409.93', currency: 'BRL' } } });
    expect(await s.api.ownAccount()).toEqual({ accountId: 'a1', status: 'BLOCKED', integrityHold: false, balance: '90071992547409.93' });
  });

  it.each([
    { accountId: 'a1', status: 'ACTIVE', integrityHold: false, balance: 150.07, currency: 'BRL' },
    { accountId: 'a1', status: 'ACTIVE', integrityHold: false, balance: '150.1', currency: 'BRL' },
    { accountId: 'a1', status: 'ACTIVE', integrityHold: false, balance: '-1.00', currency: 'BRL' },
    { accountId: 'a1', status: 'ACTIVE', integrityHold: false, balance: '1.00', currency: 'USD' },
    { accountId: 'a1', status: 'CLOSED', integrityHold: false, balance: '1.00', currency: 'BRL' },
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

describe('histórico PIX', () => {
  const PIX = {
    paymentId: 'p1', status: 'COMPLETED', rejectionReason: null, modality: 'PIX_KEY', keyType: 'CPF', amount: '150.07', currency: 'BRL',
    recipient: { name: 'Ana Souza', document: '***.982.247-**' }, createdAt: '2026-11-30T15:00:00.000Z',
  };
  const ALL = { status: '', from: '', to: '' } as const;

  it('cada intenção traz a modalidade: chave, Copia e Cola ou QR estático', async () => {
    const items = (['PIX_KEY', 'PIX_COPY_PASTE', 'PIX_QR_STATIC'] as const).map((modality, i) => ({ ...PIX, paymentId: `p${String(i)}`, modality }));
    const s = setup({ 'GET /pix/payments': { body: { items, nextCursor: null } } });
    const page = await s.api.pixPayments('', ALL);
    expect(page.items.map((p) => p.modality)).toEqual(['PIX_KEY', 'PIX_COPY_PASTE', 'PIX_QR_STATIC']);
  });

  it.each([{ ...PIX, modality: 'BOLETO' }, { ...PIX, modality: null }, Object.fromEntries(Object.entries(PIX).filter(([k]) => k !== 'modality'))])(
    'modalidade fora do contrato nunca vira dado parcial: %j',
    async (item) => {
      const s = setup({ 'GET /pix/payments': { body: { items: [item], nextCursor: null } } });
      expect((await failure(s.api.pixPayments('', ALL))).code).toBe('UNEXPECTED_RESPONSE');
    },
  );
});

const WS = workspaceBody();

describe('turma e solicitações', () => {
  it('turma traz modalidade, estado e situação da inscrição', async () => {
    const s = setup({ 'GET /facilitator/workspaces/w1': { body: workspaceBody({ modality: 'SHARED', status: 'ARCHIVED', enrollment: { active: true, revision: 3, required: true } }) } });
    expect(await s.api.workspace('w1')).toEqual({ workspaceId: 'w1', alias: 'turma-a', archivedAlias: null, previousWorkspaceId: null, modality: 'SHARED', status: 'ARCHIVED', enrollment: { active: true, required: true } });
  });

  it.each([
    { ...WS, modality: 'OUTRA' }, { ...WS, status: undefined }, { ...WS, enrollment: { active: 'sim', revision: 0, required: false } },
    { ...WS, enrollment: { active: true, revision: -1, required: false } },
  ])('turma fora do contrato: %j', async (body) => {
    const s = setup({ 'GET /facilitator/workspaces/w1': { body } });
    expect((await failure(s.api.workspace('w1'))).code).toBe('UNEXPECTED_RESPONSE');
  });

  it('política: PATCH com a revisão como inteiro e o token', async () => {
    const s = setup({ 'PATCH /facilitator/workspaces/w1/onboarding-policy': { body: { workspaceId: 'w1', mode: 'MANUAL', revision: 4 } } });
    expect(await s.api.changeOnboardingPolicy('w1', 3, 'MANUAL')).toEqual({ mode: 'MANUAL', revision: 4 });
    expect(s.calls.at(-1)).toMatchObject({ method: 'PATCH', body: { baseRevision: 3, mode: 'MANUAL' }, token: TOKEN });
  });

  it('conflito não é reenviado e renova nada além do necessário', async () => {
    const s = setup({ 'PATCH /facilitator/workspaces/w1/clock': problem(409, 'CLOCK_CONFLICT') });
    expect((await failure(s.api.changeClock('w1', 0, '2030-06-15'))).code).toBe('CLOCK_CONFLICT');
    expect(s.calls.filter((c) => c.method === 'PATCH')).toHaveLength(1);
    expect(s.calls.at(-1)?.body).toEqual({ baseRevision: 0, date: '2030-06-15' });
  });

  it('código: POST gera e DELETE revoga, os dois com token e sem corpo', async () => {
    const s = setup({
      'POST /facilitator/workspaces/w1/enrollment-code': { body: { workspaceId: 'w1', active: true, revision: 1, required: false, code: 'ABCD-EFGH-JKMN' } },
      'DELETE /facilitator/workspaces/w1/enrollment-code': { body: { workspaceId: 'w1', active: false, revision: 2, required: false } },
    });
    expect(await s.api.issueEnrollmentCode('w1')).toEqual({ code: 'ABCD-EFGH-JKMN', enrollment: { active: true, required: false } });
    expect(await s.api.revokeEnrollmentCode('w1')).toEqual({ active: false, required: false });
    expect(s.calls.filter((c) => c.method !== 'GET').map((c) => [c.method, c.body, c.token])).toEqual([
      ['POST', undefined, TOKEN], ['DELETE', undefined, TOKEN],
    ]);
  });

  it.each([{ code: 'abcd-efgh-jkmn' }, { code: 'ABCD-EFGH' }, { code: 7 }])('código fora do contrato: %j', async (extra) => {
    const s = setup({ 'POST /facilitator/workspaces/w1/enrollment-code': { body: { workspaceId: 'w1', active: true, revision: 1, required: false, ...extra } } });
    expect((await failure(s.api.issueEnrollmentCode('w1'))).code).toBe('UNEXPECTED_RESPONSE');
  });

  it.each([{ date: '2030-6-1', revision: 0 }, { date: '2030-02-30', revision: 0 }, { date: '2030-06-15', revision: '1' }])('relógio fora do contrato: %j', async (body) => {
    const s = setup({ 'GET /facilitator/workspaces/w1/clock': { body: { workspaceId: 'w1', timeZone: 'America/Sao_Paulo', ...body } } });
    expect((await failure(s.api.clock('w1'))).code).toBe('UNEXPECTED_RESPONSE');
  });

  it('solicitações: filtro só quando há estado; sem CPF nem telefone no resultado', async () => {
    const item = { requestId: 'r1', status: 'PENDING', name: 'Ana', email: 'a@b.test', businessDate: '2030-06-15', createdAt: '2026-11-29T12:00:00.000Z', decidedAt: null };
    const s = setup({
      'GET /facilitator/workspaces/w1/onboarding-requests?status=PENDING&offset=0': { body: { items: [item], nextOffset: null } },
      'GET /facilitator/workspaces/w1/onboarding-requests?offset=20': { body: { items: [], nextOffset: null } },
    });
    expect((await s.api.onboardingRequests('w1', 'PENDING', 0)).items).toEqual([item]);
    expect((await s.api.onboardingRequests('w1', null, 20)).items).toEqual([]);
  });

  it('decisão confere o estado devolvido', async () => {
    const s = setup({
      'POST /facilitator/workspaces/w1/onboarding-requests/r1/approve': [{ body: { workspaceId: 'w1', requestId: 'r1', status: 'APPROVED' } }, { body: { workspaceId: 'w1', requestId: 'r1', status: 'REJECTED' } }],
    });
    expect(await s.api.decideOnboarding('w1', 'r1', 'approve')).toBe('APPROVED');
    expect((await failure(s.api.decideOnboarding('w1', 'r1', 'approve'))).code).toBe('UNEXPECTED_RESPONSE');
  });
});

describe('conta do cliente pelo facilitador', () => {
  const ACCOUNT_BODY = {
    workspaceId: 'w1', customerId: 'c1', accountId: 'a1', status: 'BLOCKED', integrityHold: false, balance: '90071992547409.93',
    history: [{ fromStatus: 'ACTIVE', toStatus: 'BLOCKED', justification: 'Motivo do bloqueio', changedBy: 'f1', changedAt: '2026-11-29T12:00:00.000Z' }],
  };

  it('conta com saldo em texto e histórico', async () => {
    const s = setup({ 'GET /facilitator/workspaces/w1/customers/c1/account': { body: ACCOUNT_BODY } });
    expect(await s.api.customerAccount('w1', 'c1')).toEqual({
      accountId: 'a1', status: 'BLOCKED', integrityHold: false, balance: '90071992547409.93',
      history: [{ fromStatus: 'ACTIVE', toStatus: 'BLOCKED', justification: 'Motivo do bloqueio', changedAt: '2026-11-29T12:00:00.000Z' }],
    });
  });

  it.each([{ ...ACCOUNT_BODY, balance: 1 }, { ...ACCOUNT_BODY, history: {} }, { ...ACCOUNT_BODY, history: [{ ...ACCOUNT_BODY.history[0], toStatus: 'CLOSED' }] }])(
    'conta fora do contrato: %j',
    async (body) => {
      const s = setup({ 'GET /facilitator/workspaces/w1/customers/c1/account': { body } });
      expect((await failure(s.api.customerAccount('w1', 'c1'))).code).toBe('UNEXPECTED_RESPONSE');
    },
  );

  it('bloqueio envia a justificativa com token', async () => {
    const s = setup({ 'POST /facilitator/workspaces/w1/customers/c1/account/block': { body: { workspaceId: 'w1', customerId: 'c1', accountId: 'a1', status: 'BLOCKED' } } });
    expect(await s.api.setAccountStatus('w1', 'c1', 'BLOCKED', 'Motivo do bloqueio')).toBe('BLOCKED');
    expect(s.calls.at(-1)).toMatchObject({ body: { justification: 'Motivo do bloqueio' }, token: TOKEN });
  });

  it('crédito envia valor em texto, justificativa e a chave no cabeçalho', async () => {
    const s = setup({ 'POST /facilitator/workspaces/w1/customers/c1/account/educational-credits': { status: 201, body: { creditId: 'k', operationId: 'o', workspaceId: 'w1', customerId: 'c1', accountId: 'a1', amount: '150.07', replayed: false } } });
    expect(await s.api.creditCustomer('w1', 'c1', '150.07', 'Saldo inicial do exercício', 'chave_intencao-1')).toEqual({ amount: '150.07', replayed: false });
    const [, init] = (s.send as unknown as { mock: { calls: [string, RequestInit][] } }).mock.calls.at(-1) ?? [];
    expect(new Headers(init?.headers).get('Idempotency-Key')).toBe('chave_intencao-1');
    expect(s.calls.at(-1)?.body).toEqual({ amount: '150.07', justification: 'Saldo inicial do exercício' });
  });

  it.each(['curta', 'com espaço aqui', 'x'.repeat(129), 'acentuação'])('chave fora do formato não é enviada: %j', async (key) => {
    const s = setup({});
    await expect(s.api.creditCustomer('w1', 'c1', '1.00', 'Justificativa ok', key)).rejects.toThrow(TypeError);
    expect(s.calls.filter((c) => c.method === 'POST')).toEqual([]);
  });

  it.each([{ amount: 150.07, replayed: false }, { amount: '150.07', replayed: 'não' }])('crédito fora do contrato: %j', async (extra) => {
    const s = setup({ 'POST /facilitator/workspaces/w1/customers/c1/account/educational-credits': { status: 201, body: { creditId: 'k', ...extra } } });
    expect((await failure(s.api.creditCustomer('w1', 'c1', '1.00', 'Justificativa ok', 'chave_intencao-1'))).code).toBe('UNEXPECTED_RESPONSE');
  });
});

describe('preparação de turma', () => {
  const SEED = { seedId: 'turma-basica', version: 1, description: 'Turma básica', parameters: { customers: { min: 1, max: 10, default: 3 }, initialCredit: { min: '0.00', max: '1000.00', default: '100.00' } }, creates: ['x'] };
  const CUSTOMER = { reference: 'customer:ana', customerId: 'c1', email: 'ana@example.test', accountId: 'a1', initialBalance: '100.00' };
  const PREPARED = {
    preparationId: 'p1', workspaceId: 'w9', alias: 'turma-nova', modality: 'ISOLATED', seed: { seedId: 'turma-basica', version: 1 },
    parameters: { customers: 1, initialCredit: '100.00' }, createdAt: '2026-11-29T12:00:00.000Z',
    customers: [{ ...CUSTOMER, temporaryCredential: 'ABCD-EFGH-JKMN-PQRS-TVWX', credentialExpiresAt: '2026-11-30T12:00:00.000Z' }],
  };
  const FORM = { seedId: 'turma-basica', seedVersion: 1, alias: 'turma-nova', modality: 'ISOLATED' as const, customers: 1, initialCredit: '100.00' };

  it('catálogo com limites em texto', async () => {
    const s = setup({ 'GET /facilitator/seed-catalog': { body: { items: [SEED] } } });
    expect(await s.api.seedCatalog()).toEqual([{ seedId: 'turma-basica', version: 1, description: 'Turma básica', customers: { min: 1, max: 10, default: 3 }, initialCredit: { min: '0.00', max: '1000.00', default: '100.00' } }]);
  });

  it('preparação envia o corpo plano com inteiros e devolve as credenciais', async () => {
    const s = setup({ 'POST /facilitator/workspace-preparations': { status: 201, body: PREPARED } });
    const report = await s.api.prepareWorkspace(FORM);
    expect(s.calls.at(-1)).toMatchObject({ body: FORM, token: TOKEN });
    expect(report.customers[0]).toMatchObject({ temporaryCredential: 'ABCD-EFGH-JKMN-PQRS-TVWX', credentialExpiresAt: '2026-11-30T12:00:00.000Z' });
  });

  it('relatório consultado depois não pode trazer credenciais', async () => {
    const s = setup({ 'GET /facilitator/workspace-preparations/p1': [{ body: { ...PREPARED, customers: [CUSTOMER] } }, { body: PREPARED }] });
    expect((await s.api.workspacePreparation('p1')).customers[0]?.temporaryCredential).toBeNull();
    expect((await failure(s.api.workspacePreparation('p1'))).code).toBe('UNEXPECTED_RESPONSE');
  });

  it.each([
    { ...PREPARED, customers: [{ ...CUSTOMER, temporaryCredential: 'abc', credentialExpiresAt: '2026-11-30T12:00:00.000Z' }] },
    { ...PREPARED, customers: [{ ...CUSTOMER, initialBalance: 100, temporaryCredential: 'ABCD-EFGH-JKMN-PQRS-TVWX', credentialExpiresAt: '2026-11-30T12:00:00.000Z' }] },
    { ...PREPARED, customers: {} },
  ])('preparação fora do contrato: %j', async (body) => {
    const s = setup({ 'POST /facilitator/workspace-preparations': { status: 201, body } });
    expect((await failure(s.api.prepareWorkspace(FORM))).code).toBe('UNEXPECTED_RESPONSE');
  });
});
