import { flushPromises } from '@vue/test-utils';
import axe from 'axe-core';
import { describe, expect, it } from 'vitest';
import { type Answer, problem, sessionBody, start, workspaceBody } from './support';

const FACILITATOR = { 'GET /auth/me': { body: sessionBody('FACILITATOR') } };
const BASE = '/facilitator/workspaces/w1/onboarding-requests';
const PATH = '/facilitador/workspaces/w1/solicitacoes';
const request = (n: number, extra: Record<string, unknown> = {}) => ({
  requestId: `r${n}`, status: 'PENDING', name: `Pessoa ${n}`, email: `p${n}@example.test`, businessDate: '2030-06-15',
  createdAt: '2026-11-29T12:00:00.000Z', decidedAt: null, ...extra,
});
const page = (items: unknown[], nextOffset: number | null = null): Answer => ({ body: { items, nextOffset } });
const routes = (extra: Record<string, Answer | Answer[]> = {}) => ({ ...FACILITATOR, 'GET /facilitator/workspaces/w1': { body: workspaceBody() }, ...extra });

async function axeClean(): Promise<void> {
  const result = await axe.run(document.body, { rules: { 'color-contrast': { enabled: false } } });
  expect(result.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
}

async function filterBy(s: Awaited<ReturnType<typeof start>>, value: string): Promise<void> {
  const select = s.find<HTMLSelectElement>('request-filter');
  if (select === null) {
    throw new Error('filtro ausente');
  }
  select.value = value;
  select.dispatchEvent(new Event('change'));
  await flushPromises();
}

describe('solicitações', () => {
  it('lista pendentes por padrão, com colunas, sem CPF nem telefone', async () => {
    // Campos que o contrato não traz: mesmo se viessem, não seriam mostrados.
    const leaked = { ...request(1), cpf: '52998224725', phone: '11987654321' };
    const s = await start(PATH, routes({ [`GET ${BASE}?status=PENDING&offset=0`]: page([leaked]) }));
    expect(s.find<HTMLSelectElement>('request-filter')?.value).toBe('PENDING');
    expect(s.find('request-name')?.textContent).toBe('Pessoa 1');
    expect(s.find('request-email')?.textContent).toBe('p1@example.test');
    expect(s.find('request-status')?.textContent).toBe('Pendente');
    expect(s.text()).toContain('15/06/2030');
    expect(s.text()).not.toMatch(/52998224725|529\.982|11987654321|98765/);
    await axeClean();
  });

  it('filtro muda o parâmetro e recomeça; "Todas" não envia estado; vazio tem mensagem', async () => {
    const s = await start(PATH, routes({
      [`GET ${BASE}?status=PENDING&offset=0`]: page([request(1)]),
      [`GET ${BASE}?status=REJECTED&offset=0`]: page([]),
      [`GET ${BASE}?offset=0`]: page([request(1), request(2, { status: 'APPROVED', decidedAt: '2026-11-29T13:00:00.000Z' })]),
    }));
    await filterBy(s, 'REJECTED');
    expect(s.find('requests-empty')?.textContent).toBe('Nenhuma solicitação.');
    await filterBy(s, 'ALL');
    expect(s.all('request')).toHaveLength(2);
    expect(s.all('request-status').map((e) => e.textContent)).toEqual(['Pendente', 'Aprovada']);
    expect(s.all('approve')).toHaveLength(1);
    expect(s.calls.filter((c) => c.path.startsWith(BASE)).map((c) => c.path)).toEqual([
      `${BASE}?status=PENDING&offset=0`, `${BASE}?status=REJECTED&offset=0`, `${BASE}?offset=0`,
    ]);
  });

  it('"Carregar mais" segue o deslocamento devolvido', async () => {
    const s = await start(PATH, routes({
      [`GET ${BASE}?status=PENDING&offset=0`]: page([request(1)], 1),
      [`GET ${BASE}?status=PENDING&offset=1`]: page([request(2)]),
    }));
    await s.click('load-more');
    expect(s.all('request')).toHaveLength(2);
    expect(s.find('load-more')).toBeNull();
  });

  it.each([
    ['approve', 'Aprovar Pessoa 1 (p1@example.test)? A conta é aberta agora.', 'APPROVED', 'Aprovada'],
    ['reject', 'Rejeitar Pessoa 1 (p1@example.test)? O CPF e o e-mail ficam livres para outro pedido.', 'REJECTED', 'Rejeitada'],
  ] as const)('%s confirma, envia uma vez e atualiza a linha', async (decision, question, status, shown) => {
    const s = await start(PATH, routes({
      [`GET ${BASE}?status=PENDING&offset=0`]: page([request(1)]),
      [`POST ${BASE}/r1/${decision}`]: { body: { workspaceId: 'w1', requestId: 'r1', status } },
    }));
    await s.click(decision);
    expect(s.find('confirm-question')?.textContent).toBe(question);
    expect(s.calls.some((c) => c.method === 'POST' && c.path.endsWith(decision))).toBe(false);
    await axeClean();
    const button = s.find('confirm');
    button?.click();
    button?.click();
    await flushPromises();
    expect(s.calls.filter((c) => c.method === 'POST' && c.path === `${BASE}/r1/${decision}`)).toHaveLength(1);
    expect(s.find('request-status')?.textContent).toBe(shown);
    expect(s.find('approve')).toBeNull();
    expect(s.find('dialog')).toBeNull();
  });

  it('cancelar não envia', async () => {
    const s = await start(PATH, routes({ [`GET ${BASE}?status=PENDING&offset=0`]: page([request(1)]) }));
    await s.click('reject');
    await s.click('cancel');
    expect(s.calls.some((c) => c.method === 'POST' && c.path.includes('/r1/'))).toBe(false);
  });

  it('já decidida: avisa e recomeça a lista', async () => {
    const s = await start(PATH, routes({
      [`GET ${BASE}?status=PENDING&offset=0`]: [page([request(1)]), page([])],
      [`POST ${BASE}/r1/approve`]: problem(409, 'ONBOARDING_ALREADY_DECIDED'),
    }));
    await s.click('approve');
    await s.click('confirm');
    expect(s.find('problem')?.textContent).toContain('Esta solicitação já foi decidida. A lista foi atualizada.');
    expect(s.find('requests-empty')).not.toBeNull();
    expect(s.calls.filter((c) => c.path === `${BASE}?status=PENDING&offset=0`)).toHaveLength(2);
  });

  it.each<[string, Answer, string]>([
    ['e-mail ou CPF já usado', problem(409, 'ONBOARDING_DUPLICATE'), 'Já existe cliente com este CPF ou e-mail nesta turma.'],
    ['turma arquivada', problem(409, 'WORKSPACE_ARCHIVED'), 'Esta turma está arquivada: só consulta.'],
    ['sem vínculo', problem(404, 'RESOURCE_NOT_FOUND'), 'não encontrado'],
  ])('%s na aprovação', async (_label, answer, message) => {
    const s = await start(PATH, routes({ [`GET ${BASE}?status=PENDING&offset=0`]: page([request(1)]), [`POST ${BASE}/r1/approve`]: answer }));
    await s.click('approve');
    await s.click('confirm');
    expect(s.find('problem')?.textContent).toContain(message);
    expect(s.find('request-status')?.textContent).toBe('Pendente');
  });

  it('turma arquivada: lista sem ações', async () => {
    const s = await start(PATH, routes({
      'GET /facilitator/workspaces/w1': { body: workspaceBody({ status: 'ARCHIVED' }) },
      [`GET ${BASE}?status=PENDING&offset=0`]: page([request(1)]),
    }));
    expect(s.find('workspace-archived')).not.toBeNull();
    expect(s.find('approve')).toBeNull();
    await axeClean();
  });

  it('sessão expirada ao decidir leva ao login do facilitador', async () => {
    const s = await start(PATH, routes({ [`GET ${BASE}?status=PENDING&offset=0`]: page([request(1)]), [`POST ${BASE}/r1/reject`]: problem(401, 'AUTH_SESSION_EXPIRED') }));
    await s.click('reject');
    await s.click('confirm');
    expect(s.path()).toBe('/facilitador');
  });

  it('nome com marcação nunca é interpretado como HTML', async () => {
    const s = await start(PATH, routes({ [`GET ${BASE}?status=PENDING&offset=0`]: page([request(1, { name: '<b>x</b>' })]) }));
    expect(s.host.querySelector('b')).toBeNull();
    expect(s.find('request-name')?.textContent).toBe('<b>x</b>');
  });
});
