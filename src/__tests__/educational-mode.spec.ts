import axe from 'axe-core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { type Answer, problem, sessionBody, start, workspaceBody } from './support';

const FACILITATOR = { 'GET /auth/me': { body: sessionBody('FACILITATOR') } };
const WS = 'GET /facilitator/workspaces/w1';
const FLAGS = 'GET /facilitator/workspaces/w1/flags';
const SET_FLAGS = 'PATCH /facilitator/workspaces/w1/flags';
const PATH = '/facilitador/workspaces/w1/modo-educacional';
const ID_1 = 'd-0123456789abcdef';
const ID_2 = 'd-fedcba9876543210';
const CODE = 'ABCD-EFGH-1234';

const config = (extra: Record<string, unknown> = {}): Answer => ({
  body: {
    workspaceId: 'w1', revision: 0, catalogVersion: '2026.11.1', stale: false, mode: 'STUDENT', preset: { kind: 'NONE' },
    enabledDefectIds: [], environment: 'ISOLATED', availableDefectIds: [], ...extra,
  },
});
const PAGE = { ...FACILITATOR, [WS]: { body: workspaceBody() }, [FLAGS]: config() };

async function axeClean(): Promise<void> {
  const result = await axe.run(document.body, { rules: { 'color-contrast': { enabled: false } } });
  expect(result.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
}

type Screen = Awaited<ReturnType<typeof start>>;

async function choose(s: Screen, id: string): Promise<void> {
  const input = s.find<HTMLInputElement>(id);
  if (input === null) {
    throw new Error(`opção ausente: ${id}`);
  }
  input.checked = true;
  input.dispatchEvent(new Event('change'));
  await s.fill({});
}

const patches = (s: Screen) => s.calls.filter((c) => c.method === 'PATCH');

afterEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
  sessionStorage.clear();
});

describe('leitura', () => {
  it('padrão: modo, ambiente, revisão 0, escolha e nenhum defeito, com o item do menu marcado', async () => {
    const s = await start(PATH, PAGE);
    expect(s.find('education-mode')?.textContent).toBe('Estudante');
    expect(s.find('education-environment')?.textContent).toBe('Isolado (instância de uma pessoa)');
    expect(s.find('education-revision')?.textContent).toBe('0 (padrão)');
    expect(s.find('education-preset')?.textContent).toBe('Padrão, sem defeitos');
    expect(s.find('education-active')?.textContent).toBe('Nenhum defeito ativo');
    expect(s.find('education-stale')).toBeNull();
    expect(s.find<HTMLInputElement>('education-choice-none')?.checked).toBe(true);
    expect(s.find('menu-education')?.getAttribute('aria-current')).toBe('page');
    expect(s.find('menu-education')?.getAttribute('href')).toBe(PATH);
    expect(document.title).toBe('Modo educacional — FinBank V2');
    expect(s.host.querySelectorAll('h1')).toHaveLength(1);
    await axeClean();
  });

  it.each([
    [{ revision: 3, preset: { kind: 'ALL' }, enabledDefectIds: [ID_1], environment: 'SHARED' }, 'Compartilhado', 'Todos os permitidos neste ambiente', '1 defeito ativo', 'education-choice-all'],
    [{ revision: 4, preset: { kind: 'LAB' }, enabledDefectIds: [ID_1, ID_2] }, 'Isolado (instância de uma pessoa)', 'Laboratório por código', '2 defeitos ativos', 'education-choice-lab'],
  ] as const)('STUDENT %#: rótulos neutros e a opção vigente marcada', async (extra, environment, preset, active, choice) => {
    const s = await start(PATH, { ...PAGE, [FLAGS]: config(extra) });
    expect(s.find('education-environment')?.textContent).toBe(environment);
    expect(s.find('education-preset')?.textContent).toBe(preset);
    expect(s.find('education-active')?.textContent).toBe(active);
    expect(s.find<HTMLInputElement>(choice)?.checked).toBe(true);
    expect(s.text()).not.toContain(ID_1);
  });

  it('CONTROLLED: sem escolha de preset, seleção vigente marcada; revisão de outra versão do catálogo avisa', async () => {
    const s = await start(PATH, { ...PAGE, [FLAGS]: config({ revision: 2, mode: 'CONTROLLED', preset: null, enabledDefectIds: [ID_2], availableDefectIds: [ID_1, ID_2], stale: true }) });
    expect(s.find('education-mode')?.textContent).toBe('Controlado');
    expect(s.find('education-preset')).toBeNull();
    expect(s.find('education-stale')?.textContent).toContain('outra versão do catálogo');
    expect(s.all('education-defect').map((box) => [(box as HTMLInputElement).value, (box as HTMLInputElement).checked])).toEqual([[ID_1, false], [ID_2, true]]);
    await axeClean();
  });

  it('turma sem vínculo: não encontrado, sem formulário', async () => {
    const s = await start(PATH, { ...FACILITATOR, [WS]: problem(404, 'RESOURCE_NOT_FOUND'), [FLAGS]: problem(404, 'RESOURCE_NOT_FOUND') });
    expect(s.find('problem')?.textContent).toContain('não encontrado');
    expect(s.find('education-form')).toBeNull();
  });

  it('cliente não vê a página e nada é pedido à rota do facilitador', async () => {
    const s = await start(PATH, { 'GET /auth/me': { body: sessionBody('CUSTOMER') } });
    expect(s.find('message')?.textContent).toContain('não tem acesso');
    expect(s.calls.some((c) => c.path.startsWith('/facilitator'))).toBe(false);
  });
});

