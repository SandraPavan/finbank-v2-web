// Contrato do consumidor: as requisições que a interface faz e o que ela lê das respostas.
import { resolve } from 'node:path';
import { MatchersV3, PactV3 } from '@pact-foundation/pact';
import { describe, expect, it } from 'vitest';
import { Api } from '../src/api/api';
import { ApiError, Http } from '../src/api/http';

const { regex, string, integer, eachLike, like, boolean, fromProviderState } = MatchersV3;

const SECRET = 'S'.repeat(43);
const TOKEN = 'T'.repeat(43);
const WORKSPACE = '11111111-1111-4111-8111-111111111111';
const CUSTOMER = '22222222-2222-4222-8222-222222222222';
const FACILITATOR = '33333333-3333-4333-8333-333333333333';
const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const PASSWORD = 'senha de contrato longa';
const NEW_PASSWORD = 'outra senha de contrato';
/** Reconhecido pelo provedor como token propositalmente errado. */
const WRONG_TOKEN = 'X'.repeat(43);

const pact = new PactV3({ consumer: 'finbank-v2-web', provider: 'finbank-v2-api', dir: resolve('pacts'), logLevel: 'error' });

const token = regex('^[A-Za-z0-9_-]{43}$', TOKEN);
const json = { 'Content-Type': 'application/json; charset=utf-8' };
const sessionCookie = { Cookie: regex('^finbank_session=[A-Za-z0-9_-]{43}$', `finbank_session=${SECRET}`) };
const preauthCookie = { Cookie: regex('^finbank_preauth=[A-Za-z0-9_-]{43}$', `finbank_preauth=${SECRET}`) };
const csrf = { 'X-CSRF-Token': token };
const jsonRequest = { 'Content-Type': 'application/json' };

const info = (profile: 'CUSTOMER' | 'FACILITATOR', restricted = false) => ({
  identityId: regex(`^${UUID}$`, profile === 'CUSTOMER' ? CUSTOMER : FACILITATOR),
  profile,
  workspaceId: profile === 'CUSTOMER' ? regex(`^${UUID}$`, WORKSPACE) : null,
  passwordChangeRequired: restricted,
});
const opened = (profile: 'CUSTOMER' | 'FACILITATOR', restricted = false) => ({ ...info(profile, restricted), csrfToken: token });

const problem = (status: number, code: string, headers: Record<string, ReturnType<typeof regex>> = {}) => ({
  status,
  headers: { 'Content-Type': 'application/problem+json; charset=utf-8', ...headers },
  body: { code, correlationId: regex('^[A-Za-z0-9._-]{8,64}$', 'corr-12345678') },
});
/** Recusa com os campos indicados em `errors[].field`. */
const fieldProblem = (status: number, code: string, fields: string[]) => {
  const base = problem(status, code);
  return { ...base, body: { ...base.body, errors: fields.map((field) => ({ field })) } };
};

type Headers = Record<string, string | ReturnType<typeof regex>>;
interface Case {
  readonly name: string;
  readonly state: string;
  readonly method: 'GET' | 'POST' | 'PATCH' | 'DELETE';
  readonly path: string;
  /** Caminho com valor injetado pelo estado do provedor (identificador criado lá). */
  readonly pathMatcher?: ReturnType<typeof fromProviderState<string>>;
  readonly query?: Record<string, string>;
  readonly headers?: Headers;
  readonly body?: Record<string, unknown>;
  readonly response: { status: number; headers?: Headers; body?: unknown };
  /** Cookie que o navegador enviaria. */
  readonly cookie?: string;
  readonly run: (api: Api) => Promise<unknown>;
  readonly expected?: unknown;
  readonly error?: Partial<ApiError>;
  readonly token?: string;
}

const A = '/api/v1';
const SESSION = `finbank_session=${SECRET}`;
const PREAUTH = `finbank_preauth=${SECRET}`;
const customerPath = `${A}/facilitator/workspaces/${WORKSPACE}/customers`;

const login = (kind: 'customer' | 'facilitator', name: string, state: string, body: Record<string, string>, response: Case['response'], run: Case['run'], rest: Partial<Case>): Case => ({
  name, state, method: 'POST', path: `${A}/auth/${kind}/login`, headers: { ...jsonRequest, ...preauthCookie, ...csrf }, body, response, cookie: PREAUTH, run, ...rest,
});
const customerLogin = { alias: 'turma-contrato', email: 'cliente@contrato.test', password: PASSWORD };
const facilitatorLogin = { email: 'facilitador@contrato.test', password: PASSWORD };
const asCustomer: Case['run'] = (api) => api.loginCustomer(customerLogin.alias, customerLogin.email, PASSWORD);
const asFacilitator: Case['run'] = (api) => api.loginFacilitator(facilitatorLogin.email, PASSWORD);

const read = (name: string, state: string, path: string, response: Case['response'], run: Case['run'], rest: Partial<Case>): Case => ({
  name, state, method: 'GET', path, headers: sessionCookie, response, cookie: SESSION, run, ...rest,
});
const write = (name: string, state: string, path: string, response: Case['response'], run: Case['run'], rest: Partial<Case>): Case => ({
  name, state, method: 'POST', path, headers: { ...(rest.body === undefined ? {} : jsonRequest), ...sessionCookie, ...csrf }, response, cookie: SESSION, run, ...rest,
});

const ok = (body: unknown) => ({ status: 200, headers: json, body });
const ME = `${A}/auth/me`;
const LIST = `${A}/facilitator/workspaces`;

// Abertura de conta: rota pré-autenticada, como o login.
const ONBOARDING = `${A}/onboarding/requests`;
const ONBOARDING_ALIAS = 'turma-abertura';
const REQUEST = '44444444-4444-4444-8444-444444444444';
const STATUS_CREDENTIAL = 'ABCD-EFGH-JKMN-PQRS-TVWX';
const ISO = '^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$';
const applicant = {
  alias: ONBOARDING_ALIAS, name: 'Pessoa de Contrato', cpf: '529.982.247-25', birthDate: '2000-01-31',
  email: 'nova@contrato.test', phone: '11987654321', password: PASSWORD,
};
const preauthWrite = (name: string, state: string, path: string, body: Record<string, string>, response: Case['response'], run: Case['run'], rest: Partial<Case>): Case => ({
  name, state, method: 'POST', path, headers: { ...jsonRequest, ...preauthCookie, ...csrf }, body, response, cookie: PREAUTH, run, ...rest,
});
const apply = (body: Record<string, string>): Case['run'] => (api) =>
  api.submitOnboarding({ enrollmentCode: '', alias: '', name: '', cpf: '', birthDate: '', email: '', phone: '', password: '', ...body });
const submit = (name: string, state: string, body: Record<string, string>, response: Case['response'], rest: Partial<Case>): Case =>
  preauthWrite(name, state, ONBOARDING, body, response, apply(body), rest);
const askStatus = (credential: string): Case['run'] => (api) => api.onboardingStatus(REQUEST, credential);

// Turma e solicitações (facilitador). Cada escrita com revisão usa uma turma própria, criada pelo estado na revisão 0.
const WS_POLICY = '9a000000-0000-4000-8000-000000000001';
const WS_POLICY_CONFLICT = '9a000000-0000-4000-8000-000000000002';
const WS_ARCHIVED = '9a000000-0000-4000-8000-000000000003';
const WS_CLOCK = '9a000000-0000-4000-8000-000000000004';
const WS_CLOCK_CONFLICT = '9a000000-0000-4000-8000-000000000005';
const WS_ALL = '9a000000-0000-4000-8000-000000000006';
const R_LISTED = '9b000000-0000-4000-8000-000000000001';
const R_APPROVE = '9b000000-0000-4000-8000-000000000002';
const R_REJECT = '9b000000-0000-4000-8000-000000000003';
const R_DECIDED = '9b000000-0000-4000-8000-000000000004';
const R_TAKEN = '9b000000-0000-4000-8000-000000000005';
const ws = (id: string) => `${LIST}/${id}`;
const versioned = (name: string, state: string, path: string, body: Record<string, unknown>, response: Case['response'], run: Case['run'], rest: Partial<Case>): Case => ({
  name, state, method: 'PATCH', path, headers: { ...jsonRequest, ...sessionCookie, ...csrf }, body, response, cookie: SESSION, run, ...rest,
});
// Configuração educacional: o catálogo de produção tem ao menos um defeito disponível; os identificadores são conferidos pelo formato.
const WS_EDU = '9a000000-0000-4000-8000-000000000009';
const WS_EDU_ALL = '9a000000-0000-4000-8000-00000000000a';
const WS_EDU_CONTROLLED = '9a000000-0000-4000-8000-00000000000b';
const WS_EDU_CODE = '9a000000-0000-4000-8000-00000000000c';
const WS_EDU_CONFLICT = '9a000000-0000-4000-8000-00000000000d';
const EDU_STATE = 'sessão de facilitador com turmas na configuração educacional inicial';
const defectId = regex('^d-[0-9a-f]{16}$', 'd-0123456789abcdef');
const educationBody = (id: string, revision: number, mode: string, preset: unknown, enabled: unknown = []) => ({
  workspaceId: id, revision: integer(revision), catalogVersion: regex('^[0-9]{4}\\.(0[1-9]|1[0-2])\\.[1-9][0-9]{0,3}$', '2026.12.1'), stale: boolean(false),
  mode, preset, enabledDefectIds: enabled, environment: regex('^(ISOLATED|SHARED)$', 'ISOLATED'), availableDefectIds: eachLike(defectId),
});
const policyBody = (id: string) => ({ workspaceId: id, mode: regex('^(AUTOMATIC|MANUAL)$', 'MANUAL'), revision: integer(1) });
const clockBody = (id: string, date: string) => ({ workspaceId: id, date: regex('^[0-9]{4}-[0-9]{2}-[0-9]{2}$', date), revision: integer(1), timeZone: 'America/Sao_Paulo' });
const enrollmentBody = { workspaceId: WORKSPACE, active: boolean(true), revision: integer(1), required: boolean(false) };
const requestItem = {
  requestId: regex(`^${UUID}$`, R_LISTED), status: regex('^(PENDING|APPROVED|REJECTED)$', 'PENDING'), name: string('Pessoa Listada'), email: string('listada@contrato.test'),
  businessDate: regex('^[0-9]{4}-[0-9]{2}-[0-9]{2}$', '2026-11-29'), createdAt: regex(ISO, '2026-11-29T12:00:00.000Z'), decidedAt: like(null),
};
const decide = (name: string, state: string, requestId: string, decision: 'approve' | 'reject', response: Case['response'], rest: Partial<Case>): Case =>
  write(name, state, `${ws(WORKSPACE)}/onboarding-requests/${requestId}/${decision}`, response, (api) => api.decideOnboarding(WORKSPACE, requestId, decision), rest);

// Conta do cliente pelo facilitador.
const CUSTOMER_WITHOUT_ACCOUNT = '55555555-5555-4555-8555-555555555555';
const WS_ACCOUNT_ARCHIVED = '9a000000-0000-4000-8000-000000000007';
const CUSTOMER_ARCHIVED = '9c000000-0000-4000-8000-000000000001';
const CREDIT_JUSTIFICATION = 'Saldo inicial do contrato';
const BLOCK_JUSTIFICATION = 'Uso fora do combinado';
const accountOf = (workspaceId: string, customerId: string) => `${ws(workspaceId)}/customers/${customerId}/account`;
const accountState = (status: 'ACTIVE' | 'BLOCKED') => ok({
  workspaceId: regex(`^${UUID}$`, WORKSPACE), customerId: regex(`^${UUID}$`, CUSTOMER), accountId: regex(`^${UUID}$`, '66666666-6666-4666-8666-666666666666'), status,
});
const keyed = (key: string) => ({ ...jsonRequest, ...sessionCookie, ...csrf, 'Idempotency-Key': regex('^[A-Za-z0-9_-]{8,128}$', key) });
const creditCase = (name: string, state: string, customerId: string, amount: string, key: string, response: Case['response'], rest: Partial<Case>): Case =>
  write(name, state, `${accountOf(WORKSPACE, customerId)}/educational-credits`, response, (api) => api.creditCustomer(WORKSPACE, customerId, amount, CREDIT_JUSTIFICATION, key), {
    body: { amount, justification: CREDIT_JUSTIFICATION }, headers: keyed(key), ...rest,
  });

