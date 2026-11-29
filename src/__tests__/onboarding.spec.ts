import axe from 'axe-core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { type Answer, problem, start } from './support';

const ANON = { 'GET /auth/me': problem(401, 'AUTH_SESSION_REQUIRED') };
const SUBMIT = 'POST /onboarding/requests';
const STATUS = 'POST /onboarding/requests/status';
const PASSWORD = 'senha de teste longa';
const CREDENTIAL = 'ABCD-EFGH-JKMN-PQRS-TVWX';
const FILLED = {
  name: 'Ana Souza', cpf: '529.982.247-25', 'birth-date': '2000-01-31', email: 'ana@example.test', phone: '(11) 98765-4321',
  password: PASSWORD, 'repeat-password': PASSWORD,
};
const APPROVED = { status: 201, body: { requestId: 'r1', status: 'APPROVED' } } satisfies Answer;
const PENDING = {
  status: 201,
  body: { requestId: '44444444-4444-4444-8444-444444444444', status: 'PENDING', statusCredential: CREDENTIAL, statusCredentialExpiresAt: '2026-11-30T12:00:00.000Z' },
} satisfies Answer;
const withFields = (status: number, code: string, fields: string[]): Answer => ({
  status, body: { code, correlationId: 'corr-12345678', errors: fields.map((field) => ({ field })) },
});

