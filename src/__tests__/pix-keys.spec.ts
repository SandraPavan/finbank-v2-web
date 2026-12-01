import axe from 'axe-core';
import { describe, expect, it, vi } from 'vitest';
import { formatPixKey, takenTypes } from '../support/pix-key';
import { type Answer, problem, sessionBody, start, workspaceBody } from './support';

const CUSTOMER = { 'GET /auth/me': { body: sessionBody('CUSTOMER') } };
const ACCOUNT = 'GET /accounts/me';
const LIST = 'GET /pix/keys';
const CREATE = 'POST /pix/keys';
const PATH = '/inicio/chaves';
const KEY = /^[A-Za-z0-9_-]{22}$/;

const key = (id: string, type: string, value: string, extra: Record<string, unknown> = {}) => ({
  id, type, value, status: 'ACTIVE', createdAt: '2026-11-30T12:00:00.000Z', deletedAt: null, ...extra,
});
const CPF = key('k1', 'CPF', '52998224725');
const EMAIL = key('k2', 'EMAIL', 'ana@example.test');
const PHONE = key('k3', 'PHONE', '+5511987654321');
const RANDOM = key('k4', 'RANDOM', '3f2a6c1e-8b4d-4e2f-9a7c-1d2e3f4a5b6c');
const list = (...items: unknown[]): Answer => ({ body: { items } });
const ownAccount = (status = 'ACTIVE'): Answer => ({ body: { accountId: 'a1', status, integrityHold: false, balance: '0.00', currency: 'BRL' } });
const created = (item: unknown, replayed = false): Answer => ({ status: replayed ? 200 : 201, body: item });
const deleted = (item: Record<string, unknown>): Answer => ({ body: { ...item, status: 'DELETED', deletedAt: '2026-11-30T13:00:00.000Z' } });
const routes = (extra: Record<string, Answer | Answer[]> = {}) => ({ ...CUSTOMER, [ACCOUNT]: ownAccount(), [LIST]: list(), ...extra });