// Preparação de turma nova a partir de seed.
const PREPARATIONS = `${A}/facilitator/workspace-preparations`;
const PREPARATION_EXAMPLE = '9d000000-0000-4000-8000-000000000001';
const preparationRequest = (alias: string, extra: Record<string, string | number> = {}) => ({
  seedId: 'turma-basica', seedVersion: 1, alias, modality: 'ISOLATED', customers: 2, initialCredit: '100.00', ...extra,
});
const prepareCase = (name: string, state: string, body: Record<string, string | number>, response: Case['response'], rest: Partial<Case>): Case =>
  write(name, state, PREPARATIONS, response, (api) => api.prepareWorkspace(body as never), { body, ...rest });
const preparedCustomer = (withCredential: boolean) => ({
  reference: regex('^customer:[a-z]{2,30}$', 'customer:ana'),
  customerId: regex(`^${UUID}$`, CUSTOMER),
  email: string('ana@example.test'),
  accountId: regex(`^${UUID}$`, '66666666-6666-4666-8666-666666666666'),
  initialBalance: money('100.00'),
  ...(withCredential
    ? { temporaryCredential: regex('^[0-9A-HJKMNP-TV-Z]{4}(-[0-9A-HJKMNP-TV-Z]{4}){4}$', 'AAAA-BBBB-CCCC-DDDD-EEEE'), credentialExpiresAt: regex(ISO, '2026-11-30T12:00:00.000Z') }
    : {}),
});
const preparationBody = (alias: string, withCredential: boolean) => ({
  preparationId: regex(`^${UUID}$`, PREPARATION_EXAMPLE),
  workspaceId: regex(`^${UUID}$`, '9e000000-0000-4000-8000-000000000001'),
  alias,
  modality: 'ISOLATED',
  seed: { seedId: 'turma-basica', version: 1 },
  parameters: { customers: 2, initialCredit: '100.00' },
  createdAt: regex(ISO, '2026-11-29T12:00:00.000Z'),
  customers: eachLike(preparedCustomer(withCredential)),
});

// Reiniciar turma: a turma reiniciável é preparada pelo estado do provedor, que devolve o identificador.
const RESET_ALIAS = 'turma-reinicio-contrato';
const WS_RESET_EXAMPLE = '9e000000-0000-4000-8000-000000000002';
const RESET_KEY = 'chave-contrato-reinicio-1';
const RESET_REQUEST = { confirmAlias: RESET_ALIAS, customers: 2, initialCredit: '100.00' };
const resetPath = fromProviderState(`${A}/facilitator/workspaces/\${workspaceId}/reset`, `${LIST}/${WS_RESET_EXAMPLE}/reset`);
const resetCase = (name: string, state: string, body: typeof RESET_REQUEST, response: Case['response'], rest: Partial<Case>, workspaceId = WS_RESET_EXAMPLE): Case =>
  write(name, state, `${LIST}/${workspaceId}/reset`, response, (api) => api.resetWorkspace(workspaceId, body, RESET_KEY), { body, headers: keyed(RESET_KEY), ...rest });
const resetBody = (withCredential: boolean) => ({
  resetId: regex(`^${UUID}$`, '9f000000-0000-4000-8000-000000000001'),
  previousWorkspace: { workspaceId: regex(`^${UUID}$`, WS_RESET_EXAMPLE), archivedAlias: RESET_ALIAS },
  workspace: { ...preparationBody(RESET_ALIAS, withCredential), workspaceId: regex(`^${UUID}$`, '9e000000-0000-4000-8000-000000000003') },
  createdAt: regex(ISO, '2026-12-07T12:00:00.000Z'),
});
const RESET_STATE = 'sessão de facilitador com turma reiniciável';
const RESET_DONE_STATE = 'sessão de facilitador com turma já reiniciada';

// Conta e extrato do cliente.
const ACCOUNT = `${A}/accounts/me`;
const STATEMENT = `${A}/accounts/me/statement`;
/** Exemplo no formato aceito hoje pela API; a interface só repassa o cursor que recebeu. */
const STATEMENT_CURSOR = 's1.4102444800000.ffffffff-ffff-4fff-bfff-ffffffffffff';
const NEXT_CURSOR = 's1.4102444800000.eeeeeeee-eeee-4eee-beee-eeeeeeeeeeee';
const money = (example: string) => regex('^[0-9]+\\.[0-9]{2}$', example);
const statementPage = (nextCursor: unknown) => ok({
  accountId: regex(`^${UUID}$`, '66666666-6666-4666-8666-666666666666'),
  items: eachLike({
    entryId: regex(`^${UUID}$`, '77777777-7777-4777-8777-777777777777'),
    operationId: regex(`^${UUID}$`, '88888888-8888-4888-8888-888888888888'),
    type: regex('^(EDUCATIONAL_CREDIT|TRANSFER|REVERSAL)$', 'EDUCATIONAL_CREDIT'),
    modality: like(null),
    direction: regex('^(CREDIT|DEBIT)$', 'CREDIT'),
    amount: money('1.00'),
    status: 'COMPLETED',
    reversesOperationId: like(null),
    occurredAt: regex(ISO, '2026-11-29T12:00:00.000Z'),
  }),
  nextCursor,
});

// Chaves PIX: ids fixos inseridos pelos estados do provedor.
const PIX_KEYS = `${A}/pix/keys`;
const KEY_CPF = '9b000000-0000-4000-8000-000000000001';
const KEY_ABSENT = '9b000000-0000-4000-8000-0000000000ff';
const CUSTOMER_ELSEWHERE = '9c000000-0000-4000-8000-0000000000ff';
const CONTRACT_CPF = '39053344705';
const RANDOM_V4 = '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$';
const pixKeyBody = (type: string, value: unknown, status: 'ACTIVE' | 'DELETED' = 'ACTIVE') => ({
  id: regex(`^${UUID}$`, KEY_CPF), type, value, status, createdAt: regex(ISO, '2026-11-30T12:00:00.000Z'),
  deletedAt: status === 'ACTIVE' ? null : regex(ISO, '2026-11-30T13:00:00.000Z'),
});
const createKeyCase = (name: string, state: string, type: 'CPF' | 'PHONE' | 'EMAIL' | 'RANDOM', key: string, response: Case['response'], rest: Partial<Case>): Case =>
  write(name, state, PIX_KEYS, response, (api) => api.createPixKey(type, key), { body: { type }, headers: keyed(key), ...rest });

// PIX por chave: pagador e recebedor próprios dos estados; identificadores injetados pelo provedor.
const PIX_PAYMENTS = `${A}/pix/payments`;
const PAYEE_CPF = '71460238001';
const KEY_REF_EXAMPLE = '9b000000-0000-4000-8000-000000000201';
const PAYMENT_EXAMPLE = '9d000000-0000-4000-8000-000000000201';
const PAYMENT_ABSENT = '9d000000-0000-4000-8000-0000000002ff';
const REUSED_PAYMENT_KEY = 'chave-contrato-pix-pagamento-repetida';
const pixRecipient = { name: string('Pessoa Recebedora'), document: regex('^\\*\\*\\*\\.[0-9]{3}\\.[0-9]{3}-\\*\\*$', '***.602.380-**') };
const pixPaymentBody = (status: 'COMPLETED' | 'REJECTED', reason: string | null, amount: string, modality = 'PIX_KEY') => ({
  paymentId: regex(`^${UUID}$`, PAYMENT_EXAMPLE), status, rejectionReason: reason, modality, keyType: 'CPF', amount: money(amount), currency: 'BRL',
  recipient: pixRecipient, createdAt: regex(ISO, '2026-11-30T15:00:00.000Z'),
});
const previewCase = (name: string, state: string, key: string, response: Case['response'], rest: Partial<Case>): Case =>
  write(name, state, `${PIX_PAYMENTS}/preview`, response, (api) => api.previewPixPayment('CPF', key, '10.00'), { body: { keyType: 'CPF', key, amount: '10.00' }, ...rest });
const confirmCase = (name: string, state: string, amount: string, idem: string, response: Case['response'], rest: Partial<Case>): Case => ({
  ...write(name, state, PIX_PAYMENTS, response, (api) => api.confirmPixPayment('CPF', PAYEE_CPF, amount, KEY_REF_EXAMPLE, idem), { headers: keyed(idem), ...rest }),
  body: { keyType: 'CPF', key: PAYEE_CPF, amount, keyRef: fromProviderState('${keyRef}', KEY_REF_EXAMPLE) } as unknown as Case['body'],
});

// BR Code (DEV-050): códigos estáticos fixos com CRC válido; o do recebedor aponta a chave CPF do estado do provedor.
const BR_CODES = `${A}/pix/br-codes`;
const CODE_PAYEE = '00020126330014br.gov.bcb.pix01117146023800152040000530398654041.005802BR5917PESSOA RECEBEDORA6009SAO PAULO62070503***6304BC36';
const CODE_ABSENT = '00020126330014br.gov.bcb.pix01115299822472552040000530398654041.005802BR5917PESSOA RECEBEDORA6009SAO PAULO62070503***63041C01';
const CODE_DYNAMIC = '00020126530014br.gov.bcb.pix2531pix.example.test/qr/v2/contrato52040000530398654041.005802BR5917PESSOA RECEBEDORA6009SAO PAULO62070503***63041E93';
const interpretCase = (name: string, payload: string, response: Case['response'], rest: Partial<Case>): Case =>
  write(name, 'sessão de cliente com saldo e chave de destinatário', `${BR_CODES}/interpret`, response, (api) => api.interpretBrCode(payload), { body: { payload }, ...rest });
const codePaymentCase = (name: string, modality: 'PIX_COPY_PASTE' | 'PIX_QR_STATIC', idem: string): Case => ({
  ...write(name, 'sessão de cliente com saldo e chave de destinatário', PIX_PAYMENTS, { status: 201, headers: json, body: pixPaymentBody('COMPLETED', null, '1.00', modality) },
    (api) => api.confirmCodePayment(modality, CODE_PAYEE, '1.00', KEY_REF_EXAMPLE, idem), { headers: keyed(idem), expected: { replayed: false, payment: { status: 'COMPLETED', modality } } }),
  body: { modality, payload: CODE_PAYEE, amount: '1.00', keyRef: fromProviderState('${keyRef}', KEY_REF_EXAMPLE) } as unknown as Case['body'],
});

// Integridade (DEV-045): turma própria com dois saldos alterados que se compensam (duas contas bloqueadas, sem congelar a turma).
const WS_HELD = '9a000000-0000-4000-8000-000000000008';
const CUSTOMER_HELD = '9c000000-0000-4000-8000-000000000006';
const HELD_PAYMENT_KEY = 'chave-contrato-pix-integridade';
const signed = (example: string) => regex('^-?[0-9]+\\.[0-9]{2}$', example);
const heldDivergence = {
  type: 'BALANCE_MISMATCH', accountId: regex(`^${UUID}$`, '66666666-6666-4666-8666-666666666667'), customerId: regex(`^${UUID}$`, CUSTOMER_HELD),
  recorded: signed('50.07'), ledger: signed('50.00'), difference: signed('0.07'),
};
const runBody = (workspaceId: string, divergences: unknown) => ({
  runId: regex(`^${UUID}$`, '9f000000-0000-4000-8000-000000000001'), workspaceId, purpose: 'CHECK', triggeredBy: regex('^(FACILITATOR|OPERATOR)$', 'FACILITATOR'),
  consistent: divergences instanceof Array && divergences.length === 0, accountCount: integer(2), operationCount: integer(1), divergences, createdAt: regex(ISO, '2026-11-30T15:00:00.000Z'),
});
const holdBody = {
  holdId: regex(`^${UUID}$`, '9f000000-0000-4000-8000-000000000101'), scope: 'ACCOUNT', accountId: regex(`^${UUID}$`, '66666666-6666-4666-8666-666666666667'),
  customerId: regex(`^${UUID}$`, CUSTOMER_HELD), reason: 'BALANCE_MISMATCH', originRunId: regex(`^${UUID}$`, '9f000000-0000-4000-8000-000000000001'),
  createdAt: regex(ISO, '2026-11-30T15:00:00.000Z'), status: 'ACTIVE', releasedAt: null, releaseRunId: null, releaseJustification: null,
};