async function axeClean(): Promise<void> {
  const result = await axe.run(document.body, { rules: { 'color-contrast': { enabled: false } } });
  expect(result.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('login da turma', () => {
  it('leva à abertura e ao acompanhamento da mesma turma', async () => {
    const s = await start('/t/turma-a', ANON);
    expect(s.find<HTMLAnchorElement>('onboarding-link')?.getAttribute('href')).toBe('/t/turma-a/abrir-conta');
    expect(s.find<HTMLAnchorElement>('status-link')?.getAttribute('href')).toBe('/t/turma-a/solicitacao');
  });

  it.each(['/t/X/abrir-conta', '/t/X/solicitacao'])('turma malformada em %s não chama a API', async (path) => {
    const s = await start(path, ANON);
    expect(s.find('problem')?.textContent).toContain('Use de 3 a 40');
    expect(s.find('submit')).toBeNull();
    expect(s.calls.filter((c) => c.path !== '/auth/me')).toEqual([]);
  });
});

describe('abertura de conta', () => {
  it('envia os campos com a turma do endereço, sem o código vazio, e limpa as senhas', async () => {
    const s = await start('/t/turma-a/abrir-conta', { ...ANON, [SUBMIT]: APPROVED });
    await axeClean();
    await s.fill(FILLED);
    await s.submit();
    expect(s.calls.at(-1)).toMatchObject({
      method: 'POST', path: '/onboarding/requests',
      body: { alias: 'turma-a', name: 'Ana Souza', cpf: '529.982.247-25', birthDate: '2000-01-31', email: 'ana@example.test', phone: '(11) 98765-4321', password: PASSWORD },
    });
    expect(s.calls.at(-1)?.body).not.toHaveProperty('enrollmentCode');
    expect(s.find('onboarding-approved')?.textContent).toContain('Entre com seu e-mail');
    expect(s.find<HTMLAnchorElement>('login-link')?.getAttribute('href')).toBe('/t/turma-a');
    expect(document.activeElement?.textContent).toBe('Conta aberta');
    expect(s.session.state.status).toBe('anonymous');
    expect(s.text()).not.toContain(PASSWORD);
    await axeClean();
  });

  it('código de inscrição vai quando preenchido', async () => {
    const s = await start('/t/turma-a/abrir-conta', { ...ANON, [SUBMIT]: APPROVED });
    await s.fill({ ...FILLED, 'enrollment-code': 'abcd-1234' });
    await s.submit();
    expect(s.calls.at(-1)?.body).toMatchObject({ enrollmentCode: 'abcd-1234' });
  });

  it('confere obrigatórios, CPF, tamanho e repetição da senha antes de enviar, com foco no primeiro erro', async () => {
    const s = await start('/t/turma-a/abrir-conta', { ...ANON, [SUBMIT]: APPROVED });
    await s.submit();
    expect(s.find('error-name')?.textContent).toBe('Preencha este campo.');
    expect(s.find('error-enrollment-code')).toBeNull();
    expect(document.activeElement).toBe(s.find('field-name'));
    await s.fill({ ...FILLED, cpf: '123', password: 'curta', 'repeat-password': 'curta' });
    await s.submit();
    expect([s.find('error-cpf')?.textContent, s.find('error-password')?.textContent]).toEqual(['CPF inválido.', 'A senha deve ter de 12 a 128 caracteres.']);
    expect(document.activeElement).toBe(s.find('field-cpf'));
    await s.fill({ ...FILLED, 'repeat-password': 'outra senha bem longa' });
    await s.submit();
    expect(s.find('error-repeat-password')?.textContent).toBe('As senhas não coincidem.');
    expect([s.value('password'), s.value('repeat-password')]).toEqual(['', '']);
    expect(s.calls.filter((c) => c.method === 'POST')).toEqual([]);
    await axeClean();
  });

  it('400 mostra a recusa nos campos indicados pela API, sem eco, com foco no primeiro', async () => {
    const s = await start('/t/turma-a/abrir-conta', { ...ANON, [SUBMIT]: withFields(400, 'VALIDATION_ERROR', ['phone', 'birthDate', 'desconhecido']) });
    await s.fill(FILLED);
    await s.submit();
    expect(s.find('error-birth-date')?.textContent).toBe('Informe uma data válida.');
    expect(s.find('error-phone')?.textContent).toBe('Informe DDD e número, com 10 ou 11 dígitos.');
    expect(s.find('problem')?.textContent).toContain('Confira os campos destacados.');
    expect(document.activeElement).toBe(s.find('field-birth-date'));
    expect(s.find('problem')?.textContent).not.toContain('98765');
    await axeClean();
  });

  it.each([
    ['cpf', 'error-cpf', 'com este CPF nesta turma'],
    ['email', 'error-email', 'com este e-mail nesta turma'],
  ])('%s repetido aparece no campo', async (field, id, message) => {
    const s = await start('/t/turma-a/abrir-conta', { ...ANON, [SUBMIT]: withFields(409, 'ONBOARDING_DUPLICATE', [field]) });
    await s.fill(FILLED);
    await s.submit();
    expect(s.find(id)?.textContent).toContain(message);
    expect(s.find('problem')).toBeNull();
  });

  it.each<[string, Answer, string, string]>([
    ['turma desconhecida', problem(404, 'RESOURCE_NOT_FOUND'), 'problem', 'Turma não encontrada. Confira o código.'],
    ['turma arquivada', problem(409, 'WORKSPACE_ARCHIVED'), 'problem', 'Esta turma não aceita novas contas.'],
    ['menor de idade', problem(422, 'ONBOARDING_UNDERAGE'), 'problem', 'É preciso ter 18 anos completos na data do ambiente.'],
    ['código exigido', problem(422, 'ENROLLMENT_CODE_REQUIRED'), 'error-enrollment-code', 'Informe o código de inscrição passado pelo facilitador.'],
    ['código inválido', problem(422, 'ENROLLMENT_CODE_INVALID'), 'error-enrollment-code', 'Código de inscrição inválido.'],
    ['muitas tentativas', problem(429, 'RATE_LIMIT_EXCEEDED', { 'Retry-After': '30' }), 'problem', 'Muitas tentativas. Tente novamente em 30 segundos.'],
    ['CSRF', problem(403, 'CSRF_VALIDATION_FAILED'), 'problem', 'Sua sessão mudou em outra aba.'],
    ['API fora', 'network', 'problem', 'Serviço indisponível'],
    ['falha inesperada', problem(500, 'INTERNAL_ERROR'), 'problem', 'Código para suporte: corr-12345678'],
    ['HTML no código', { status: 400, body: { code: '<b>x</b>' } }, 'problem', 'Algo deu errado.'],
  ])('%s', async (_label, answer, id, message) => {
    const s = await start('/t/turma-a/abrir-conta', { ...ANON, [SUBMIT]: answer });
    await s.fill(FILLED);
    await s.submit();
    expect(s.find(id)?.textContent).toContain(message);
    expect(s.host.querySelector('b')).toBeNull();
    expect(s.calls.filter((c) => c.path === '/onboarding/requests')).toHaveLength(1);
    expect(s.value('password')).toBe('');
  });

  it('cliques repetidos enviam uma vez', async () => {
    const s = await start('/t/turma-a/abrir-conta', { ...ANON, [SUBMIT]: APPROVED });
    await s.fill(FILLED);
    const form = s.host.querySelector('form');
    form?.dispatchEvent(new Event('submit', { cancelable: true }));
    form?.dispatchEvent(new Event('submit', { cancelable: true }));
    await s.submit();
    expect(s.calls.filter((c) => c.path === '/onboarding/requests')).toHaveLength(1);
  });

  it('pendente mostra número e credencial uma vez, copia, e eles somem ao sair da tela', async () => {
    const writeText = vi.fn(() => Promise.resolve());
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
    const s = await start('/t/turma-a/abrir-conta', { ...ANON, [SUBMIT]: PENDING });
    await s.fill(FILLED);
    await s.submit();
    expect(s.find('request-id')?.textContent).toBe(PENDING.body.requestId);
    expect(s.find('status-credential')?.textContent).toBe(CREDENTIAL);
    expect(s.find('credential-expiry')?.textContent).toMatch(/Vale até \d{2}\/\d{2}\/\d{4}/);
    expect(document.activeElement?.textContent).toBe('Solicitação recebida');
    expect(document.title).not.toContain(CREDENTIAL);
    await axeClean();
    await s.click('copy');
    expect(writeText).toHaveBeenCalledWith(`Número da solicitação: ${PENDING.body.requestId}\nCredencial de consulta: ${CREDENTIAL}`);
    expect(s.find('copy')?.textContent).toBe('Copiado');
    expect(s.find<HTMLAnchorElement>('status-link')?.getAttribute('href')).toBe('/t/turma-a/solicitacao');
    await s.click('status-link');
    expect(s.path()).toBe('/t/turma-a/solicitacao');
    expect(s.text()).not.toContain(CREDENTIAL);
    expect(s.value('request-id')).toBe('');
    await s.router.back();
    await s.router.isReady();
    await new Promise((r) => setTimeout(r, 0));
    expect(s.text()).not.toContain(CREDENTIAL);
  });
});

describe('acompanhar solicitação', () => {
  it.each([
    ['PENDING', 'Em análise.', false],
    ['APPROVED', 'Aprovada: você já pode entrar.', true],
    ['REJECTED', 'Não aprovada. Procure o facilitador.', false],
  ] as const)('%s', async (status, message, enter) => {
    const s = await start('/t/turma-a/solicitacao', { ...ANON, [STATUS]: { body: { requestId: 'r1', status } } });
    await axeClean();
    await s.fill({ 'request-id': ' r1 ', 'status-credential': CREDENTIAL });
    await s.submit();
    expect(s.calls.at(-1)).toMatchObject({ path: '/onboarding/requests/status', body: { requestId: 'r1', credential: CREDENTIAL } });
    expect(s.find('onboarding-status')?.textContent).toBe(message);
    expect(s.find('enter-link') !== null).toBe(enter);
    expect(s.value('status-credential')).toBe('');
    await axeClean();
  });

  it.each<[string, Answer]>([
    ['não encontrada', problem(404, 'RESOURCE_NOT_FOUND')],
    ['malformada', problem(400, 'VALIDATION_ERROR')],
  ])('credencial %s: a mesma recusa, com foco na credencial', async (_label, answer) => {
    const s = await start('/t/turma-a/solicitacao', { ...ANON, [STATUS]: answer });
    await s.fill({ 'request-id': 'r1', 'status-credential': 'ERRADA' });
    await s.submit();
    expect(s.find('problem')?.textContent).toContain('Solicitação não encontrada ou credencial vencida.');
    expect(document.activeElement).toBe(s.find('field-status-credential'));
    expect(s.find('onboarding-status')).toBeNull();
  });

  it('campos vazios não chamam a API', async () => {
    const s = await start('/t/turma-a/solicitacao', ANON);
    await s.submit();
    expect([s.find('error-request-id')?.textContent, s.find('error-status-credential')?.textContent]).toEqual(['Preencha este campo.', 'Preencha este campo.']);
    expect(s.calls.filter((c) => c.method === 'POST')).toEqual([]);
  });
});