describe('mudança', () => {
  it('todos os permitidos: confirmação; cancelar não envia; confirmar envia com a revisão exibida e foca o resultado', async () => {
    const s = await start(PATH, { ...PAGE, [FLAGS]: config({ revision: 2 }), [SET_FLAGS]: config({ revision: 3, preset: { kind: 'ALL' } }) });
    await choose(s, 'education-choice-all');
    await s.click('education-save');
    expect(s.find('confirm-question')?.textContent).toContain('passam a valer para todos os participantes');
    expect(patches(s)).toHaveLength(0);
    await axeClean();
    await s.click('cancel');
    expect(s.find('confirm-question')).toBeNull();
    expect(patches(s)).toHaveLength(0);
    await s.click('education-save');
    await s.click('confirm');
    expect(patches(s)).toEqual([expect.objectContaining({ path: '/facilitator/workspaces/w1/flags', body: { baseRevision: 2, configuration: { mode: 'STUDENT', preset: { kind: 'ALL' } } } })]);
    expect(s.find('education-saved')?.textContent).toBe('Revisão 3 gravada.');
    expect(s.find('education-revision')?.textContent).toBe('3');
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(document.activeElement?.contains(s.find('education-saved'))).toBe(true);
  });

  it('volta ao padrão e grava a seleção controlada, sempre com a revisão vigente', async () => {
    const s = await start(PATH, {
      ...PAGE,
      [FLAGS]: config({ revision: 5, preset: { kind: 'ALL' }, availableDefectIds: [ID_1, ID_2] }),
      [SET_FLAGS]: [config({ revision: 6, availableDefectIds: [ID_1, ID_2] }), config({ revision: 7, mode: 'CONTROLLED', preset: null, enabledDefectIds: [ID_2], availableDefectIds: [ID_1, ID_2] })],
    });
    await choose(s, 'education-choice-none');
    await s.click('education-save');
    expect(patches(s).at(-1)?.body).toEqual({ baseRevision: 5, configuration: { mode: 'STUDENT', preset: { kind: 'NONE' } } });
    await choose(s, 'education-choice-controlled');
    const boxes = s.all('education-defect') as HTMLInputElement[];
    boxes[1]!.checked = true;
    boxes[1]!.dispatchEvent(new Event('change'));
    await s.click('education-save');
    expect(patches(s).at(-1)?.body).toEqual({ baseRevision: 6, configuration: { mode: 'CONTROLLED', enabledDefectIds: [ID_2] } });
    expect(s.find('education-mode')?.textContent).toBe('Controlado');
    await axeClean();
  });

  it('seleção controlada sem defeitos disponíveis: avisa e grava a seleção vazia', async () => {
    const s = await start(PATH, { ...PAGE, [SET_FLAGS]: config({ revision: 1, mode: 'CONTROLLED', preset: null }) });
    await choose(s, 'education-choice-controlled');
    expect(s.find('education-no-defects')?.textContent).toBe('Nenhum defeito disponível neste ambiente.');
    await s.click('education-save');
    expect(patches(s).at(-1)?.body).toEqual({ baseRevision: 0, configuration: { mode: 'CONTROLLED', enabledDefectIds: [] } });
  });

  it('conflito: avisa, recarrega o estado atual, foca a mensagem e não reenvia', async () => {
    const s = await start(PATH, {
      ...PAGE,
      [FLAGS]: [config({ revision: 1 }), config({ revision: 4, preset: { kind: 'ALL' } })],
      [SET_FLAGS]: problem(409, 'CONFIGURATION_CONFLICT'),
    });
    await choose(s, 'education-choice-controlled');
    await s.click('education-save');
    expect(s.find('problem')?.textContent).toBe('A configuração mudou enquanto você editava. Os valores atuais foram carregados; escolha de novo.');
    expect(patches(s)).toHaveLength(1);
    expect(s.calls.filter((c) => c.method === 'GET' && c.path.endsWith('/flags'))).toHaveLength(2);
    expect(s.find('education-revision')?.textContent).toBe('4');
    expect(s.find<HTMLInputElement>('education-choice-all')?.checked).toBe(true);
    expect(document.activeElement?.contains(s.find('problem'))).toBe(true);
    s.set(SET_FLAGS, config({ revision: 5 }));
    await choose(s, 'education-choice-none');
    await s.click('education-save');
    expect(patches(s).at(-1)?.body).toEqual({ baseRevision: 4, configuration: { mode: 'STUDENT', preset: { kind: 'NONE' } } });
  });

  it('recusa das regras do ambiente fora do laboratório: mensagem própria, sem detalhe', async () => {
    const s = await start(PATH, { ...PAGE, [SET_FLAGS]: problem(422, 'EDUCATIONAL_CONFIG_INVALID') });
    await choose(s, 'education-choice-all');
    await s.click('education-save');
    await s.click('confirm');
    expect(s.find('problem')?.textContent).toBe('Configuração recusada pelas regras do ambiente.');
  });
});