// PIX Automático e notificações (DEV-060): recebedor e pagador próprios dos estados; cada estado cria por HTTP real a
// autorização que a interação usa e devolve os identificadores (registros não são apagáveis).
const AUTO = `${A}/pix/automatic`;
const NOTIFICATIONS = `${A}/notifications`;
const AUTH_EXAMPLE = '9e000000-0000-4000-8000-000000000301';
const OCC_EXAMPLE = '9e000000-0000-4000-8000-000000000302';
const NOTIFICATION_EXAMPLE = '9e000000-0000-4000-8000-000000000303';
const AUTH_ABSENT = '9e000000-0000-4000-8000-0000000003ff';
const NOTIFICATION_ABSENT = '9e000000-0000-4000-8000-0000000003fe';
const PAYER_EMAIL = 'pagador@contrato.test';
const AUTO_STATE_RECEIVER = 'sessão de cliente recebedor com chave do pagador';
const AUTO_STATE_PENDING_PAYER = 'sessão de cliente pagador com solicitação pendente';
const AUTO_STATE_ACTIVE_RECEIVER = 'sessão de cliente recebedor com autorização ativa e competência agendada';
const AUTO_STATE_NOTIFIED = 'sessão de cliente pagador com notificações entregues';
const DATE = '^[0-9]{4}-[0-9]{2}-[0-9]{2}$';
const autoTerms = { payerKeyType: 'EMAIL', payerKey: PAYER_EMAIL, description: 'Assinatura de contrato', defaultAmount: '10.00', suggestedLimit: '20.00', dueDay: 5, startDate: '2090-01-10' } as const;
const autoForm = { ...autoTerms, endDate: null };
/** O pagador vê o recebedor com o CPF mascarado; o recebedor vê o pagador sem cadastro (e-mail mascarado, sem documento). */
const autoBody = (role: 'RECEIVER' | 'PAYER', status: string, changedBy: string | null, approvedLimit: string | null) => ({
  authorizationId: regex(`^${UUID}$`, AUTH_EXAMPLE), role, status, statusChangedBy: changedBy, frequency: 'MONTHLY', description: 'Assinatura de contrato',
  defaultAmount: money('10.00'), suggestedLimit: money('20.00'), approvedLimit: approvedLimit === null ? null : money(approvedLimit), currency: 'BRL', dueDay: integer(5),
  startDate: '2090-01-10', endDate: null,
  counterpart: role === 'PAYER' ? pixRecipient : { name: string('p***@contrato.test'), document: null },
  createdAt: regex(ISO, '2026-12-04T12:00:00.000Z'), statusChangedAt: changedBy === null ? null : regex(ISO, '2026-12-04T12:00:00.000Z'),
});
const occurrenceBody = (amount: string) => ({
  occurrenceId: regex(`^${UUID}$`, OCC_EXAMPLE), authorizationId: regex(`^${UUID}$`, AUTH_EXAMPLE), competence: regex('^[0-9]{4}-(0[1-9]|1[0-2])$', '2090-02'),
  dueDate: regex(DATE, '2090-02-05'), amount: money(amount), currency: 'BRL', status: 'SCHEDULED', operationId: null, rejectionReason: null,
});
const notificationBody = (readAt: boolean) => ({
  notificationId: regex(`^${UUID}$`, NOTIFICATION_EXAMPLE), type: 'AUTHORIZATION_REQUESTED', authorizationId: regex(`^${UUID}$`, AUTH_EXAMPLE),
  competence: null, dueDate: null, amount: null, currency: null, rejectionReason: null, createdAt: regex(ISO, '2026-12-04T12:00:00.000Z'),
  readAt: readAt ? regex(ISO, '2026-12-04T12:00:00.000Z') : null,
});
const autoPath = (suffix = '') => fromProviderState(`${AUTO}/authorizations/\${authorizationId}${suffix}`, `${AUTO}/authorizations/${AUTH_EXAMPLE}${suffix}`);
const requestCase = (name: string, body: Record<string, unknown>, idem: string, response: Case['response'], rest: Partial<Case>): Case =>
  write(name, AUTO_STATE_RECEIVER, `${AUTO}/authorizations`, response, (api) => api.requestPixAutomaticAuthorization({ ...autoForm, ...body } as never, idem), { body: { ...autoTerms, ...body }, headers: keyed(idem), ...rest });

// PIX Automático da turma (DEV-061): cada escrita no processamento usa uma turma própria; a competência suspensa e a
// agendada ficam na turma do contrato e vêm do estado do provedor.
const WS_SCHED_READ = '9a000000-0000-4000-8000-00000000000e';
const WS_SCHED_PAUSE = '9a000000-0000-4000-8000-00000000000f';
const WS_SCHED_RESUME = '9a000000-0000-4000-8000-000000000010';
const WS_SCHED_RESCAN = '9a000000-0000-4000-8000-000000000011';
const FAC_STATE_SUSPENDED = 'sessão de facilitador com competência suspensa';
const FAC_STATE_SCHEDULED = 'sessão de facilitador com competência agendada';
const FAC_OCC = `${A}/facilitator/workspaces/${WORKSPACE}/pix/automatic/occurrences`;
const schedulerBody = (paused: boolean, changed: boolean) => ({
  paused, changedAt: changed ? regex(ISO, '2026-12-04T12:00:00.000Z') : null, lastCycleAt: null, activeClaims: integer(0),
});
const facilitatorOccurrenceBody = (recovery: Record<string, unknown>) => ({
  occurrenceId: regex(`^${UUID}$`, OCC_EXAMPLE), authorizationId: regex(`^${UUID}$`, AUTH_EXAMPLE), competence: regex('^[0-9]{4}-(0[1-9]|1[0-2])$', '2090-02'),
  dueDate: regex(DATE, '2090-02-05'), amount: money('10.00'), currency: 'BRL', status: 'DUE', operationId: null, rejectionReason: null,
  recovery: { series: integer(1), attempts: integer(1), lastFailureClass: regex('^(DATABASE_UNAVAILABLE|CONTENTION|TIMEOUT|INCONSISTENT_STATE|CONSTRAINT_VIOLATION|UNKNOWN)$', 'CONSTRAINT_VIOLATION'), lastFailureAt: regex(ISO, '2026-12-04T12:00:00.000Z'), ...recovery },
  authorization: { description: 'Assinatura de contrato', payerEmail: PAYER_EMAIL, receiverEmail: 'recebedor@contrato.test' },
});
const suspendedRecovery = { nextAttemptAt: null, suspended: true, suspensionReason: regex('^(EXHAUSTED|PERMANENT|WINDOW)$', 'PERMANENT') };
const retryPath = fromProviderState(`${FAC_OCC}/\${occurrenceId}/retry`, `${FAC_OCC}/${OCC_EXAMPLE}/retry`);

