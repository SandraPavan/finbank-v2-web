import { flushPromises } from '@vue/test-utils';
import axe from 'axe-core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { type Answer, problem, sessionBody, start, workspaceBody } from './support';

const FACILITATOR = { 'GET /auth/me': { body: sessionBody('FACILITATOR') } };
const WS = 'GET /facilitator/workspaces/w1';
const CATALOG = 'GET /facilitator/seed-catalog';
const RESET = 'POST /facilitator/workspaces/w1/reset';
const PATH = '/facilitador/workspaces/w1/configuracoes';
const KEY = /^[A-Za-z0-9_-]{22}$/;
const SEED = {
  seedId: 'turma-basica', version: 1, description: 'Turma básica: clientes fictícios.',
  parameters: { customers: { min: 1, max: 10, default: 3 }, initialCredit: { min: '0.00', max: '1000.00', default: '100.00' } }, creates: ['x'],
};
const customer = (name: string, credential: string | null) => ({
  reference: `customer:${name}`, customerId: `c-${name}`, email: `${name}@example.test`, accountId: `a-${name}`, initialBalance: '100.00',
  ...(credential === null ? {} : { temporaryCredential: credential, credentialExpiresAt: '2026-12-08T12:00:00.000Z' }),
});
const resetBody = (withCredentials: boolean) => ({
  resetId: 'r1', previousWorkspace: { workspaceId: 'w1', archivedAlias: 'turma-a' }, createdAt: '2026-12-07T12:00:00.000Z',
  workspace: {
    preparationId: 'p2', workspaceId: 'w2', alias: 'turma-a', modality: 'ISOLATED', seed: { seedId: 'turma-basica', version: 1 },
    parameters: { customers: 2, initialCredit: '100.00' }, createdAt: '2026-12-07T12:00:00.000Z',
    customers: [customer('ana', withCredentials ? 'AAAA-BBBB-CCCC-DDDD-EEEE' : null), customer('bruno', withCredentials ? 'FFFF-GGGG-HHHH-JJJJ-KKKK' : null)],
  },
});
const RESET_DONE = { status: 201, body: resetBody(true) } satisfies Answer;
const RESET_REPLAYED = { status: 200, body: resetBody(false) } satisfies Answer;
const ARCHIVED = workspaceBody({ status: 'ARCHIVED', alias: null, archivedAlias: 'turma-a' });
const routes = (extra: Record<string, Answer | Answer[]> = {}) => ({
  ...FACILITATOR,
  [WS]: { body: workspaceBody() },
  'GET /facilitator/workspaces/w1/onboarding-policy': { body: { workspaceId: 'w1', mode: 'AUTOMATIC', revision: 1 } },
  'GET /facilitator/workspaces/w1/clock': { body: { workspaceId: 'w1', date: '2030-06-15', revision: 1, timeZone: 'America/Sao_Paulo' } },
  [CATALOG]: { body: { items: [SEED] } },
  ...extra,
});

type Screen = Awaited<ReturnType<typeof start>>;
const resets = (s: Screen) => s.calls.filter((c) => `${c.method} ${c.path}` === RESET);

