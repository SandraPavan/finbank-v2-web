// DEV-045: compatibilidade com o bloqueio de integridade e a página "Integridade da turma" do facilitador.
import { flushPromises } from '@vue/test-utils';
import axe from 'axe-core';
import { describe, expect, it, vi } from 'vitest';
import { formatSignedBRL, isSignedMoney } from '../support/money';
import { type Answer, problem, sessionBody, start, workspaceBody } from './support';

const CUSTOMER = { 'GET /auth/me': { body: sessionBody('CUSTOMER') } };
const FACILITATOR = { 'GET /auth/me': { body: sessionBody('FACILITATOR') } };
const W = '/facilitator/workspaces/w1';
const C = `${W}/customers/c1`;
const PAGE = '/facilitador/workspaces/w1/integridade';
const RECONCILE = `POST ${W}/reconciliations`;
const RUNS = `GET ${W}/reconciliations`;
const HOLDS_ACTIVE = `GET ${W}/integrity-holds?status=ACTIVE`;
const PAYMENT = '55555555-5555-4555-8555-555555555555';

const ownAccount = (integrityHold: boolean, status = 'ACTIVE'): Answer => ({ body: { accountId: 'a1', status, integrityHold, balance: '100.00', currency: 'BRL' } });
const customerAccount = (integrityHold: boolean, status = 'ACTIVE'): Answer => ({
  body: { workspaceId: 'w1', customerId: 'c1', accountId: 'a1', status, integrityHold, balance: '50.07', history: [] },
});
const payment = (extra: Record<string, unknown> = {}) => ({
  paymentId: PAYMENT, status: 'COMPLETED', rejectionReason: null, modality: 'PIX_KEY', keyType: 'CPF', amount: '10.00', currency: 'BRL',
  recipient: { name: 'Ana Souza', document: '***.982.247-**' }, createdAt: '2026-11-30T15:00:00.000Z', ...extra,
});
const mismatch = { type: 'BALANCE_MISMATCH', accountId: 'a1', customerId: 'c1', recorded: '50.07', ledger: '50.00', difference: '0.07' };
const negative = { type: 'BALANCE_MISMATCH', accountId: 'a9', customerId: null, recorded: '-90071992547409.93', ledger: '0.00', difference: '-90071992547409.93' };
const unbalanced = { type: 'UNBALANCED_OPERATION', operationId: 'o1', entryCount: 0, sum: '0.00', accounts: [{ accountId: 'a1', customerId: 'c1' }, { accountId: 'a2', customerId: null }] };
const total = { type: 'WORKSPACE_TOTAL_NONZERO', total: '0.07' };
const run = (divergences: unknown[], extra: Record<string, unknown> = {}) => ({
  runId: 'r1', workspaceId: 'w1', purpose: 'CHECK', triggeredBy: 'FACILITATOR', consistent: divergences.length === 0, accountCount: 4, operationCount: 6,
  divergences, createdAt: '2026-11-30T15:00:00.000Z', ...extra,
});
const hold = (extra: Record<string, unknown> = {}) => ({
  holdId: 'h1', scope: 'ACCOUNT', accountId: 'a1', customerId: 'c1', reason: 'BALANCE_MISMATCH', originRunId: 'r1', createdAt: '2026-11-30T15:00:00.000Z',
  status: 'ACTIVE', releasedAt: null, releaseRunId: null, releaseJustification: null, ...extra,
});
const page = (items: unknown[], nextCursor: string | null = null): Answer => ({ body: { items, nextCursor } });
const routes = (extra: Record<string, Answer | Answer[]> = {}) => ({
  ...FACILITATOR, [`GET ${W}`]: { body: workspaceBody() }, [RUNS]: page([]), [HOLDS_ACTIVE]: page([]), ...extra,
});