const CASES: Case[] = [
  login('customer', 'login de cliente', 'cliente com senha', customerLogin, ok(opened('CUSTOMER')), asCustomer, { expected: { profile: 'CUSTOMER', passwordChangeRequired: false } }),
  login('customer', 'login de cliente recusado', 'cliente com outra senha', customerLogin, problem(401, 'AUTH_INVALID_CREDENTIALS'), asCustomer, { error: { code: 'AUTH_INVALID_CREDENTIALS' } }),
  login('customer', 'login de cliente restrito por tentativas', 'cliente com login restrito', customerLogin, problem(429, 'RATE_LIMIT_EXCEEDED', { 'Retry-After': regex('^[1-9][0-9]*$', '30') }), asCustomer, { error: { code: 'RATE_LIMIT_EXCEEDED', retryAfterSeconds: 30 } }),
  login('customer', 'login de cliente com credencial temporária', 'cliente cuja credencial temporária é a senha informada', customerLogin, ok(opened('CUSTOMER', true)), asCustomer, { expected: { profile: 'CUSTOMER', passwordChangeRequired: true } }),
  login('facilitator', 'login de facilitador', 'facilitador com senha', facilitatorLogin, ok(opened('FACILITATOR')), asFacilitator, { expected: { profile: 'FACILITATOR', workspaceId: null } }),
  login('facilitator', 'login com token de outro contexto', 'facilitador com senha', facilitatorLogin, problem(403, 'CSRF_VALIDATION_FAILED'), asFacilitator, {
    error: { code: 'CSRF_VALIDATION_FAILED' }, token: WRONG_TOKEN, headers: { ...jsonRequest, ...preauthCookie, 'X-CSRF-Token': WRONG_TOKEN },
  }),

  read('sessão de cliente', 'sessão de cliente', ME, ok(info('CUSTOMER')), (api) => api.me(), { expected: { profile: 'CUSTOMER', workspaceId: WORKSPACE } }),
  read('sessão de facilitador', 'sessão de facilitador', ME, ok(info('FACILITATOR')), (api) => api.me(), { expected: { profile: 'FACILITATOR' } }),
  read('sessão restrita', 'sessão restrita de cliente', ME, ok(info('CUSTOMER', true)), (api) => api.me(), { expected: { passwordChangeRequired: true } }),
  { name: 'sem sessão', state: 'sem sessão', method: 'GET', path: ME, response: problem(401, 'AUTH_SESSION_REQUIRED'), run: (api) => api.me(), error: { code: 'AUTH_SESSION_REQUIRED', correlationId: 'corr-12345678' } },
  read('sessão expirada', 'sessão expirada de cliente', ME, problem(401, 'AUTH_SESSION_EXPIRED'), (api) => api.me(), { error: { code: 'AUTH_SESSION_EXPIRED' } }),
  read('banco indisponível', 'sessão de cliente com banco indisponível', ME, problem(503, 'TEMPORARY_UNAVAILABLE'), (api) => api.me(), { error: { code: 'TEMPORARY_UNAVAILABLE' } }),

  write('sair', 'sessão de cliente', `${A}/auth/logout`, { status: 204 }, (api) => api.logout(), {}),
  write('sair de todas', 'sessão de cliente', `${A}/auth/logout-all`, { status: 204 }, (api) => api.logoutAll(), {}),
  write('trocar senha', 'sessão de cliente', `${A}/auth/password/change`, ok(opened('CUSTOMER')), (api) => api.changePassword(PASSWORD, NEW_PASSWORD), { body: { currentPassword: PASSWORD, newPassword: NEW_PASSWORD }, expected: { passwordChangeRequired: false } }),
  write('trocar com senha atual errada', 'sessão de cliente', `${A}/auth/password/change`, problem(422, 'AUTH_CURRENT_PASSWORD_INVALID'), (api) => api.changePassword('senha errada longa', NEW_PASSWORD), { body: { currentPassword: 'senha errada longa', newPassword: NEW_PASSWORD }, error: { code: 'AUTH_CURRENT_PASSWORD_INVALID' } }),
  write('trocar por senha fora da política', 'sessão de cliente', `${A}/auth/password/change`, problem(422, 'PASSWORD_POLICY_VIOLATION'), (api) => api.changePassword(PASSWORD, 'curta'), { body: { currentPassword: PASSWORD, newPassword: 'curta' }, error: { code: 'PASSWORD_POLICY_VIOLATION' } }),
  write('concluir recuperação', 'sessão restrita de cliente', `${A}/auth/password/recovery`, ok(opened('CUSTOMER')), (api) => api.completeRecovery(NEW_PASSWORD), { body: { newPassword: NEW_PASSWORD }, expected: { passwordChangeRequired: false } }),
  write('concluir com a credencial temporária', 'sessão restrita de cliente', `${A}/auth/password/recovery`, problem(422, 'PASSWORD_POLICY_VIOLATION'), (api) => api.completeRecovery(PASSWORD), { body: { newPassword: PASSWORD }, error: { code: 'PASSWORD_POLICY_VIOLATION' } }),

  read('workspaces', 'sessão de facilitador', LIST, ok({ items: eachLike({ workspaceId: regex(`^${UUID}$`, WORKSPACE), alias: string('turma-contrato') }), nextOffset: null }), (api) => api.workspaces(0), { query: { offset: '0' }, expected: { items: [{ workspaceId: WORKSPACE, alias: 'turma-contrato' }], next: null } }),
  read('workspaces com mais páginas', 'sessão de facilitador com muitos workspaces', LIST, ok({ items: eachLike({ workspaceId: regex(`^${UUID}$`, WORKSPACE), alias: like(null) }, 20), nextOffset: integer(20) }), (api) => api.workspaces(0), { query: { offset: '0' }, expected: { next: 20 } }),
  read('workspaces por cliente', 'sessão de cliente', LIST, problem(403, 'ACCESS_DENIED'), (api) => api.workspaces(0), { query: { offset: '0' }, error: { code: 'ACCESS_DENIED' } }),
  read('workspaces em sessão restrita', 'sessão restrita de facilitador', LIST, problem(403, 'PASSWORD_CHANGE_REQUIRED'), (api) => api.workspaces(0), { query: { offset: '0' }, error: { code: 'PASSWORD_CHANGE_REQUIRED' } }),
  read('workspace', 'sessão de facilitador', `${LIST}/${WORKSPACE}`, ok({
    workspaceId: WORKSPACE, alias: string('turma-contrato'), modality: regex('^(SHARED|ISOLATED)$', 'ISOLATED'), status: regex('^(ACTIVE|ARCHIVED)$', 'ACTIVE'),
    enrollment: { active: boolean(false), revision: integer(0), required: boolean(false) }, archivedAlias: null, previousWorkspaceId: null,
  }), (api) => api.workspace(WORKSPACE), {
    expected: { workspaceId: WORKSPACE, alias: 'turma-contrato', modality: 'ISOLATED', status: 'ACTIVE', enrollment: { active: false, required: false }, archivedAlias: null, previousWorkspaceId: null },
  }),
  read('workspace sem vínculo', 'sessão de facilitador sem vínculo', `${LIST}/${WORKSPACE}`, problem(404, 'RESOURCE_NOT_FOUND'), (api) => api.workspace(WORKSPACE), { error: { code: 'RESOURCE_NOT_FOUND' } }),

  read('clientes', 'sessão de facilitador', customerPath, ok({ items: eachLike({ customerId: regex(`^${UUID}$`, CUSTOMER), email: string('cliente@contrato.test'), status: regex('^(ACTIVE|DISABLED)$', 'ACTIVE') }), nextOffset: null }), (api) => api.customers(WORKSPACE, 0), { query: { offset: '0' }, expected: { items: [{ customerId: CUSTOMER, email: 'cliente@contrato.test', status: 'ACTIVE' }] } }),
  write('desativar cliente', 'sessão de facilitador', `${customerPath}/${CUSTOMER}/disable`, ok({ customerId: CUSTOMER, status: 'DISABLED' }), (api) => api.setCustomerStatus(WORKSPACE, CUSTOMER, 'DISABLED'), { expected: 'DISABLED' }),
  write('reativar cliente', 'sessão de facilitador com cliente desativado', `${customerPath}/${CUSTOMER}/enable`, ok({ customerId: CUSTOMER, status: 'ACTIVE' }), (api) => api.setCustomerStatus(WORKSPACE, CUSTOMER, 'ACTIVE'), { expected: 'ACTIVE' }),
  write('emitir credencial', 'sessão de facilitador', `${customerPath}/${CUSTOMER}/password-reset`, ok({ customerId: CUSTOMER, temporaryCredential: regex('^([0-9A-Z]{4}-){4}[0-9A-Z]{4}$', 'AAAA-BBBB-CCCC-DDDD-EEEE'), expiresAt: regex('^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$', '2026-11-25T12:00:00.000Z') }), (api) => api.resetCustomerPassword(WORKSPACE, CUSTOMER), { expected: { temporaryCredential: 'AAAA-BBBB-CCCC-DDDD-EEEE', expiresAt: '2026-11-25T12:00:00.000Z' } }),
  write('emitir para cliente desativado', 'sessão de facilitador com cliente desativado', `${customerPath}/${CUSTOMER}/password-reset`, problem(409, 'IDENTITY_STATE_CONFLICT'), (api) => api.resetCustomerPassword(WORKSPACE, CUSTOMER), { error: { code: 'IDENTITY_STATE_CONFLICT' } }),
  write('emitir sem vínculo', 'sessão de facilitador sem vínculo', `${customerPath}/${CUSTOMER}/password-reset`, problem(404, 'RESOURCE_NOT_FOUND'), (api) => api.resetCustomerPassword(WORKSPACE, CUSTOMER), { error: { code: 'RESOURCE_NOT_FOUND' } }),

  submit('abertura aprovada', 'turma de abertura com aprovação automática', applicant, { status: 201, headers: json, body: { requestId: regex(`^${UUID}$`, REQUEST), status: 'APPROVED' } }, { expected: { status: 'APPROVED', requestId: REQUEST } }),
  submit('abertura pendente', 'turma de abertura com aprovação manual', applicant, {
    status: 201, headers: json,
    body: { requestId: regex(`^${UUID}$`, REQUEST), status: 'PENDING', statusCredential: regex('^[0-9A-HJKMNP-TV-Z]{4}(-[0-9A-HJKMNP-TV-Z]{4}){4}$', STATUS_CREDENTIAL), statusCredentialExpiresAt: regex(ISO, '2026-11-30T12:00:00.000Z') },
  }, { expected: { status: 'PENDING', requestId: REQUEST, statusCredential: STATUS_CREDENTIAL } }),
  submit('abertura com campo inválido', 'turma de abertura com aprovação automática', { ...applicant, cpf: '111.111.111-11' }, fieldProblem(400, 'VALIDATION_ERROR', ['cpf']), { error: { code: 'VALIDATION_ERROR', fields: ['cpf'] } }),
  submit('abertura com e-mail já usado', 'turma de abertura com e-mail já usado', applicant, fieldProblem(409, 'ONBOARDING_DUPLICATE', ['email']), { error: { code: 'ONBOARDING_DUPLICATE', fields: ['email'] } }),
  submit('abertura sem o código exigido', 'turma de abertura que exige código', applicant, problem(422, 'ENROLLMENT_CODE_REQUIRED'), { error: { code: 'ENROLLMENT_CODE_REQUIRED' } }),
  submit('abertura com código inválido', 'turma de abertura que exige código', { ...applicant, enrollmentCode: 'ZZZZ-ZZZZ-ZZZZ' }, problem(422, 'ENROLLMENT_CODE_INVALID'), { error: { code: 'ENROLLMENT_CODE_INVALID' } }),
  submit('abertura por menor de idade', 'turma de abertura com aprovação automática', { ...applicant, birthDate: '2020-01-31' }, problem(422, 'ONBOARDING_UNDERAGE'), { error: { code: 'ONBOARDING_UNDERAGE' } }),
  submit('abertura em turma desconhecida', 'sem turma de abertura', applicant, problem(404, 'RESOURCE_NOT_FOUND'), { error: { code: 'RESOURCE_NOT_FOUND' } }),
  submit('abertura em turma arquivada', 'turma de abertura arquivada', applicant, problem(409, 'WORKSPACE_ARCHIVED'), { error: { code: 'WORKSPACE_ARCHIVED' } }),
  preauthWrite('consulta da solicitação', 'solicitação pendente com credencial de consulta', `${ONBOARDING}/status`, { requestId: REQUEST, credential: STATUS_CREDENTIAL }, ok({ requestId: REQUEST, status: regex('^(PENDING|APPROVED|REJECTED)$', 'PENDING') }), askStatus(STATUS_CREDENTIAL), { expected: 'PENDING' }),
  preauthWrite('consulta com credencial errada', 'solicitação pendente com credencial de consulta', `${ONBOARDING}/status`, { requestId: REQUEST, credential: 'ZZZZ-ZZZZ-ZZZZ-ZZZZ-ZZZZ' }, problem(404, 'RESOURCE_NOT_FOUND'), askStatus('ZZZZ-ZZZZ-ZZZZ-ZZZZ-ZZZZ'), { error: { code: 'RESOURCE_NOT_FOUND' } }),

  read('conta própria', 'sessão de cliente com conta e extrato', ACCOUNT, ok({ accountId: regex(`^${UUID}$`, '66666666-6666-4666-8666-666666666666'), status: regex('^(ACTIVE|BLOCKED)$', 'ACTIVE'), integrityHold: boolean(false), balance: money('25.00'), currency: 'BRL' }), (api) => api.ownAccount(), { expected: { status: 'ACTIVE', integrityHold: false, balance: '25.00' } }),
  read('cliente sem conta', 'sessão de cliente sem conta', ACCOUNT, problem(404, 'RESOURCE_NOT_FOUND'), (api) => api.ownAccount(), { error: { code: 'RESOURCE_NOT_FOUND' } }),
  read('extrato', 'sessão de cliente com conta e extrato', STATEMENT, statementPage(string(STATEMENT_CURSOR)), (api) => api.ownStatement(''), { expected: { next: STATEMENT_CURSOR } }),
  read('extrato, página seguinte', 'sessão de cliente com conta e extrato', STATEMENT, statementPage(string(NEXT_CURSOR)), (api) => api.ownStatement(STATEMENT_CURSOR), { query: { cursor: STATEMENT_CURSOR }, expected: { next: NEXT_CURSOR } }),
  read('política de aprovação', 'sessão de facilitador', `${ws(WORKSPACE)}/onboarding-policy`, ok({ workspaceId: WORKSPACE, mode: regex('^(AUTOMATIC|MANUAL)$', 'AUTOMATIC'), revision: integer(0) }), (api) => api.onboardingPolicy(WORKSPACE), { expected: { mode: 'AUTOMATIC', revision: 0 } }),
  versioned('alterar política', 'sessão de facilitador com turma na revisão inicial', `${ws(WS_POLICY)}/onboarding-policy`, { baseRevision: 0, mode: 'MANUAL' }, ok(policyBody(WS_POLICY)), (api) => api.changeOnboardingPolicy(WS_POLICY, 0, 'MANUAL'), { expected: { mode: 'MANUAL', revision: 1 } }),
  versioned('alterar política com revisão antiga', 'sessão de facilitador com política já alterada', `${ws(WS_POLICY_CONFLICT)}/onboarding-policy`, { baseRevision: 0, mode: 'MANUAL' }, problem(409, 'ONBOARDING_POLICY_CONFLICT'), (api) => api.changeOnboardingPolicy(WS_POLICY_CONFLICT, 0, 'MANUAL'), { error: { code: 'ONBOARDING_POLICY_CONFLICT' } }),
  versioned('alterar política de turma arquivada', 'sessão de facilitador com turma arquivada', `${ws(WS_ARCHIVED)}/onboarding-policy`, { baseRevision: 0, mode: 'MANUAL' }, problem(409, 'WORKSPACE_ARCHIVED'), (api) => api.changeOnboardingPolicy(WS_ARCHIVED, 0, 'MANUAL'), { error: { code: 'WORKSPACE_ARCHIVED' } }),
  write('gerar código de inscrição', 'sessão de facilitador', `${ws(WORKSPACE)}/enrollment-code`, ok({ ...enrollmentBody, code: regex('^[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}$', 'ABCD-EFGH-JKMN') }), (api) => api.issueEnrollmentCode(WORKSPACE), { expected: { code: 'ABCD-EFGH-JKMN', enrollment: { active: true, required: false } } }),
  { ...write('revogar código de inscrição', 'sessão de facilitador com código de inscrição', `${ws(WORKSPACE)}/enrollment-code`, ok({ ...enrollmentBody, active: boolean(false), revision: integer(2) }), (api) => api.revokeEnrollmentCode(WORKSPACE), { expected: { active: false, required: false } }), method: 'DELETE' },
  read('relógio', 'sessão de facilitador', `${ws(WORKSPACE)}/clock`, ok({ ...clockBody(WORKSPACE, '2026-11-29'), revision: integer(0) }), (api) => api.clock(WORKSPACE), { expected: { date: '2026-11-29', revision: 0 } }),
  // Dentro do passo máximo a partir da data real (voltar não tem limite).
  versioned('alterar relógio', 'sessão de facilitador com turma na revisão inicial', `${ws(WS_CLOCK)}/clock`, { baseRevision: 0, date: '2027-06-15' }, ok(clockBody(WS_CLOCK, '2027-06-15')), (api) => api.changeClock(WS_CLOCK, 0, '2027-06-15'), { expected: { date: '2027-06-15', revision: 1 } }),
  versioned('alterar relógio fora da faixa', 'sessão de facilitador', `${ws(WORKSPACE)}/clock`, { baseRevision: 0, date: '1999-12-31' }, problem(422, 'CLOCK_DATE_INVALID'), (api) => api.changeClock(WORKSPACE, 0, '1999-12-31'), { error: { code: 'CLOCK_DATE_INVALID' } }),
  versioned('alterar relógio além do passo máximo', 'sessão de facilitador', `${ws(WORKSPACE)}/clock`, { baseRevision: 0, date: '2099-12-31' }, problem(422, 'CLOCK_STEP_TOO_LARGE'), (api) => api.changeClock(WORKSPACE, 0, '2099-12-31'), { error: { code: 'CLOCK_STEP_TOO_LARGE' } }),
  versioned('alterar relógio com revisão antiga', 'sessão de facilitador com relógio já alterado', `${ws(WS_CLOCK_CONFLICT)}/clock`, { baseRevision: 0, date: '2030-06-15' }, problem(409, 'CLOCK_CONFLICT'), (api) => api.changeClock(WS_CLOCK_CONFLICT, 0, '2030-06-15'), { error: { code: 'CLOCK_CONFLICT' } }),
  read('configuração educacional inicial', EDU_STATE, `${ws(WS_EDU)}/flags`, ok(educationBody(WS_EDU, 0, 'STUDENT', { kind: 'NONE' })), (api) => api.educationalConfig(WS_EDU), {
    expected: { revision: 0, stale: false, mode: 'STUDENT', preset: 'NONE', enabledDefectIds: [], availableDefectIds: ['d-0123456789abcdef'] },
  }),
  versioned('ativar todos os defeitos permitidos', EDU_STATE, `${ws(WS_EDU_ALL)}/flags`, { baseRevision: 0, configuration: { mode: 'STUDENT', preset: { kind: 'ALL' } } }, ok(educationBody(WS_EDU_ALL, 1, 'STUDENT', { kind: 'ALL' }, eachLike(defectId))),
    (api) => api.changeEducationalConfig(WS_EDU_ALL, 0, { mode: 'STUDENT', preset: { kind: 'ALL' } }), { expected: { revision: 1, preset: 'ALL' } }),
  versioned('seleção controlada vazia', EDU_STATE, `${ws(WS_EDU_CONTROLLED)}/flags`, { baseRevision: 0, configuration: { mode: 'CONTROLLED', enabledDefectIds: [] } }, ok(educationBody(WS_EDU_CONTROLLED, 1, 'CONTROLLED', null)),
    (api) => api.changeEducationalConfig(WS_EDU_CONTROLLED, 0, { mode: 'CONTROLLED', enabledDefectIds: [] }), { expected: { revision: 1, mode: 'CONTROLLED', preset: null } }),
  versioned('código de laboratório desconhecido', EDU_STATE, `${ws(WS_EDU_CODE)}/flags`, { baseRevision: 0, configuration: { mode: 'STUDENT', preset: { kind: 'LAB', code: 'ZZZZ-ZZZZ-ZZZZ' } } }, problem(422, 'EDUCATIONAL_CONFIG_INVALID'),
    (api) => api.changeEducationalConfig(WS_EDU_CODE, 0, { mode: 'STUDENT', preset: { kind: 'LAB', code: 'ZZZZ-ZZZZ-ZZZZ' } }), { error: { code: 'EDUCATIONAL_CONFIG_INVALID' } }),
  versioned('configuração educacional com revisão antiga', 'sessão de facilitador com configuração educacional já alterada', `${ws(WS_EDU_CONFLICT)}/flags`, { baseRevision: 0, configuration: { mode: 'STUDENT', preset: { kind: 'NONE' } } }, problem(409, 'CONFIGURATION_CONFLICT'),
    (api) => api.changeEducationalConfig(WS_EDU_CONFLICT, 0, { mode: 'STUDENT', preset: { kind: 'NONE' } }), { error: { code: 'CONFIGURATION_CONFLICT' } }),
  read('configuração educacional pelo cliente', 'sessão de cliente', `${ws(WORKSPACE)}/flags`, problem(403, 'ACCESS_DENIED'), (api) => api.educationalConfig(WORKSPACE), { error: { code: 'ACCESS_DENIED' } }),
  read('configuração educacional sem vínculo', 'sessão de facilitador sem vínculo', `${ws(WORKSPACE)}/flags`, problem(404, 'RESOURCE_NOT_FOUND'), (api) => api.educationalConfig(WORKSPACE), { error: { code: 'RESOURCE_NOT_FOUND' } }),
  read('solicitações pendentes', 'sessão de facilitador com solicitação pendente', `${ws(WORKSPACE)}/onboarding-requests`, ok({ items: eachLike(requestItem), nextOffset: null }), (api) => api.onboardingRequests(WORKSPACE, 'PENDING', 0), { query: { status: 'PENDING', offset: '0' }, expected: { items: [{ requestId: R_LISTED, status: 'PENDING', name: 'Pessoa Listada', decidedAt: null }], next: null } }),
  read('todas as solicitações', 'sessão de facilitador com turma de uma solicitação', `${ws(WS_ALL)}/onboarding-requests`, ok({ items: eachLike(requestItem), nextOffset: null }), (api) => api.onboardingRequests(WS_ALL, null, 0), { query: { offset: '0' }, expected: { next: null } }),
  decide('aprovar solicitação', 'sessão de facilitador com solicitação pendente', R_APPROVE, 'approve', ok({ workspaceId: WORKSPACE, requestId: R_APPROVE, status: 'APPROVED' }), { expected: 'APPROVED' }),
  decide('rejeitar solicitação', 'sessão de facilitador com solicitação pendente', R_REJECT, 'reject', ok({ workspaceId: WORKSPACE, requestId: R_REJECT, status: 'REJECTED' }), { expected: 'REJECTED' }),
  decide('aprovar solicitação já decidida', 'sessão de facilitador com solicitação já decidida', R_DECIDED, 'approve', problem(409, 'ONBOARDING_ALREADY_DECIDED'), { error: { code: 'ONBOARDING_ALREADY_DECIDED' } }),
  decide('aprovar com e-mail já usado', 'sessão de facilitador com solicitação de e-mail já usado', R_TAKEN, 'approve', problem(409, 'ONBOARDING_DUPLICATE'), { error: { code: 'ONBOARDING_DUPLICATE' } }),
  read('conta do cliente pelo facilitador', 'sessão de facilitador com conta do cliente e histórico', accountOf(WORKSPACE, CUSTOMER), ok({
    workspaceId: WORKSPACE, customerId: CUSTOMER, accountId: regex(`^${UUID}$`, '66666666-6666-4666-8666-666666666666'), status: regex('^(ACTIVE|BLOCKED)$', 'ACTIVE'), integrityHold: boolean(false), balance: money('45.00'),
    history: eachLike({
      fromStatus: regex('^(ACTIVE|BLOCKED)$', 'BLOCKED'), toStatus: regex('^(ACTIVE|BLOCKED)$', 'ACTIVE'), justification: string('Liberada após conversa'),
      changedBy: regex(`^${UUID}$`, FACILITATOR), changedAt: regex(ISO, '2026-11-29T12:00:00.000Z'),
    }),
  }), (api) => api.customerAccount(WORKSPACE, CUSTOMER), { expected: { status: 'ACTIVE', balance: '45.00', history: [{ fromStatus: 'BLOCKED', toStatus: 'ACTIVE', justification: 'Liberada após conversa' }] } }),
  read('extrato do cliente pelo facilitador', 'sessão de facilitador com conta do cliente e histórico', `${accountOf(WORKSPACE, CUSTOMER)}/statement`, statementPage(string(STATEMENT_CURSOR)), (api) => api.customerStatement(WORKSPACE, CUSTOMER, ''), { expected: { next: STATEMENT_CURSOR } }),
  read('conta de cliente sem conta', 'sessão de facilitador', accountOf(WORKSPACE, CUSTOMER_WITHOUT_ACCOUNT), problem(404, 'RESOURCE_NOT_FOUND'), (api) => api.customerAccount(WORKSPACE, CUSTOMER_WITHOUT_ACCOUNT), { error: { code: 'RESOURCE_NOT_FOUND' } }),
  write('bloquear conta', 'sessão de facilitador com conta do cliente ativa', `${accountOf(WORKSPACE, CUSTOMER)}/block`, accountState('BLOCKED'), (api) => api.setAccountStatus(WORKSPACE, CUSTOMER, 'BLOCKED', BLOCK_JUSTIFICATION), { body: { justification: BLOCK_JUSTIFICATION }, expected: 'BLOCKED' }),
  write('desbloquear conta', 'sessão de facilitador com conta do cliente bloqueada', `${accountOf(WORKSPACE, CUSTOMER)}/unblock`, accountState('ACTIVE'), (api) => api.setAccountStatus(WORKSPACE, CUSTOMER, 'ACTIVE', BLOCK_JUSTIFICATION), { body: { justification: BLOCK_JUSTIFICATION }, expected: 'ACTIVE' }),
  write('bloquear com justificativa inválida', 'sessão de facilitador com conta do cliente ativa', `${accountOf(WORKSPACE, CUSTOMER)}/block`, fieldProblem(400, 'VALIDATION_ERROR', ['justification']), (api) => api.setAccountStatus(WORKSPACE, CUSTOMER, 'BLOCKED', 'curta'), { body: { justification: 'curta' }, error: { code: 'VALIDATION_ERROR', fields: ['justification'] } }),
  write('bloquear em turma arquivada', 'sessão de facilitador com conta em turma arquivada', `${accountOf(WS_ACCOUNT_ARCHIVED, CUSTOMER_ARCHIVED)}/block`, problem(409, 'WORKSPACE_ARCHIVED'), (api) => api.setAccountStatus(WS_ACCOUNT_ARCHIVED, CUSTOMER_ARCHIVED, 'BLOCKED', BLOCK_JUSTIFICATION), { body: { justification: BLOCK_JUSTIFICATION }, error: { code: 'WORKSPACE_ARCHIVED' } }),
  creditCase('conceder crédito', 'sessão de facilitador com conta do cliente ativa', CUSTOMER, '150.07', 'chave-contrato-credito-1', {
    status: 201, headers: json,
    body: {
      creditId: regex(`^${UUID}$`, '77777777-7777-4777-8777-777777777771'), operationId: regex(`^${UUID}$`, '88888888-8888-4888-8888-888888888881'), workspaceId: WORKSPACE, customerId: CUSTOMER,
      accountId: regex(`^${UUID}$`, '66666666-6666-4666-8666-666666666666'), amount: '150.07', replayed: false,
    },
  }, { expected: { amount: '150.07', replayed: false } }),
  creditCase('crédito acima do limite', 'sessão de facilitador com conta do cliente ativa', CUSTOMER, '1000.01', 'chave-contrato-limite-1', problem(422, 'CREDIT_LIMIT_EXCEEDED'), { error: { code: 'CREDIT_LIMIT_EXCEEDED' } }),
  creditCase('crédito em conta bloqueada', 'sessão de facilitador com conta do cliente bloqueada', CUSTOMER, '10.00', 'chave-contrato-bloqueada-1', problem(409, 'ACCOUNT_BLOCKED'), { error: { code: 'ACCOUNT_BLOCKED' } }),
  creditCase('crédito com chave usada para outro conteúdo', 'sessão de facilitador com chave de crédito já usada', CUSTOMER, '150.07', 'chave-contrato-repetida-1', problem(409, 'IDEMPOTENCY_CONFLICT'), { error: { code: 'IDEMPOTENCY_CONFLICT' } }),
  creditCase('crédito para cliente sem conta', 'sessão de facilitador', CUSTOMER_WITHOUT_ACCOUNT, '10.00', 'chave-contrato-sem-conta-1', problem(404, 'RESOURCE_NOT_FOUND'), { error: { code: 'RESOURCE_NOT_FOUND' } }),
  read('catálogo de seeds', 'sessão de facilitador', `${A}/facilitator/seed-catalog`, ok({
    items: eachLike({
      seedId: 'turma-basica', version: 1, description: string('Turma básica'),
      parameters: { customers: { min: 1, max: 10, default: 3 }, initialCredit: { min: '0.00', max: money('1000.00'), default: '100.00' } },
      creates: eachLike(string('Clientes')),
    }),
  }), (api) => api.seedCatalog(), { expected: [{ seedId: 'turma-basica', version: 1, customers: { min: 1, max: 10, default: 3 } }] }),
  prepareCase('preparar turma', 'sessão de facilitador', preparationRequest('turma-preparada-contrato'), { status: 201, headers: json, body: preparationBody('turma-preparada-contrato', true) }, {
    expected: { alias: 'turma-preparada-contrato', customers: [{ reference: 'customer:ana', temporaryCredential: 'AAAA-BBBB-CCCC-DDDD-EEEE' }] },
  }),
  prepareCase('preparar com código de turma em uso', 'sessão de facilitador', preparationRequest('turma-contrato'), problem(409, 'WORKSPACE_ALIAS_TAKEN'), { error: { code: 'WORKSPACE_ALIAS_TAKEN' } }),
  prepareCase('preparar com campo inválido', 'sessão de facilitador', preparationRequest('turma-invalida-contrato', { customers: 11 }), fieldProblem(400, 'VALIDATION_ERROR', ['customers']), { error: { code: 'VALIDATION_ERROR', fields: ['customers'] } }),
  prepareCase('preparar acima do limite', 'sessão de facilitador', preparationRequest('turma-limite-contrato', { initialCredit: '1000.01' }), {
    ...fieldProblem(422, 'CREDIT_LIMIT_EXCEEDED', ['initialCredit']),
  }, { error: { code: 'CREDIT_LIMIT_EXCEEDED' } }),
  {
    ...read('relatório da preparação', 'sessão de facilitador com turma preparada', `${PREPARATIONS}/${PREPARATION_EXAMPLE}`, ok(preparationBody('turma-relatorio-contrato', false)), (api) => api.workspacePreparation(PREPARATION_EXAMPLE), {
      expected: { alias: 'turma-relatorio-contrato', customers: [{ reference: 'customer:ana', temporaryCredential: null }] },
    }),
    pathMatcher: fromProviderState(`${PREPARATIONS}/\${preparationId}`, `${PREPARATIONS}/${PREPARATION_EXAMPLE}`),
  },
  { ...resetCase('reiniciar turma', RESET_STATE, RESET_REQUEST, { status: 201, headers: json, body: resetBody(true) }, {
    expected: { previousWorkspace: { archivedAlias: RESET_ALIAS }, workspace: { alias: RESET_ALIAS, customers: [{ reference: 'customer:ana', temporaryCredential: 'AAAA-BBBB-CCCC-DDDD-EEEE' }] }, replayed: false },
  }), pathMatcher: resetPath },
  { ...resetCase('reiniciar turma de novo com a mesma chave', RESET_DONE_STATE, RESET_REQUEST, ok(resetBody(false)), {
    expected: { previousWorkspace: { archivedAlias: RESET_ALIAS }, workspace: { alias: RESET_ALIAS, customers: [{ reference: 'customer:ana', temporaryCredential: null }] }, replayed: true },
  }), pathMatcher: resetPath },
  { ...resetCase('reiniciar com código de confirmação diferente', RESET_STATE, { ...RESET_REQUEST, confirmAlias: 'outro-codigo' }, problem(422, 'CONFIRMATION_MISMATCH'), {
    error: { code: 'CONFIRMATION_MISMATCH' },
  }), pathMatcher: resetPath },
  resetCase('reiniciar turma arquivada', 'sessão de facilitador com turma arquivada', RESET_REQUEST, problem(409, 'WORKSPACE_ARCHIVED'), { error: { code: 'WORKSPACE_ARCHIVED' } }, WS_ARCHIVED),
  {
    ...read('turma arquivada por reinício', RESET_DONE_STATE, `${LIST}/${WS_RESET_EXAMPLE}`, ok({
      workspaceId: regex(`^${UUID}$`, WS_RESET_EXAMPLE), alias: null, modality: 'ISOLATED', status: 'ARCHIVED',
      enrollment: { active: false, revision: integer(0), required: boolean(false) }, archivedAlias: RESET_ALIAS, previousWorkspaceId: null,
    }), (api) => api.workspace(WS_RESET_EXAMPLE), { expected: { alias: null, status: 'ARCHIVED', archivedAlias: RESET_ALIAS, previousWorkspaceId: null } }),
    pathMatcher: fromProviderState(`${A}/facilitator/workspaces/\${workspaceId}`, `${LIST}/${WS_RESET_EXAMPLE}`),
  },
  {
    ...read('turma nova de um reinício', RESET_DONE_STATE, `${LIST}/${WS_RESET_EXAMPLE}`, ok({
      workspaceId: regex(`^${UUID}$`, WS_RESET_EXAMPLE), alias: RESET_ALIAS, modality: 'ISOLATED', status: 'ACTIVE',
      enrollment: { active: false, revision: integer(0), required: boolean(false) }, archivedAlias: null, previousWorkspaceId: regex(`^${UUID}$`, '9e000000-0000-4000-8000-000000000004'),
    }), (api) => api.workspace(WS_RESET_EXAMPLE), { expected: { alias: RESET_ALIAS, status: 'ACTIVE', archivedAlias: null, previousWorkspaceId: '9e000000-0000-4000-8000-000000000004' } }),
    pathMatcher: fromProviderState(`${A}/facilitator/workspaces/\${newWorkspaceId}`, `${LIST}/${WS_RESET_EXAMPLE}`),
  },
  read('relatório de preparação alheia', 'sessão de facilitador', `${PREPARATIONS}/${PREPARATION_EXAMPLE}`, problem(404, 'RESOURCE_NOT_FOUND'), (api) => api.workspacePreparation(PREPARATION_EXAMPLE), { error: { code: 'RESOURCE_NOT_FOUND' } }),
  read('chaves do cliente', 'sessão de cliente com cadastro aprovado e chaves', PIX_KEYS, ok({ items: eachLike(pixKeyBody('CPF', CONTRACT_CPF)) }), (api) => api.pixKeys(), {
    expected: [{ id: KEY_CPF, type: 'CPF', value: CONTRACT_CPF, status: 'ACTIVE', deletedAt: null }],
  }),
  read('chaves do cliente sem chaves', 'sessão de cliente sem chaves', PIX_KEYS, ok({ items: [] }), (api) => api.pixKeys(), { expected: [] }),
  createKeyCase('cadastrar chave aleatória', 'sessão de cliente sem chaves', 'RANDOM', 'chave-contrato-pix-1', {
    status: 201, headers: json, body: pixKeyBody('RANDOM', regex(RANDOM_V4, '3f2a6c1e-8b4d-4e2f-9a7c-1d2e3f4a5b6c')),
  }, { expected: { replayed: false, key: { type: 'RANDOM', status: 'ACTIVE' } } }),
  createKeyCase('repetir cadastro de chave', 'sessão de cliente com chave de cadastro já usada', 'RANDOM', 'chave-contrato-pix-repetida', {
    status: 200, headers: json, body: pixKeyBody('RANDOM', regex(RANDOM_V4, '3f2a6c1e-8b4d-4e2f-9a7c-1d2e3f4a5b6c')),
  }, { expected: { replayed: true, key: { type: 'RANDOM' } } }),
  createKeyCase('cadastro de chave com chave de idempotência usada para outro conteúdo', 'sessão de cliente com chave de cadastro já usada', 'EMAIL', 'chave-contrato-pix-repetida',
    problem(409, 'IDEMPOTENCY_CONFLICT'), { error: { code: 'IDEMPOTENCY_CONFLICT' } }),
  createKeyCase('cadastrar CPF sem cadastro aprovado', 'sessão de cliente sem cadastro aprovado', 'CPF', 'chave-contrato-pix-sem-dado', problem(422, 'PIX_KEY_DATA_UNAVAILABLE'), { error: { code: 'PIX_KEY_DATA_UNAVAILABLE' } }),
  createKeyCase('cadastrar e-mail já ativo', 'sessão de cliente com chave de e-mail ativa', 'EMAIL', 'chave-contrato-pix-duplicada', problem(409, 'PIX_KEY_ALREADY_REGISTERED'), { error: { code: 'PIX_KEY_ALREADY_REGISTERED' } }),
  createKeyCase('cadastrar acima do limite de chaves', 'sessão de cliente com cinco chaves', 'RANDOM', 'chave-contrato-pix-limite', problem(422, 'PIX_KEY_LIMIT_EXCEEDED'), { error: { code: 'PIX_KEY_LIMIT_EXCEEDED' } }),
  createKeyCase('cadastrar chave com conta bloqueada', 'sessão de cliente com conta bloqueada e chave', 'RANDOM', 'chave-contrato-pix-bloqueada', problem(409, 'ACCOUNT_BLOCKED'), { error: { code: 'ACCOUNT_BLOCKED' } }),
  {
    ...write('excluir chave com conta bloqueada', 'sessão de cliente com conta bloqueada e chave', `${PIX_KEYS}/${KEY_CPF}`, ok(pixKeyBody('CPF', CONTRACT_CPF, 'DELETED')), (api) => api.deletePixKey(KEY_CPF), {
      method: 'DELETE', expected: { id: KEY_CPF, status: 'DELETED' },
    }),
    pathMatcher: fromProviderState(`${PIX_KEYS}/\${keyId}`, `${PIX_KEYS}/${KEY_CPF}`),
  },
  write('excluir chave inexistente', 'sessão de cliente sem chaves', `${PIX_KEYS}/${KEY_ABSENT}`, problem(404, 'RESOURCE_NOT_FOUND'), (api) => api.deletePixKey(KEY_ABSENT), {
    method: 'DELETE', error: { code: 'RESOURCE_NOT_FOUND' },
  }),
  read('chaves do cliente pelo facilitador', 'sessão de facilitador com chaves do cliente', `${customerPath}/${CUSTOMER}/pix-keys`, ok({ customerId: CUSTOMER, items: eachLike(pixKeyBody('CPF', CONTRACT_CPF)) }),
    (api) => api.customerPixKeys(WORKSPACE, CUSTOMER), { expected: [{ id: KEY_CPF, type: 'CPF', value: CONTRACT_CPF }] }),
  read('chaves de cliente de fora da turma', 'sessão de facilitador', `${customerPath}/${CUSTOMER_ELSEWHERE}/pix-keys`, problem(404, 'RESOURCE_NOT_FOUND'),
    (api) => api.customerPixKeys(WORKSPACE, CUSTOMER_ELSEWHERE), { error: { code: 'RESOURCE_NOT_FOUND' } }),
  previewCase('prévia de PIX', 'sessão de cliente com saldo e chave de destinatário', PAYEE_CPF, ok({
    keyType: 'CPF', keyRef: regex(`^${UUID}$`, KEY_REF_EXAMPLE), amount: '10.00', currency: 'BRL', recipient: pixRecipient,
  }), { expected: { keyType: 'CPF', keyRef: KEY_REF_EXAMPLE, amount: '10.00', recipient: { name: 'Pessoa Recebedora', document: '***.602.380-**' } } }),
  previewCase('prévia de PIX para chave inexistente', 'sessão de cliente com saldo e chave de destinatário', '52998224725', problem(404, 'PIX_KEY_NOT_FOUND'), { error: { code: 'PIX_KEY_NOT_FOUND' } }),
  previewCase('prévia de PIX para a própria chave', 'sessão de cliente com cadastro aprovado e chaves', CONTRACT_CPF, problem(422, 'PIX_SELF_TRANSFER_NOT_ALLOWED'), { error: { code: 'PIX_SELF_TRANSFER_NOT_ALLOWED' } }),
  previewCase('prévia de PIX com conta bloqueada', 'sessão de cliente com conta bloqueada e chave', PAYEE_CPF, problem(409, 'ACCOUNT_BLOCKED'), { error: { code: 'ACCOUNT_BLOCKED' } }),
  confirmCase('confirmar PIX', 'sessão de cliente com saldo e chave de destinatário', '1.00', 'chave-contrato-pix-pagamento-1', {
    status: 201, headers: json, body: pixPaymentBody('COMPLETED', null, '1.00'),
  }, { expected: { replayed: false, payment: { status: 'COMPLETED', amount: '1.00' } } }),
  confirmCase('confirmar PIX sem saldo', 'sessão de cliente com saldo e chave de destinatário', '999999.00', 'chave-contrato-pix-sem-saldo', {
    status: 201, headers: json, body: pixPaymentBody('REJECTED', 'INSUFFICIENT_FUNDS', '999999.00'),
  }, { expected: { replayed: false, payment: { status: 'REJECTED', rejectionReason: 'INSUFFICIENT_FUNDS' } } }),
  confirmCase('repetir confirmação de PIX', 'sessão de cliente com PIX já confirmado', '2.00', REUSED_PAYMENT_KEY, {
    status: 200, headers: json, body: pixPaymentBody('COMPLETED', null, '2.00'),
  }, { expected: { replayed: true, payment: { status: 'COMPLETED', amount: '2.00' } } }),
  confirmCase('confirmação de PIX com chave usada para outro conteúdo', 'sessão de cliente com PIX já confirmado', '3.00', REUSED_PAYMENT_KEY, problem(409, 'IDEMPOTENCY_CONFLICT'), { error: { code: 'IDEMPOTENCY_CONFLICT' } }),
  {
    ...write('gerar código para receber', 'sessão de cliente com cadastro aprovado e chaves', `${BR_CODES}/generate`, ok({
      payload: string(CODE_PAYEE), keyType: 'CPF', key: CONTRACT_CPF, amount: '1.00', merchantName: string('PESSOA DO CONTRATO'), merchantCity: 'SAO PAULO',
    }), (api) => api.generateBrCode(KEY_CPF, '1.00'), { body: { keyId: KEY_CPF, amount: '1.00' }, expected: { keyType: 'CPF', key: CONTRACT_CPF, amount: '1.00', merchantCity: 'SAO PAULO' } }),
    body: { keyId: fromProviderState('${keyId}', KEY_CPF), amount: '1.00' } as unknown as Case['body'],
  },
  interpretCase('interpretar código', CODE_PAYEE, ok({ modality: 'STATIC', keyType: 'CPF', keyRef: regex(`^${UUID}$`, KEY_REF_EXAMPLE), amount: '1.00', currency: 'BRL', recipient: pixRecipient }), {
    expected: { keyType: 'CPF', keyRef: KEY_REF_EXAMPLE, amount: '1.00', recipient: { name: 'Pessoa Recebedora', document: '***.602.380-**' } },
  }),
  interpretCase('interpretar código inválido', 'codigo-invalido', problem(422, 'BRCODE_INVALID'), { error: { code: 'BRCODE_INVALID' } }),
  interpretCase('interpretar código dinâmico', CODE_DYNAMIC, problem(422, 'BRCODE_UNSUPPORTED'), { error: { code: 'BRCODE_UNSUPPORTED' } }),
  interpretCase('interpretar código de chave fora da turma', CODE_ABSENT, problem(404, 'PIX_KEY_NOT_FOUND'), { error: { code: 'PIX_KEY_NOT_FOUND' } }),
  codePaymentCase('pagar código por Copia e Cola', 'PIX_COPY_PASTE', 'chave-contrato-pix-copia-e-cola'),
  codePaymentCase('pagar código por QR Code', 'PIX_QR_STATIC', 'chave-contrato-pix-qr-code'),
  read('histórico de PIX filtrado', 'sessão de cliente com PIX já confirmado', PIX_PAYMENTS, ok({ items: eachLike(pixPaymentBody('COMPLETED', null, '2.00')), nextCursor: null }),
    (api) => api.pixPayments('', { status: 'COMPLETED', from: '2026-01-01', to: '' }), { query: { status: 'COMPLETED', from: '2026-01-01' }, expected: { items: [{ status: 'COMPLETED' }], next: null } }),
  read('histórico de PIX vazio', 'sessão de cliente sem cadastro aprovado', PIX_PAYMENTS, ok({ items: [], nextCursor: null }), (api) => api.pixPayments('', { status: '', from: '', to: '' }), { expected: { items: [], next: null } }),
  {
    ...read('comprovante de PIX', 'sessão de cliente com PIX já confirmado', `${PIX_PAYMENTS}/${PAYMENT_EXAMPLE}`, ok(pixPaymentBody('COMPLETED', null, '2.00')), (api) => api.pixPayment(PAYMENT_EXAMPLE), {
      expected: { paymentId: PAYMENT_EXAMPLE, status: 'COMPLETED' },
    }),
    pathMatcher: fromProviderState(`${PIX_PAYMENTS}/\${paymentId}`, `${PIX_PAYMENTS}/${PAYMENT_EXAMPLE}`),
  },
  read('comprovante de PIX alheio', 'sessão de cliente com conta e extrato', `${PIX_PAYMENTS}/${PAYMENT_ABSENT}`, problem(404, 'RESOURCE_NOT_FOUND'), (api) => api.pixPayment(PAYMENT_ABSENT), { error: { code: 'RESOURCE_NOT_FOUND' } }),
  read('extrato com período', 'sessão de cliente com conta e extrato', STATEMENT, statementPage(string(STATEMENT_CURSOR)), (api) => api.ownStatement('', { from: '2000-01-01', to: '' }), { query: { from: '2000-01-01' }, expected: { next: STATEMENT_CURSOR } }),
  read('extrato sem conta', 'sessão de cliente sem conta', STATEMENT, problem(404, 'RESOURCE_NOT_FOUND'), (api) => api.ownStatement(''), { error: { code: 'RESOURCE_NOT_FOUND' } }),
  write('reconciliar turma consistente', 'sessão de facilitador com conta do cliente ativa', `${ws(WORKSPACE)}/reconciliations`, { status: 201, headers: json, body: { run: runBody(WORKSPACE, []), createdHolds: [] } },
    (api) => api.reconcile(WORKSPACE), { expected: { run: { consistent: true, divergences: [] }, createdHolds: [] } }),
  write('reconciliar turma com divergência já bloqueada', 'sessão de facilitador com turma de contas bloqueadas por integridade', `${ws(WS_HELD)}/reconciliations`, {
    status: 201, headers: json, body: { run: runBody(WS_HELD, eachLike(heldDivergence, 2)), createdHolds: [] },
  }, (api) => api.reconcile(WS_HELD), { expected: { run: { consistent: false, divergences: [{ type: 'BALANCE_MISMATCH' }, { type: 'BALANCE_MISMATCH' }] }, createdHolds: [] } }),
  write('reconciliar turma sem vínculo', 'sessão de facilitador sem vínculo', `${ws(WORKSPACE)}/reconciliations`, problem(404, 'RESOURCE_NOT_FOUND'), (api) => api.reconcile(WORKSPACE), { error: { code: 'RESOURCE_NOT_FOUND' } }),
  read('execuções de reconciliação', 'sessão de facilitador com turma de contas bloqueadas por integridade', `${ws(WS_HELD)}/reconciliations`, ok({ items: eachLike(runBody(WS_HELD, eachLike(heldDivergence, 2))), nextCursor: null }),
    (api) => api.reconciliations(WS_HELD, ''), { expected: { items: [{ consistent: false }], next: null } }),
  read('bloqueios de integridade ativos', 'sessão de facilitador com turma de contas bloqueadas por integridade', `${ws(WS_HELD)}/integrity-holds`, ok({ items: eachLike(holdBody, 2), nextCursor: null }),
    (api) => api.integrityHolds(WS_HELD, 'ACTIVE', ''), { query: { status: 'ACTIVE' }, expected: { items: [{ status: 'ACTIVE', scope: 'ACCOUNT' }, { status: 'ACTIVE' }], next: null } }),
  read('conta do cliente com bloqueio de integridade', 'sessão de facilitador com turma de contas bloqueadas por integridade', accountOf(WS_HELD, CUSTOMER_HELD), ok({
    workspaceId: WS_HELD, customerId: CUSTOMER_HELD, accountId: regex(`^${UUID}$`, '66666666-6666-4666-8666-666666666667'), status: 'ACTIVE', integrityHold: true, balance: money('50.07'), history: [],
  }), (api) => api.customerAccount(WS_HELD, CUSTOMER_HELD), { expected: { status: 'ACTIVE', integrityHold: true } }),
  write('crédito em conta com bloqueio de integridade', 'sessão de facilitador com turma de contas bloqueadas por integridade', `${accountOf(WS_HELD, CUSTOMER_HELD)}/educational-credits`, problem(409, 'INTEGRITY_HOLD'),
    (api) => api.creditCustomer(WS_HELD, CUSTOMER_HELD, '10.00', CREDIT_JUSTIFICATION, 'chave-contrato-integridade-1'), {
      body: { amount: '10.00', justification: CREDIT_JUSTIFICATION }, headers: keyed('chave-contrato-integridade-1'), error: { code: 'INTEGRITY_HOLD' },
    }),
  read('conta própria com bloqueio de integridade', 'sessão de cliente com bloqueio de integridade', ACCOUNT, ok({
    accountId: regex(`^${UUID}$`, '66666666-6666-4666-8666-666666666667'), status: 'ACTIVE', integrityHold: true, balance: money('50.07'), currency: 'BRL',
  }), (api) => api.ownAccount(), { expected: { integrityHold: true } }),
  confirmCase('confirmar PIX com bloqueio de integridade', 'sessão de cliente com bloqueio de integridade e chave de destinatário', '1.00', HELD_PAYMENT_KEY, {
    status: 201, headers: json, body: pixPaymentBody('REJECTED', 'INTEGRITY_HOLD', '1.00'),
  }, { expected: { replayed: false, payment: { status: 'REJECTED', rejectionReason: 'INTEGRITY_HOLD' } } }),
  requestCase('pedir autorização de PIX Automático', {}, 'chave-contrato-auto-1', { status: 201, headers: json, body: autoBody('RECEIVER', 'PENDING', null, null) }, {
    expected: { replayed: false, authorization: { role: 'RECEIVER', status: 'PENDING', approvedLimit: null, counterpart: { document: null } } },
  }),
  requestCase('pedir autorização para chave inexistente', { payerKey: 'ninguem@contrato.test' }, 'chave-contrato-auto-2', problem(404, 'PIX_KEY_NOT_FOUND'), { error: { code: 'PIX_KEY_NOT_FOUND' } }),
  requestCase('pedir autorização para a própria chave', { payerKeyType: 'CPF', payerKey: PAYEE_CPF }, 'chave-contrato-auto-3', problem(422, 'PIX_AUTOMATIC_SELF_AUTHORIZATION'), {
    error: { code: 'PIX_AUTOMATIC_SELF_AUTHORIZATION' },
  }),
  read('autorizações do recebedor', AUTO_STATE_ACTIVE_RECEIVER, `${AUTO}/authorizations`, ok({ items: eachLike(autoBody('RECEIVER', 'ACTIVE', 'PAYER', '15.00')), nextCursor: null }),
    (api) => api.pixAutomaticAuthorizations('', { role: 'RECEIVER', status: 'ACTIVE' }), { query: { role: 'RECEIVER', status: 'ACTIVE' }, expected: { items: [{ role: 'RECEIVER', status: 'ACTIVE', approvedLimit: '15.00' }], next: null } }),
  {
    ...read('autorização pendente vista pelo pagador', AUTO_STATE_PENDING_PAYER, `${AUTO}/authorizations/${AUTH_EXAMPLE}`, ok(autoBody('PAYER', 'PENDING', null, null)),
      (api) => api.pixAutomaticAuthorization(AUTH_EXAMPLE), { expected: { role: 'PAYER', status: 'PENDING', counterpart: { name: 'Pessoa Recebedora', document: '***.602.380-**' } } }),
    pathMatcher: autoPath(),
  },
  read('autorização inexistente ou alheia', AUTO_STATE_RECEIVER, `${AUTO}/authorizations/${AUTH_ABSENT}`, problem(404, 'RESOURCE_NOT_FOUND'), (api) => api.pixAutomaticAuthorization(AUTH_ABSENT), {
    error: { code: 'RESOURCE_NOT_FOUND' },
  }),
  {
    ...write('aprovar autorização', AUTO_STATE_PENDING_PAYER, `${AUTO}/authorizations/${AUTH_EXAMPLE}/approve`, ok(autoBody('PAYER', 'ACTIVE', 'PAYER', '15.00')),
      (api) => api.approvePixAutomaticAuthorization(AUTH_EXAMPLE, '15.00'), { body: { approvedLimit: '15.00' }, expected: { status: 'ACTIVE', approvedLimit: '15.00' } }),
    pathMatcher: autoPath('/approve'),
  },
  {
    ...write('aprovar com limite fora da faixa', AUTO_STATE_PENDING_PAYER, `${AUTO}/authorizations/${AUTH_EXAMPLE}/approve`, problem(422, 'PIX_AUTOMATIC_LIMIT_OUT_OF_RANGE'),
      (api) => api.approvePixAutomaticAuthorization(AUTH_EXAMPLE, '25.00'), { body: { approvedLimit: '25.00' }, error: { code: 'PIX_AUTOMATIC_LIMIT_OUT_OF_RANGE' } }),
    pathMatcher: autoPath('/approve'),
  },
  {
    ...write('rejeitar autorização', AUTO_STATE_PENDING_PAYER, `${AUTO}/authorizations/${AUTH_EXAMPLE}/reject`, ok(autoBody('PAYER', 'REJECTED', 'PAYER', null)),
      (api) => api.rejectPixAutomaticAuthorization(AUTH_EXAMPLE), { expected: { status: 'REJECTED' } }),
    pathMatcher: autoPath('/reject'),
  },
  {
    ...write('pagador cancela solicitação pendente', AUTO_STATE_PENDING_PAYER, `${AUTO}/authorizations/${AUTH_EXAMPLE}/cancel`, problem(409, 'INVALID_STATE_TRANSITION'),
      (api) => api.cancelPixAutomaticAuthorization(AUTH_EXAMPLE), { error: { code: 'INVALID_STATE_TRANSITION' } }),
    pathMatcher: autoPath('/cancel'),
  },
  {
    ...write('recebedor cancela autorização ativa', AUTO_STATE_ACTIVE_RECEIVER, `${AUTO}/authorizations/${AUTH_EXAMPLE}/cancel`, ok(autoBody('RECEIVER', 'CANCELLED', 'RECEIVER', '15.00')),
      (api) => api.cancelPixAutomaticAuthorization(AUTH_EXAMPLE), { expected: { status: 'CANCELLED', statusChangedBy: 'RECEIVER' } }),
    pathMatcher: autoPath('/cancel'),
  },
  {
    ...read('competências da autorização', AUTO_STATE_ACTIVE_RECEIVER, `${AUTO}/authorizations/${AUTH_EXAMPLE}/occurrences`, ok({ items: eachLike(occurrenceBody('10.00')), nextCursor: null }),
      (api) => api.pixAutomaticOccurrences(AUTH_EXAMPLE, ''), { expected: { items: [{ status: 'SCHEDULED', amount: '10.00', operationId: null }], next: null } }),
    pathMatcher: autoPath('/occurrences'),
  },
  {
    ...write('ajustar valor da competência', AUTO_STATE_ACTIVE_RECEIVER, `${AUTO}/occurrences/${OCC_EXAMPLE}/amount`, ok(occurrenceBody('12.00')),
      (api) => api.adjustPixAutomaticOccurrence(OCC_EXAMPLE, '12.00'), { method: 'PATCH', body: { amount: '12.00' }, expected: { amount: '12.00', status: 'SCHEDULED' } }),
    pathMatcher: fromProviderState(`${AUTO}/occurrences/\${occurrenceId}/amount`, `${AUTO}/occurrences/${OCC_EXAMPLE}/amount`),
  },
  {
    ...write('ajustar valor acima do limite', AUTO_STATE_ACTIVE_RECEIVER, `${AUTO}/occurrences/${OCC_EXAMPLE}/amount`, problem(422, 'PIX_AUTOMATIC_AMOUNT_ABOVE_LIMIT'),
      (api) => api.adjustPixAutomaticOccurrence(OCC_EXAMPLE, '16.00'), { method: 'PATCH', body: { amount: '16.00' }, error: { code: 'PIX_AUTOMATIC_AMOUNT_ABOVE_LIMIT' } }),
    pathMatcher: fromProviderState(`${AUTO}/occurrences/\${occurrenceId}/amount`, `${AUTO}/occurrences/${OCC_EXAMPLE}/amount`),
  },
  read('notificações do cliente', AUTO_STATE_NOTIFIED, NOTIFICATIONS, ok({ items: eachLike(notificationBody(false)), nextCursor: null }), (api) => api.notifications('', true), {
    query: { unread: 'true' }, expected: { items: [{ type: 'AUTHORIZATION_REQUESTED', readAt: null, amount: null }], next: null },
  }),
  read('contagem de não lidas', AUTO_STATE_NOTIFIED, `${NOTIFICATIONS}/unread-count`, ok({ unread: integer(1) }), (api) => api.unreadNotifications(), { expected: 1 }),
  {
    ...write('marcar notificação como lida', AUTO_STATE_NOTIFIED, `${NOTIFICATIONS}/${NOTIFICATION_EXAMPLE}/read`, ok(notificationBody(true)),
      (api) => api.readNotification(NOTIFICATION_EXAMPLE), { expected: { type: 'AUTHORIZATION_REQUESTED', authorizationId: AUTH_EXAMPLE } }),
    pathMatcher: fromProviderState(`${NOTIFICATIONS}/\${notificationId}/read`, `${NOTIFICATIONS}/${NOTIFICATION_EXAMPLE}/read`),
  },
  write('marcar notificação inexistente', AUTO_STATE_NOTIFIED, `${NOTIFICATIONS}/${NOTIFICATION_ABSENT}/read`, problem(404, 'RESOURCE_NOT_FOUND'), (api) => api.readNotification(NOTIFICATION_ABSENT), {
    error: { code: 'RESOURCE_NOT_FOUND' },
  }),
  write('marcar todas como lidas', AUTO_STATE_NOTIFIED, `${NOTIFICATIONS}/read-all`, ok({ updated: integer(1) }), (api) => api.readAllNotifications(), { expected: 1 }),
  read('processamento da turma', 'sessão de facilitador com turmas de processamento', `${ws(WS_SCHED_READ)}/scheduler`, ok(schedulerBody(false, false)), (api) => api.processingState(WS_SCHED_READ), {
    expected: { paused: false, changedAt: null, lastCycleAt: null, activeClaims: 0 },
  }),
  write('pausar processamento', 'sessão de facilitador com turmas de processamento', `${ws(WS_SCHED_PAUSE)}/scheduler/pause`, ok(schedulerBody(true, true)), (api) => api.pauseProcessing(WS_SCHED_PAUSE), {
    expected: { paused: true, activeClaims: 0 },
  }),
  write('retomar processamento', 'sessão de facilitador com turmas de processamento', `${ws(WS_SCHED_RESUME)}/scheduler/resume`, ok(schedulerBody(false, true)), (api) => api.resumeProcessing(WS_SCHED_RESUME), {
    expected: { paused: false, activeClaims: 0 },
  }),
  write('pedir varredura', 'sessão de facilitador com turmas de processamento', `${ws(WS_SCHED_RESCAN)}/scheduler/rescan`, ok({ generated: integer(0), due: integer(0), scheduled: integer(0) }), (api) => api.rescan(WS_SCHED_RESCAN), {
    expected: { generated: 0, due: 0, scheduled: 0 },
  }),
  read('competências vencidas da turma', FAC_STATE_SUSPENDED, FAC_OCC, ok({ items: eachLike(facilitatorOccurrenceBody(suspendedRecovery)), nextCursor: null }), (api) => api.workspaceOccurrences(WORKSPACE, 'DUE', ''), {
    query: { status: 'DUE' },
    expected: { next: null, items: [{ status: 'DUE', description: 'Assinatura de contrato', payerEmail: PAYER_EMAIL, receiverEmail: 'recebedor@contrato.test', recovery: { suspended: true } }] },
  }),
  {
    ...write('nova série para competência suspensa', FAC_STATE_SUSPENDED, `${FAC_OCC}/${OCC_EXAMPLE}/retry`,
      ok(facilitatorOccurrenceBody({ series: integer(2), attempts: 0, nextAttemptAt: null, suspended: false, suspensionReason: null })),
      (api) => api.retryOccurrence(WORKSPACE, OCC_EXAMPLE), { expected: { status: 'DUE', recovery: { series: 2, attempts: 0, suspended: false, suspensionReason: null } } }),
    pathMatcher: retryPath,
  },
  {
    ...write('nova série para competência não suspensa', FAC_STATE_SCHEDULED, `${FAC_OCC}/${OCC_EXAMPLE}/retry`, problem(409, 'INVALID_STATE_TRANSITION'),
      (api) => api.retryOccurrence(WORKSPACE, OCC_EXAMPLE), { error: { code: 'INVALID_STATE_TRANSITION' } }),
    pathMatcher: retryPath,
  },
];