async function axeClean(): Promise<void> {
  const result = await axe.run(document.body, { rules: { 'color-contrast': { enabled: false } } });
  expect(result.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
}

/** Abre a confirmação com os parâmetros e digita o código. */
async function askAndType(s: Screen, code: string, values: Record<string, string> = { 'reset-customers': '2', 'reset-initial-credit': '100' }): Promise<void> {
  await s.fill(values);
  s.find('reset-form')?.dispatchEvent(new Event('submit', { cancelable: true }));
  await flushPromises();
  await s.fill({ 'reset-confirmation': code });
}

async function confirm(s: Screen): Promise<void> {
  s.find('reset-confirm-form')?.dispatchEvent(new Event('submit', { cancelable: true }));
  await flushPromises();
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('AC-01 — reiniciar pela tela, com o código digitado', () => {
  it('seção no fim de Configurações, com os padrões do catálogo e o texto do que acontece', async () => {
    const s = await start(PATH, routes());
    expect(s.find('reset-section')?.textContent).toContain('nada é apagado');
    expect([s.value('reset-customers'), s.value('reset-initial-credit')]).toEqual(['3', '100,00']);
    expect(s.find('reset')?.classList.contains('danger')).toBe(true);
    await axeClean();
  });

  it('confirmação com as consequências; código diferente não envia nada e foca o campo', async () => {
    const s = await start(PATH, routes({ [RESET]: RESET_DONE }));
    await askAndType(s, 'turma-b');
    expect(s.find('reset-question')?.textContent).toContain('Reiniciar a turma turma-a com 2 clientes novos e R$ 100,00');
    expect(s.all('reset-consequences')[0]?.querySelectorAll('li')).toHaveLength(4);
    await axeClean();
    await confirm(s);
    expect(resets(s)).toHaveLength(0);
    expect(s.text()).toContain('O código digitado não é o código desta turma.');
    expect(document.activeElement).toBe(s.find('field-reset-confirmation'));
  });

  it('cancelar fecha sem enviar', async () => {
    const s = await start(PATH, routes({ [RESET]: RESET_DONE }));
    await askAndType(s, 'turma-a');
    await s.click('cancel');
    expect(s.find('reset-confirm-form')).toBeNull();
    expect(resets(s)).toHaveLength(0);
  });

  it('código igual: um único POST com a chave e o corpo do contrato, mesmo com dois cliques', async () => {
    const s = await start(PATH, routes({ [RESET]: RESET_DONE }));
    await askAndType(s, ' turma-a ');
    const button = s.find('confirm-reset');
    button?.click();
    button?.click();
    await flushPromises();
    const sent = resets(s);
    expect(sent).toHaveLength(1);
    expect(sent[0]?.body).toEqual({ confirmAlias: 'turma-a', customers: 2, initialCredit: '100.00' });
    expect(sent[0]?.idempotencyKey).toMatch(KEY);
  });

  it('limites conferidos antes da confirmação: erro no campo e foco', async () => {
    const s = await start(PATH, routes());
    await s.fill({ 'reset-customers': '11', 'reset-initial-credit': '100' });
    s.find('reset-form')?.dispatchEvent(new Event('submit', { cancelable: true }));
    await flushPromises();
    expect(s.find('reset-confirm-form')).toBeNull();
    expect(document.activeElement).toBe(s.find('field-reset-customers'));
  });
});

describe('AC-02 — resultado e repetição', () => {
  it('credenciais uma vez, copiar tudo, link para a turma nova e foco no título; menu marca a anterior como arquivada', async () => {
    const s = await start(PATH, routes({ [RESET]: RESET_DONE }));
    await askAndType(s, 'turma-a');
    await confirm(s);
    expect(document.activeElement?.textContent).toBe('Turma reiniciada');
    expect(s.find('reset-summary')?.textContent).toContain('A turma turma-a recomeçou com 2 clientes');
    expect(s.all('prepared-credential').map((e) => e.textContent)).toEqual(['AAAA-BBBB-CCCC-DDDD-EEEE', 'FFFF-GGGG-HHHH-JJJJ-KKKK']);
    expect(s.find('credentials-notice')).not.toBeNull();
    expect(s.find('copy-all')).not.toBeNull();
    expect(s.find('reset-replayed')).toBeNull();
    expect(s.find('reset-workspace-link')?.getAttribute('href')).toBe('/facilitador/workspaces/w2');
    expect(s.find('alias')?.textContent).toBe('Turma turma-a (arquivada)');
    expect(s.find('workspace-archived')).not.toBeNull();
    await axeClean();
  });

  it('repetição (200): avisa que já foi feito, sem credenciais', async () => {
    const s = await start(PATH, routes({ [RESET]: RESET_REPLAYED }));
    await askAndType(s, 'turma-a');
    await confirm(s);
    expect(s.find('reset-replayed')?.textContent).toContain('As credenciais só aparecem na primeira resposta');
    expect(s.find('prepared-credential')).toBeNull();
    expect(s.find('reset-workspace-link')?.getAttribute('href')).toBe('/facilitador/workspaces/w2');
    await axeClean();
  });

  it('resposta perdida: a mesma intenção repete a mesma chave', async () => {
    const s = await start(PATH, routes({ [RESET]: ['network', RESET_REPLAYED] }));
    await askAndType(s, 'turma-a');
    await confirm(s);
    expect(s.find('problem')).not.toBeNull();
    expect(s.find('reset-result')).toBeNull();
    await askAndType(s, 'turma-a');
    await confirm(s);
    const [first, second] = resets(s);
    expect(second?.idempotencyKey).toBe(first?.idempotencyKey);
    expect(s.find('reset-result')).not.toBeNull();
  });

  it('parâmetros diferentes: chave nova', async () => {
    const s = await start(PATH, routes({ [RESET]: ['network', RESET_DONE] }));
    await askAndType(s, 'turma-a');
    await confirm(s);
    await askAndType(s, 'turma-a', { 'reset-customers': '3', 'reset-initial-credit': '100' });
    await confirm(s);
    const [first, second] = resets(s);
    expect(second?.idempotencyKey).not.toBe(first?.idempotencyKey);
  });
});

describe('AC-03 — recusas', () => {
  it('CONFIRMATION_MISMATCH da API: erro no campo, confirmação aberta e foco', async () => {
    const s = await start(PATH, routes({ [RESET]: problem(422, 'CONFIRMATION_MISMATCH') }));
    await askAndType(s, 'turma-a');
    await confirm(s);
    expect(s.find('reset-confirm-form')).not.toBeNull();
    expect(s.text()).toContain('O código digitado não é o código desta turma.');
    expect(document.activeElement).toBe(s.find('field-reset-confirmation'));
  });

  it('WORKSPACE_ARCHIVED: outra sessão reiniciou antes; mensagem, link para workspaces e menu de arquivada', async () => {
    const s = await start(PATH, routes({ [RESET]: problem(409, 'WORKSPACE_ARCHIVED') }));
    await askAndType(s, 'turma-a');
    await confirm(s);
    expect(s.find('reset-refused')?.textContent).toBe('Esta turma já foi reiniciada por outra sessão e agora está arquivada.');
    expect(s.find('reset-workspaces-link')?.getAttribute('href')).toBe('/facilitador/workspaces');
    expect(s.find('alias')?.textContent).toBe('Turma turma-a (arquivada)');
    expect(s.find('reset-form')).toBeNull();
    await axeClean();
  });

  it('limite de crédito recusado pela API: erro no campo de crédito', async () => {
    const s = await start(PATH, routes({ [RESET]: problem(422, 'CREDIT_LIMIT_EXCEEDED') }));
    await askAndType(s, 'turma-a');
    await confirm(s);
    expect(s.find('reset-confirm-form')).toBeNull();
    expect(document.activeElement).toBe(s.find('field-reset-initial-credit'));
  });
});

describe('AC-04 e AC-05 — turma arquivada e turma nova', () => {
  it('arquivada: menu e lista com "(arquivada)", sem seção de reinício e sem pedir o catálogo', async () => {
    const s = await start(PATH, routes({ [WS]: { body: ARCHIVED } }));
    expect(s.find('alias')?.textContent).toBe('Turma turma-a (arquivada)');
    expect(s.find('reset-section')).toBeNull();
    expect(s.calls.some((c) => c.path === '/facilitator/seed-catalog')).toBe(false);
    await axeClean();
  });

  it('lista de workspaces mostra a ativa e a arquivada', async () => {
    const s = await start('/facilitador/workspaces', routes({
      'GET /facilitator/workspaces?offset=0': {
        body: { items: [workspaceBody({ workspaceId: 'w2', previousWorkspaceId: 'w1' }), ARCHIVED], nextOffset: null },
      },
    }));
    expect(s.text()).toContain('turma-a (arquivada)');
    expect(s.text()).not.toContain('Sem código');
  });

  it('turma nova: link para a anterior', async () => {
    const s = await start('/facilitador/workspaces/w2/configuracoes', {
      ...FACILITATOR,
      'GET /facilitator/workspaces/w2': { body: workspaceBody({ workspaceId: 'w2', previousWorkspaceId: 'w1' }) },
      'GET /facilitator/workspaces/w2/onboarding-policy': { body: { workspaceId: 'w2', mode: 'AUTOMATIC', revision: 1 } },
      'GET /facilitator/workspaces/w2/clock': { body: { workspaceId: 'w2', date: '2030-06-15', revision: 1, timeZone: 'America/Sao_Paulo' } },
      [CATALOG]: { body: { items: [SEED] } },
    });
    expect(s.find('previous-workspace-link')?.getAttribute('href')).toBe('/facilitador/workspaces/w1');
    expect(s.find('origin-section')).not.toBeNull();
  });

  it('turma sem origem: sem o link', async () => {
    const s = await start(PATH, routes());
    expect(s.find('origin-section')).toBeNull();
  });

  it('Clientes da arquivada: lista e conta abertas, sem desativar nem emitir credencial', async () => {
    const s = await start('/facilitador/workspaces/w1', {
      ...FACILITATOR, [WS]: { body: ARCHIVED },
      'GET /facilitator/workspaces/w1/customers?offset=0': { body: { items: [{ customerId: 'c1', email: 'ana@example.test', status: 'ACTIVE' }], nextOffset: null } },
    });
    expect(s.all('customer')).toHaveLength(1);
    expect(s.find('customer-account-link')).not.toBeNull();
    expect(s.find('toggle-status')).toBeNull();
    expect(s.find('issue-credential')).toBeNull();
    await axeClean();
  });

  it('Integridade da arquivada: execuções e bloqueios abertos, sem reconciliar', async () => {
    const s = await start('/facilitador/workspaces/w1/integridade', {
      ...FACILITATOR, [WS]: { body: ARCHIVED },
      'GET /facilitator/workspaces/w1/reconciliations': { body: { items: [], nextCursor: null } },
      'GET /facilitator/workspaces/w1/integrity-holds?status=ACTIVE': { body: { items: [], nextCursor: null } },
    });
    expect(s.find('integrity-intro')).not.toBeNull();
    expect(s.find('reconcile')).toBeNull();
    await axeClean();
  });

  it('Modo educacional da arquivada: estado atual aberto, sem gravar', async () => {
    const s = await start('/facilitador/workspaces/w1/modo-educacional', {
      ...FACILITATOR, [WS]: { body: ARCHIVED },
      'GET /facilitator/workspaces/w1/flags': {
        body: {
          workspaceId: 'w1', revision: 0, catalogVersion: '2026.11.1', stale: false, mode: 'STUDENT', preset: { kind: 'NONE' },
          enabledDefectIds: [], environment: 'ISOLATED', availableDefectIds: [],
        },
      },
    });
    expect(s.find('education-current')).not.toBeNull();
    expect(s.find('education-change')).toBeNull();
  });
});