async function axeClean(): Promise<void> {
  const result = await axe.run(document.body, { rules: { 'color-contrast': { enabled: false } } });
  expect(result.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
}

type Screen = Awaited<ReturnType<typeof start>>;
const sent = (s: Screen, key: string) => s.calls.filter((c) => `${c.method} ${c.path}` === key);

async function reconcile(s: Screen): Promise<void> {
  await s.click('reconcile');
  await s.click('confirm');
}

describe('valores com sinal', () => {
  it('formata a partir do texto, inclusive negativos grandes, sem ponto flutuante', () => {
    expect(formatSignedBRL('0.07')).toBe('R$ 0,07');
    expect(formatSignedBRL('-0.07')).toBe('-R$ 0,07');
    expect(formatSignedBRL('-90071992547409.93')).toBe('-R$ 90.071.992.547.409,93');
    for (const bad of ['-0.00', '1.5', '+1.00', '01.00', '-', '1,00']) {
      expect(isSignedMoney(bad), bad).toBe(false);
    }
  });
});

describe('AC-01 — compatibilidade com INTEGRITY_HOLD', () => {
  it('histórico com uma tentativa INTEGRITY_HOLD no meio das outras: tudo aparece, sem falha inesperada', async () => {
    const held = payment({ paymentId: 'p2', status: 'REJECTED', rejectionReason: 'INTEGRITY_HOLD' });
    const s = await start('/inicio/pix/historico', { ...CUSTOMER, 'GET /accounts/me': ownAccount(false), 'GET /pix/payments': page([payment(), held, payment({ paymentId: 'p3' })]) });
    expect(s.all('pix-history-status').map((e) => e.textContent)).toEqual(['Concluído', 'Recusado: movimentações suspensas para conferência', 'Concluído']);
    expect(s.text()).not.toContain('Algo deu errado');
  });

  it('comprovante de uma tentativa INTEGRITY_HOLD: tentativa sem comprovante, com o motivo', async () => {
    const s = await start(`/inicio/pix/${PAYMENT}`, { ...CUSTOMER, [`GET /pix/payments/${PAYMENT}`]: { body: payment({ status: 'REJECTED', rejectionReason: 'INTEGRITY_HOLD' }) } });
    expect(s.find('pix-receipt-attempt')?.textContent).toBe('Tentativa não realizada: movimentações suspensas para conferência. Não há comprovante.');
    expect(s.find('pix-print')).toBeNull();
  });

  it('crédito recusado com 409 INTEGRITY_HOLD tem texto próprio e a conta é recarregada', async () => {
    const s = await start('/facilitador/workspaces/w1/clientes/c1', {
      ...FACILITATOR, [`GET ${W}`]: { body: workspaceBody() }, [`GET ${C}/account`]: [customerAccount(false), customerAccount(true)],
      [`GET ${C}/account/statement`]: { body: { accountId: 'a1', items: [], nextCursor: null } }, [`GET ${C}/pix-keys`]: { body: { customerId: 'c1', items: [] } },
      [`POST ${C}/account/educational-credits`]: problem(409, 'INTEGRITY_HOLD'),
    });
    await s.fill({ 'credit-amount': '10', 'credit-justification': 'Saldo inicial do exercício' });
    await s.click('credit');
    await s.click('confirm');
    expect(s.text()).toContain('Movimentações suspensas por bloqueio de integridade; o operador precisa liberar.');
    expect(s.text()).not.toContain('A conta está bloqueada: desbloqueie');
    expect(s.find('credit-form')).toBeNull();
    expect(s.find('integrity-hold')).not.toBeNull();
  });
});

describe('AC-07 e AC-08 — avisos de integridade', () => {
  it('conta do cliente pelo facilitador: aviso separado do estado, link para a turma, sem crédito; bloquear continua possível', async () => {
    const s = await start('/facilitador/workspaces/w1/clientes/c1', {
      ...FACILITATOR, [`GET ${W}`]: { body: workspaceBody() }, [`GET ${C}/account`]: customerAccount(true),
      [`GET ${C}/account/statement`]: { body: { accountId: 'a1', items: [], nextCursor: null } }, [`GET ${C}/pix-keys`]: { body: { customerId: 'c1', items: [] } },
    });
    expect(s.find('account-status')?.textContent).toBe('Ativa');
    expect(s.find('integrity-hold')?.textContent).toContain('Independe do bloqueio da conta.');
    expect(s.find('integrity-link')?.getAttribute('href')).toBe(PAGE);
    expect(s.find('credit-form')).toBeNull();
    expect(s.find('status-form')).not.toBeNull();
    await axeClean();
  });

  it('sem bloqueio de integridade: nenhum aviso e o crédito continua', async () => {
    const s = await start('/facilitador/workspaces/w1/clientes/c1', {
      ...FACILITATOR, [`GET ${W}`]: { body: workspaceBody() }, [`GET ${C}/account`]: customerAccount(false, 'ACTIVE'),
      [`GET ${C}/account/statement`]: { body: { accountId: 'a1', items: [], nextCursor: null } }, [`GET ${C}/pix-keys`]: { body: { customerId: 'c1', items: [] } },
    });
    expect(s.find('integrity-hold')).toBeNull();
    expect(s.find('credit-form')).not.toBeNull();
  });

  it('área do cliente: aviso sem detalhe; conta bloqueada pelo facilitador e integridade aparecem cada uma com seu texto', async () => {
    const s = await start('/inicio', { ...CUSTOMER, 'GET /accounts/me': ownAccount(true, 'BLOCKED'), 'GET /accounts/me/statement': { body: { accountId: 'a1', items: [], nextCursor: null } } });
    expect(s.find('integrity-hold')?.textContent).toBe('Movimentações suspensas para conferência. Procure o facilitador.');
    expect(s.find('account-blocked')).not.toBeNull();
    expect(s.text()).not.toMatch(/BALANCE_MISMATCH|divergên|0,07/i);
    await axeClean();
  });

  it('fazer PIX sob bloqueio de integridade: aviso no lugar do formulário; o histórico continua acessível', async () => {
    const s = await start('/inicio/pix', { ...CUSTOMER, 'GET /accounts/me': ownAccount(true) });
    expect(s.find('pix-integrity-hold')).not.toBeNull();
    expect(s.find('pix-form')).toBeNull();
    expect(s.calls.some((c) => c.path.startsWith('/pix/payments'))).toBe(false);
  });
});

describe('AC-02 — navegação', () => {
  it('o menu da turma leva à página; título com foco, introdução e "atual" no menu', async () => {
    const s = await start('/facilitador/workspaces/w1', routes({ [`GET ${W}/customers?offset=0`]: { body: { items: [], nextOffset: null } } }));
    expect(s.find('menu-integrity')?.getAttribute('href')).toBe(PAGE);
    await s.click('menu-integrity');
    expect(s.path()).toBe(PAGE);
    expect(document.activeElement?.textContent).toBe('Integridade da turma');
    expect(document.title).toContain('Integridade da turma');
    expect(s.find('menu-integrity')?.getAttribute('aria-current')).toBe('page');
    expect(s.find('integrity-intro')?.textContent).toContain('Só o operador libera um bloqueio');
    await axeClean();
  });

  it('cliente vê "sem acesso" e nada da integridade é consultado', async () => {
    const s = await start(PAGE, CUSTOMER);
    expect(s.find('message')?.textContent).toContain('não tem acesso');
    expect(s.calls.some((c) => c.path.includes('/reconciliations') || c.path.includes('/integrity-holds'))).toBe(false);
  });
});

describe('AC-03 e AC-04 — reconciliar', () => {
  it('pede confirmação; consistente: uma requisição, resultado anunciado com foco e listas recarregadas', async () => {
    const s = await start(PAGE, routes({ [RECONCILE]: { status: 201, body: { run: run([]), createdHolds: [] } } }));
    await s.click('reconcile');
    expect(s.find('confirm-question')?.textContent).toContain('a turma inteira fica congelada');
    expect(sent(s, RECONCILE)).toHaveLength(0);
    await axeClean();
    await s.click('confirm');
    expect(sent(s, RECONCILE)).toHaveLength(1);
    expect(sent(s, RECONCILE)[0]?.body).toBeUndefined();
    expect(s.find('reconcile-consistent')?.textContent).toBe('Turma consistente; nenhum bloqueio criado.');
    expect(s.find('reconcile-result')?.getAttribute('role')).toBe('status');
    expect(document.activeElement).toBe(s.find('reconcile-result'));
    expect(sent(s, RUNS)).toHaveLength(2);
    expect(sent(s, HOLDS_ACTIVE)).toHaveLength(2);
  });

  it('cancelar não envia nada', async () => {
    const s = await start(PAGE, routes());
    await s.click('reconcile');
    await s.click('cancel');
    expect(s.find('dialog')).toBeNull();
    expect(sent(s, RECONCILE)).toHaveLength(0);
  });

  it('divergente: divergências em reais (com sinal), link para o cliente e bloqueios criados', async () => {
    const s = await start(PAGE, routes({ [RECONCILE]: { status: 201, body: { run: run([mismatch, negative, unbalanced, total]), createdHolds: [hold(), hold({ holdId: 'h2', scope: 'WORKSPACE', accountId: null, customerId: null, reason: 'WORKSPACE_TOTAL_NONZERO' })] } } }));
    await reconcile(s);
    expect(s.find('reconcile-divergent')?.textContent).toBe('Divergências encontradas: 4. Bloqueios criados: 2.');
    expect(s.all('divergence-type').map((e) => e.textContent)).toEqual([
      'Saldo diferente dos lançamentos', 'Saldo diferente dos lançamentos', 'Operação desequilibrada', 'Total da turma diferente de zero: a turma está congelada',
    ]);
    expect(s.all('divergence-difference').map((e) => e.textContent)).toEqual(['R$ 0,07', '-R$ 90.071.992.547.409,93']);
    expect(s.find('divergence-total')?.textContent).toBe('R$ 0,07');
    expect(s.all('divergence-customer')[0]?.getAttribute('href')).toBe('/facilitador/workspaces/w1/clientes/c1');
    expect(s.text()).toContain('Conta técnica');
    expect(s.find('reconcile-no-new-holds')).toBeNull();
    await axeClean();
  });

  it('repetida com os bloqueios já ativos: avisa que nenhum bloqueio novo foi criado', async () => {
    const s = await start(PAGE, routes({ [RECONCILE]: { status: 201, body: { run: run([mismatch, total]), createdHolds: [] } } }));
    await reconcile(s);
    expect(s.find('reconcile-no-new-holds')?.textContent).toBe('Nenhum bloqueio novo: os bloqueios já estavam ativos.');
  });

  it('duplo clique envia uma requisição', async () => {
    const s = await start(PAGE, routes({ [RECONCILE]: { status: 201, body: { run: run([]), createdHolds: [] } } }));
    await s.click('reconcile');
    const confirm = s.find('confirm');
    confirm?.click();
    confirm?.click();
    await flushPromises();
    expect(sent(s, RECONCILE)).toHaveLength(1);
  });

  it.each<[string, Answer, string]>([
    ['resposta perdida (rede)', 'network', 'Não recebemos a resposta. Reconciliar de novo é seguro: não duplica bloqueios.'],
    ['indisponível (503)', problem(503, 'TEMPORARY_UNAVAILABLE'), 'Não recebemos a resposta. Reconciliar de novo é seguro: não duplica bloqueios.'],
    ['sem vínculo (404)', problem(404, 'RESOURCE_NOT_FOUND'), 'Página ou recurso não encontrado.'],
    ['falha inesperada', problem(500, 'INTERNAL_ERROR'), 'Código para suporte: corr-12345678'],
  ])('%s: texto próprio', async (_label, answer, message) => {
    const s = await start(PAGE, routes({ [RECONCILE]: answer }));
    await reconcile(s);
    expect(s.find('reconcile-result')?.textContent).toContain(message);
    expect(s.find('reconcile-consistent')).toBeNull();
  });
});

describe('AC-05 e AC-06 — bloqueios e execuções', () => {
  it('bloqueios ativos com escopo e motivo; filtro vai para a API; encerrados com justificativa como texto; carregar mais pelo cursor', async () => {
    const released = hold({ holdId: 'h3', status: 'RELEASED', releasedAt: '2026-11-30T16:00:00.000Z', releaseRunId: 'r2', releaseJustification: '<b>Saldo conferido</b>' });
    const s = await start(PAGE, routes({
      [HOLDS_ACTIVE]: page([hold(), hold({ holdId: 'h2', scope: 'WORKSPACE', accountId: null, customerId: null, reason: 'WORKSPACE_TOTAL_NONZERO' })], 'i1.1.x'),
      [`GET ${W}/integrity-holds?status=ACTIVE&cursor=i1.1.x`]: page([]),
      [`GET ${W}/integrity-holds?status=RELEASED`]: page([released]),
      [`GET ${W}/integrity-holds`]: page([]),
    }));
    expect(s.all('hold-scope').map((e) => e.textContent?.replace(/\s+/g, ' ').trim())).toEqual(['Conta do cliente: Conta do cliente', 'Turma inteira']);
    expect(s.all('hold-reason').map((e) => e.textContent)).toEqual(['Saldo diferente dos lançamentos', 'Total da turma diferente de zero: a turma está congelada']);
    await s.click('holds-more');
    expect(s.calls.some((c) => c.path === `${W}/integrity-holds?status=ACTIVE&cursor=i1.1.x`)).toBe(true);
    s.find<HTMLInputElement>('holds-filter-RELEASED')?.click();
    await s.click('holds-filter-RELEASED');
    expect(s.find('hold-justification')?.textContent).toBe('<b>Saldo conferido</b>');
    expect(s.find('hold-justification')?.querySelector('b')).toBeNull();
    s.find<HTMLInputElement>('holds-filter-ALL')?.click();
    await s.click('holds-filter-ALL');
    expect(s.find('holds-empty')?.textContent).toBe('Nenhum bloqueio de integridade.');
    expect(s.find('release-note')?.textContent).toContain('Só o operador libera');
    await axeClean();
  });

  it('nenhuma ação de liberação: nem botão, nem link, nem requisição', async () => {
    const s = await start(PAGE, routes({ [HOLDS_ACTIVE]: page([hold()]), [RUNS]: page([run([mismatch, total])]) }));
    const actions = [...s.host.querySelectorAll('button, a')].map((e) => e.textContent ?? '');
    expect(actions.filter((t) => /liberar|desbloquear|encerrar/i.test(t))).toEqual([]);
    expect(s.calls.every((c) => c.method === 'GET')).toBe(true);
    expect(s.calls.some((c) => /release|unblock/.test(c.path))).toBe(false);
  });

  it('execuções: propósito, quem disparou, resultado; divergências abrem por botão com aria-expanded; vazio com mensagem', async () => {
    const s = await start(PAGE, routes({
      [RUNS]: page([run([mismatch, total]), run([], { runId: 'r2', purpose: 'RELEASE', triggeredBy: 'OPERATOR' })], 'i1.2.y'),
      [`GET ${W}/reconciliations?cursor=i1.2.y`]: page([]),
    }));
    expect(s.all('run-purpose').map((e) => e.textContent)).toEqual(['Verificação', 'Liberação']);
    expect(s.all('run-trigger').map((e) => e.textContent)).toEqual(['Disparada pelo facilitador', 'Disparada pelo operador']);
    expect(s.all('run-result').map((e) => e.textContent)).toEqual(['Divergente', 'Consistente']);
    expect(s.all('run-toggle')).toHaveLength(1);
    expect(s.find('run-toggle')?.getAttribute('aria-expanded')).toBe('false');
    await s.click('run-toggle');
    expect(s.find('run-toggle')?.getAttribute('aria-expanded')).toBe('true');
    expect(s.all('divergence')).toHaveLength(2);
    await s.click('runs-more');
    expect(s.calls.some((c) => c.path === `${W}/reconciliations?cursor=i1.2.y`)).toBe(true);
    await axeClean();
    const empty = await start(PAGE, routes());
    expect(empty.find('runs-empty')?.textContent).toBe('Nenhuma reconciliação registrada.');
  });

  it('resposta fora do contrato (consistente com divergências) é falha inesperada, sem mostrar dados', async () => {
    const s = await start(PAGE, routes({ [RUNS]: page([run([mismatch], { consistent: true })]) }));
    expect(s.find('runs')).toBeNull();
    expect(s.text()).toContain('Algo deu errado');
  });
});

describe('AC-09 — sigilo', () => {
  it('nada da reconciliação em armazenamento, título, URL ou console', async () => {
    const log = vi.spyOn(console, 'log');
    const error = vi.spyOn(console, 'error');
    const s = await start(PAGE, routes({ [RECONCILE]: { status: 201, body: { run: run([mismatch, total]), createdHolds: [hold()] } } }));
    await reconcile(s);
    const traces = [JSON.stringify({ ...localStorage }), JSON.stringify({ ...sessionStorage }), document.title, s.router.currentRoute.value.fullPath, JSON.stringify(log.mock.calls), JSON.stringify(error.mock.calls)].join(' ');
    for (const secret of ['50.07', '0.07', 'r1', 'h1', 'BALANCE_MISMATCH']) {
      expect(traces).not.toContain(secret);
    }
    log.mockRestore();
    error.mockRestore();
  });
});