async function axeClean(): Promise<void> {
  const result = await axe.run(document.body, { rules: { 'color-contrast': { enabled: false } } });
  expect(result.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
}

type Screen = Awaited<ReturnType<typeof start>>;
const creates = (s: Screen) => s.calls.filter((c) => `${c.method} ${c.path}` === CREATE);

async function choose(s: Screen, type: string): Promise<void> {
  const radio = s.find<HTMLInputElement>(`pix-key-type-${type}`);
  if (radio === null) {
    throw new Error(`tipo ausente: ${type}`);
  }
  radio.click();
  await s.submit();
}

describe('formatação', () => {
  it('CPF e celular formatados; e-mail e aleatória como vêm; fora do formato aparece cru', () => {
    expect(formatPixKey('CPF', '52998224725')).toBe('529.982.247-25');
    expect(formatPixKey('PHONE', '+5511987654321')).toBe('+55 11 98765-4321');
    expect(formatPixKey('EMAIL', 'ana@example.test')).toBe('ana@example.test');
    expect(formatPixKey('RANDOM', RANDOM.value)).toBe(RANDOM.value);
    expect(formatPixKey('CPF', '<b>1</b>')).toBe('<b>1</b>');
  });

  it('tipos únicos já cadastrados; a aleatória pode repetir', () => {
    const keys = [CPF, RANDOM].map((k) => ({ ...k, status: 'ACTIVE' as const, type: k.type as 'CPF' | 'RANDOM' }));
    expect([...takenTypes(keys)]).toEqual(['CPF']);
  });
});

describe('página de chaves', () => {
  it('a área do cliente leva à página; lista em ordem, contagem e link de volta', async () => {
    const s = await start('/inicio', routes({ 'GET /accounts/me/statement': { body: { accountId: 'a1', items: [], nextCursor: null } }, [LIST]: list(CPF, PHONE, EMAIL) }));
    expect(s.find('pix-keys-link')?.getAttribute('href')).toBe(PATH);
    await s.click('pix-keys-link');
    expect(s.path()).toBe(PATH);
    expect(document.activeElement?.textContent).toBe('Chaves PIX');
    expect(s.all('pix-key-text').map((e) => e.textContent?.replace(/\s+/g, ' ').trim())).toEqual([
      'CPF: 529.982.247-25', 'Celular: +55 11 98765-4321', 'E-mail: ana@example.test',
    ]);
    expect(s.find('pix-key-count')?.textContent).toBe('3 de 5 chaves');
    expect(s.find('back-to-account')?.getAttribute('href')).toBe('/inicio');
    await axeClean();
  });

  it('lista vazia com mensagem própria; valores nunca viram HTML', async () => {
    const s = await start(PATH, routes());
    expect(s.find('pix-keys-empty')?.textContent).toBe('Você ainda não tem chaves PIX.');
    expect(s.find('pix-key-count')?.textContent).toBe('0 de 5 chaves');
    await axeClean();
    s.host.remove();
    const hostile = await start(PATH, routes({ [LIST]: list(key('k9', 'EMAIL', '<img src=x onerror=alert(1)>@example.test')) }));
    expect(hostile.host.querySelector('img')).toBeNull();
    expect(hostile.text()).toContain('<img src=x onerror=alert(1)>@example.test');
  });

  it('resposta fora do contrato (tipo desconhecido ou chave excluída na lista) não vira dado', async () => {
    for (const item of [key('k8', 'EVP', 'qualquer'), { ...CPF, status: 'DELETED', deletedAt: '2026-11-30T13:00:00.000Z' }]) {
      const s = await start(PATH, routes({ [LIST]: list(item) }));
      expect(s.find('pix-key')).toBeNull();
      expect(s.text()).toContain('Algo deu errado.');
      s.host.remove();
    }
  });

  it('cliente sem conta: aviso, sem lista nem cadastro', async () => {
    const s = await start(PATH, routes({ [ACCOUNT]: problem(404, 'RESOURCE_NOT_FOUND') }));
    expect(s.find('no-account')?.textContent).toBe('Você ainda não tem conta nesta turma.');
    expect(s.find('pix-key-form')).toBeNull();
    expect(s.calls.some((c) => c.path === '/pix/keys')).toBe(false);
  });

  it('facilitador não abre a página de chaves do cliente', async () => {
    const s = await start(PATH, { 'GET /auth/me': { body: sessionBody('FACILITATOR') } });
    expect(s.text()).toContain('Você não tem acesso a esta página.');
    expect(s.find('pix-key-form')).toBeNull();
    expect(s.calls.some((c) => c.path === '/pix/keys')).toBe(false);
  });
});

describe('cadastro', () => {
  it('confirma o tipo, envia só { type } com chave de idempotência, recarrega pela API e anuncia o valor', async () => {
    const s = await start(PATH, routes({ [LIST]: [list(), list(CPF)], [CREATE]: created(CPF) }));
    await choose(s, 'CPF');
    expect(s.find('confirm-question')?.textContent).toBe('Cadastrar uma chave CPF? O valor vem do seu cadastro.');
    expect(creates(s)).toHaveLength(0);
    await s.click('confirm');
    expect(creates(s)).toHaveLength(1);
    expect(creates(s)[0]?.body).toEqual({ type: 'CPF' });
    expect(creates(s)[0]?.idempotencyKey).toMatch(KEY);
    expect(s.find('pix-key-notice')?.textContent).toBe('Chave CPF cadastrada: 529.982.247-25.');
    expect(s.find<HTMLInputElement>('pix-key-type-CPF')?.disabled).toBe(true);
    expect(s.text()).toContain('(CPF já cadastrado)');
    await axeClean();
  });

  it('aleatória: confirmação diz que o banco gera o valor', async () => {
    const s = await start(PATH, routes());
    await choose(s, 'RANDOM');
    expect(s.find('confirm-question')?.textContent).toBe('Cadastrar uma chave aleatória? O valor será gerado pelo banco.');
    await s.click('cancel');
    expect(creates(s)).toHaveLength(0);
  });

  it('com cinco chaves o cadastro dá lugar ao aviso de limite', async () => {
    const s = await start(PATH, routes({ [LIST]: list(CPF, PHONE, EMAIL, RANDOM, key('k5', 'RANDOM', '4a2a6c1e-8b4d-4e2f-9a7c-1d2e3f4a5b6c')) }));
    expect(s.find('pix-key-form')).toBeNull();
    expect(s.find('pix-keys-full')?.textContent).toBe('Você já tem 5 chaves. Exclua uma para cadastrar outra.');
    expect(s.find('pix-key-count')?.textContent).toBe('5 de 5 chaves');
  });

  it('falha de rede repete a mesma chave; a repetição (200) é avisada sem nada feito de novo', async () => {
    const s = await start(PATH, routes({ [LIST]: [list(), list(RANDOM)], [CREATE]: ['network', created(RANDOM, true)] }));
    await choose(s, 'RANDOM');
    await s.click('confirm');
    expect(s.find('pix-key-notice')?.textContent).toBe('');
    await s.submit();
    await s.click('confirm');
    const [first, second] = creates(s);
    expect(second?.idempotencyKey).toBe(first?.idempotencyKey);
    expect(s.find('pix-key-notice')?.textContent).toBe('Esta chave já tinha sido cadastrada; nada foi feito de novo.');
  });

  it('trocar o tipo, concluir ou receber conflito gera chave nova', async () => {
    const s = await start(PATH, routes({ [CREATE]: ['network', problem(409, 'IDEMPOTENCY_CONFLICT'), created(EMAIL)], [LIST]: list() }));
    await choose(s, 'EMAIL');
    await s.click('confirm');
    await choose(s, 'RANDOM');
    await s.click('confirm');
    expect(s.text()).toContain('Os dados mudaram desde a última tentativa. Confira e envie de novo.');
    await choose(s, 'RANDOM');
    await s.click('confirm');
    const keys = creates(s).map((c) => c.idempotencyKey);
    expect(new Set(keys).size).toBe(3);
  });

  it('confirmar duas vezes envia uma requisição', async () => {
    const s = await start(PATH, routes({ [CREATE]: created(EMAIL) }));
    await choose(s, 'EMAIL');
    const button = s.find('confirm');
    button?.click();
    button?.click();
    await vi.waitFor(() => expect(s.find('pix-key-notice')?.textContent).not.toBe(''));
    expect(creates(s)).toHaveLength(1);
  });

  it.each<[string, Answer, string]>([
    ['CPF indisponível', problem(422, 'PIX_KEY_DATA_UNAVAILABLE'), 'Seu cadastro não tem CPF válido para chave PIX. CPF e celular vêm da solicitação de abertura aprovada; telefone fixo não pode ser chave.'],
    ['já registrada', problem(409, 'PIX_KEY_ALREADY_REGISTERED'), 'Esta chave já está cadastrada e ativa nesta turma.'],
    ['limite', problem(422, 'PIX_KEY_LIMIT_EXCEEDED'), 'Você atingiu o limite de 5 chaves ativas.'],
    ['turma arquivada', problem(409, 'WORKSPACE_ARCHIVED'), 'Esta turma está arquivada: só consulta.'],
    ['falha inesperada', problem(500, 'INTERNAL_ERROR'), 'Algo deu errado. Código para suporte: corr-12345678'],
  ])('%s: texto próprio, sem eco de valores', async (_label, answer, message) => {
    const s = await start(PATH, routes({ [CREATE]: answer }));
    await choose(s, 'CPF');
    await s.click('confirm');
    expect(s.text()).toContain(message);
    expect(s.text()).not.toContain('52998224725');
    await axeClean();
  });

  it('celular indisponível menciona o celular', async () => {
    const s = await start(PATH, routes({ [CREATE]: problem(422, 'PIX_KEY_DATA_UNAVAILABLE') }));
    await choose(s, 'PHONE');
    await s.click('confirm');
    expect(s.text()).toContain('Seu cadastro não tem celular válido para chave PIX.');
  });
});

describe('conta bloqueada (consulta e exclui; não cadastra)', () => {
  it('aviso, sem cadastro, com exclusão', async () => {
    const s = await start(PATH, routes({ [ACCOUNT]: ownAccount('BLOCKED'), [LIST]: list(EMAIL) }));
    expect(s.find('pix-keys-blocked')?.textContent).toBe('Sua conta está bloqueada: você pode consultar e excluir chaves, mas não cadastrar novas.');
    expect(s.find('pix-key-form')).toBeNull();
    expect(s.find('pix-key-delete')).not.toBeNull();
    await axeClean();
  });

  it('o 409 recebido mesmo assim é mostrado e a tela se atualiza', async () => {
    const s = await start(PATH, routes({ [ACCOUNT]: [ownAccount(), ownAccount('BLOCKED')], [CREATE]: problem(409, 'ACCOUNT_BLOCKED') }));
    await choose(s, 'EMAIL');
    await s.click('confirm');
    expect(s.text()).toContain('Sua conta está bloqueada: você pode consultar e excluir chaves, mas não cadastrar novas.');
    expect(s.find('pix-key-form')).toBeNull();
  });
});

describe('exclusão', () => {
  it('confirma tipo e valor, exclui e recarrega; nome acessível com o tipo', async () => {
    const s = await start(PATH, routes({ [LIST]: [list(CPF), list()], 'DELETE /pix/keys/k1': deleted(CPF) }));
    expect(s.find('pix-key-delete')?.getAttribute('aria-label')).toBe('Excluir chave CPF');
    await s.click('pix-key-delete');
    expect(s.find('confirm-question')?.textContent).toBe('Excluir a chave CPF 529.982.247-25? Ela deixará de receber transferências.');
    await s.click('confirm');
    expect(s.calls.filter((c) => c.method === 'DELETE')).toHaveLength(1);
    expect(s.find('pix-key-notice')?.textContent).toBe('Chave excluída.');
    expect(s.find('pix-keys-empty')).not.toBeNull();
  });

  it('chave que não existe mais: aviso e lista atualizada', async () => {
    const s = await start(PATH, routes({ [LIST]: [list(CPF), list()], 'DELETE /pix/keys/k1': problem(404, 'RESOURCE_NOT_FOUND') }));
    await s.click('pix-key-delete');
    await s.click('confirm');
    expect(s.text()).toContain('Esta chave não existe mais. A lista foi atualizada.');
    expect(s.find('pix-keys-empty')).not.toBeNull();
  });
});

describe('sigilo', () => {
  it('valores e chaves de idempotência fora de URL, armazenamento, título e console', async () => {
    const spies = (['log', 'error', 'warn', 'info', 'debug'] as const).map((m) => vi.spyOn(console, m));
    try {
      const s = await start(PATH, routes({ [LIST]: [list(), list(CPF)], [CREATE]: created(CPF), 'DELETE /pix/keys/k1': deleted(CPF) }));
      await choose(s, 'CPF');
      await s.click('confirm');
      await s.click('pix-key-delete');
      await s.click('confirm');
      const key = creates(s)[0]?.idempotencyKey ?? '-';
      const traces = [window.location.href, JSON.stringify(window.history.state), document.title, JSON.stringify({ ...localStorage }), JSON.stringify({ ...sessionStorage }), document.cookie, JSON.stringify(spies.flatMap((spy) => spy.mock.calls))].join('|');
      for (const value of ['52998224725', '529.982.247-25', key]) {
        expect(traces).not.toContain(value);
      }
    } finally {
      spies.forEach((spy) => spy.mockRestore());
    }
  });
});

describe('seção do facilitador', () => {
  const FAC = { 'GET /auth/me': { body: sessionBody('FACILITATOR') }, 'GET /facilitator/workspaces/w1': { body: workspaceBody() } };
  const C = '/facilitator/workspaces/w1/customers/c1';
  const base = {
    ...FAC,
    [`GET ${C}/account`]: { body: { workspaceId: 'w1', customerId: 'c1', accountId: 'a1', status: 'ACTIVE', integrityHold: false, balance: '0.00', history: [] } },
    [`GET ${C}/account/statement`]: { body: { accountId: 'a1', items: [], nextCursor: null } },
  };

  it('chaves ativas no mesmo formato, sem ações', async () => {
    const s = await start('/facilitador/workspaces/w1/clientes/c1', { ...base, [`GET ${C}/pix-keys`]: { body: { customerId: 'c1', items: [CPF, PHONE] } } });
    const section = s.find('customer-pix-keys');
    expect([...(section?.querySelectorAll('[data-testid="pix-key-text"]') ?? [])].map((e) => e.textContent?.replace(/\s+/g, ' ').trim())).toEqual([
      'CPF: 529.982.247-25', 'Celular: +55 11 98765-4321',
    ]);
    expect(section?.querySelector('button')).toBeNull();
    await axeClean();
  });

  it('vazia com mensagem própria; falha fica na seção e não esconde a conta', async () => {
    const empty = await start('/facilitador/workspaces/w1/clientes/c1', { ...base, [`GET ${C}/pix-keys`]: { body: { customerId: 'c1', items: [] } } });
    expect(empty.find('customer-pix-keys-empty')?.textContent).toBe('Este cliente não tem chaves PIX ativas.');
    const failing = await start('/facilitador/workspaces/w1/clientes/c1', { ...base, [`GET ${C}/pix-keys`]: problem(503, 'TEMPORARY_UNAVAILABLE') });
    expect(failing.find('customer-pix-keys')?.textContent).toContain('Serviço indisponível no momento.');
    expect(failing.find('balance')).not.toBeNull();
  });

  it('resposta de outro cliente é recusada como fora do contrato', async () => {
    const s = await start('/facilitador/workspaces/w1/clientes/c1', { ...base, [`GET ${C}/pix-keys`]: { body: { customerId: 'c2', items: [CPF] } } });
    expect(s.find('customer-pix-keys')?.querySelector('[data-testid="pix-key"]')).toBeNull();
    expect(s.find('customer-pix-keys')?.textContent).toContain('Algo deu errado.');
  });
});