/** Cliente da aplicação com o que o navegador faria: cookie anexado e token já obtido. */
function client(baseUrl: string, item: Case): Api {
  const send: typeof fetch = (input, init) => {
    if (String(input).endsWith('/auth/csrf') && item.path !== `${A}/auth/csrf`) {
      return Promise.resolve(Response.json({ csrfToken: item.token ?? TOKEN }));
    }
    return fetch(input, { ...init, headers: { ...(init?.headers as Record<string, string>), ...(item.cookie === undefined ? {} : { Cookie: item.cookie }) } });
  };
  return new Api(new Http({ baseUrl, fetch: send }));
}

describe('contrato da interface com a API', () => {
  it.each(CASES.map((item) => [item.name, item] as const))('%s', async (name, item) => {
    pact.addInteraction({
      states: [{ description: item.state }],
      uponReceiving: name,
      withRequest: {
        method: item.method, path: item.pathMatcher ?? item.path,
        ...(item.query === undefined ? {} : { query: item.query }),
        ...(item.headers === undefined ? {} : { headers: item.headers }),
        ...(item.body === undefined ? {} : { body: item.body }),
      },
      willRespondWith: item.response as never,
    });
    await pact.executeTest(async (server) => {
      const result = item.run(client(server.url, item));
      if (item.error !== undefined) {
        await expect(result).rejects.toMatchObject(item.error);
      } else if (item.expected === undefined || typeof item.expected !== 'object') {
        expect(await result).toBe(item.expected);
      } else {
        expect(await result).toMatchObject(item.expected as object);
      }
    });
  });

  it('token CSRF', async () => {
    pact.addInteraction({
      states: [{ description: 'sem sessão' }], uponReceiving: 'token do contexto pré-autenticado',
      withRequest: { method: 'GET', path: `${A}/auth/csrf` },
      willRespondWith: { status: 200, headers: json, body: { csrfToken: token } },
    });
    await pact.executeTest(async (server) => {
      const response = await fetch(`${server.url}${A}/auth/csrf`);
      expect(await response.json()).toEqual({ csrfToken: TOKEN });
    });
  });
});