describe('código de laboratório', () => {
  function watchConsole() {
    return (['log', 'info', 'warn', 'error', 'debug'] as const).map((level) => vi.spyOn(console, level).mockImplementation(() => undefined));
  }

  function expectNowhere(s: Screen, value: string, spies: ReturnType<typeof watchConsole>): void {
    const places = [
      s.router.currentRoute.value.fullPath, JSON.stringify(history.state), document.title, document.cookie,
      JSON.stringify({ ...localStorage }), JSON.stringify({ ...sessionStorage }), s.text(),
      JSON.stringify(spies.flatMap((spy) => spy.mock.calls)),
    ];
    for (const place of places) {
      expect(place.toUpperCase()).not.toContain(value.toUpperCase());
    }
  }

  it('formato conferido antes de enviar: erro no campo, foco e nenhum envio', async () => {
    const s = await start(PATH, PAGE);
    await choose(s, 'education-choice-lab');
    await s.click('education-save');
    expect(s.find('error-lab-code')?.textContent).toBe('Preencha este campo.');
    await s.fill({ 'lab-code': 'curto' });
    await s.click('education-save');
    expect(s.find('error-lab-code')?.textContent).toBe('Use de 8 a 32 letras, números ou hífen.');
    expect(document.activeElement).toBe(s.find('field-lab-code'));
    expect(patches(s)).toHaveLength(0);
    await axeClean();
  });

  it('aceito: enviado normalizado só no corpo, campo apagado, resposta sem o código', async () => {
    const spies = watchConsole();
    const s = await start(PATH, { ...PAGE, [SET_FLAGS]: config({ revision: 1, preset: { kind: 'LAB' } }) });
    await choose(s, 'education-choice-lab');
    expect(s.find('field-lab-code')?.getAttribute('autocomplete')).toBe('off');
    await s.fill({ 'lab-code': ` ${CODE.toLowerCase()} ` });
    await s.click('education-save');
    expect(patches(s)).toEqual([expect.objectContaining({ body: { baseRevision: 0, configuration: { mode: 'STUDENT', preset: { kind: 'LAB', code: CODE } } } })]);
    expect(s.find('education-saved')?.textContent).toBe('Revisão 1 gravada.');
    expect(s.value('lab-code')).toBe('');
    expectNowhere(s, CODE, spies);
  });

  it('recusado: mensagem sem eco, campo apagado e focado, nada guardado no navegador', async () => {
    const spies = watchConsole();
    const s = await start(PATH, { ...PAGE, [SET_FLAGS]: problem(422, 'EDUCATIONAL_CONFIG_INVALID') });
    await choose(s, 'education-choice-lab');
    await s.fill({ 'lab-code': CODE });
    await s.click('education-save');
    expect(s.find('error-lab-code')?.textContent).toBe('Código não aceito.');
    expect(s.value('lab-code')).toBe('');
    expect(document.activeElement).toBe(s.find('field-lab-code'));
    expectNowhere(s, CODE, spies);
    await axeClean();
  });

  it('sair da página apaga o código digitado', async () => {
    const s = await start(PATH, { ...PAGE, 'GET /facilitator/workspaces/w1/onboarding-policy': { body: { workspaceId: 'w1', mode: 'AUTOMATIC', revision: 0 } }, 'GET /facilitator/workspaces/w1/clock': { body: { workspaceId: 'w1', date: '2030-01-01', revision: 0, timeZone: 'America/Sao_Paulo' } } });
    await choose(s, 'education-choice-lab');
    await s.fill({ 'lab-code': CODE });
    await s.click('menu-settings');
    await s.click('menu-education');
    await choose(s, 'education-choice-lab');
    expect(s.value('lab-code')).toBe('');
  });
});
