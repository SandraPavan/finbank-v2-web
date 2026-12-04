import axe from 'axe-core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { type Answer, problem, sessionBody, start, workspaceBody } from './support';

const FACILITATOR = { 'GET /auth/me': { body: sessionBody('FACILITATOR') } };
const WS = 'GET /facilitator/workspaces/w1';
const POLICY = 'GET /facilitator/workspaces/w1/onboarding-policy';
const SET_POLICY = 'PATCH /facilitator/workspaces/w1/onboarding-policy';
const CLOCK = 'GET /facilitator/workspaces/w1/clock';
const SET_CLOCK = 'PATCH /facilitator/workspaces/w1/clock';
const CODE = 'POST /facilitator/workspaces/w1/enrollment-code';
const REVOKE = 'DELETE /facilitator/workspaces/w1/enrollment-code';
const policy = (mode: string, revision: number): Answer => ({ body: { workspaceId: 'w1', mode, revision } });
const clock = (date: string, revision: number): Answer => ({ body: { workspaceId: 'w1', date, revision, timeZone: 'America/Sao_Paulo' } });
const SETTINGS = { ...FACILITATOR, [WS]: { body: workspaceBody() }, [POLICY]: policy('AUTOMATIC', 2), [CLOCK]: clock('2030-06-15', 1) };
const PATH = '/facilitador/workspaces/w1/configuracoes';

async function axeClean(): Promise<void> {
  const result = await axe.run(document.body, { rules: { 'color-contrast': { enabled: false } } });
  expect(result.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
}

function choose(s: Awaited<ReturnType<typeof start>>, id: string): void {
  const radio = s.find<HTMLInputElement>(id);
  if (radio === null) {
    throw new Error(`opção ausente: ${id}`);
  }
  radio.checked = true;
  radio.dispatchEvent(new Event('change'));
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('menu da turma', () => {
  it.each([
    ['/facilitador/workspaces/w1', 'menu-customers', { 'GET /facilitator/workspaces/w1/customers?offset=0': { body: { items: [], nextOffset: null } } }],
    ['/facilitador/workspaces/w1/solicitacoes', 'menu-requests', { 'GET /facilitator/workspaces/w1/onboarding-requests?status=PENDING&offset=0': { body: { items: [], nextOffset: null } } }],
    [PATH, 'menu-settings', {}],
  ] as const)('%s: menu com a página atual e links da mesma turma', async (path, current, extra) => {
    const s = await start(path, { ...SETTINGS, ...extra });
    expect(s.find('alias')?.textContent).toBe('Turma turma-a');
    expect(s.find('workspace-menu')?.getAttribute('aria-label')).toBe('Turma turma-a');
    for (const id of ['menu-customers', 'menu-requests', 'menu-settings']) {
      expect(s.find(id)?.getAttribute('aria-current'), id).toBe(id === current ? 'page' : null);
    }
    expect([s.find('menu-customers'), s.find('menu-requests'), s.find('menu-settings')].map((a) => a?.getAttribute('href'))).toEqual([
      '/facilitador/workspaces/w1', '/facilitador/workspaces/w1/solicitacoes', PATH,
    ]);
    expect(s.host.querySelectorAll('h1')).toHaveLength(1);
    await axeClean();
  });

  it('turma sem vínculo: não encontrado, sem menu nem conteúdo da página', async () => {
    const s = await start(PATH, { ...FACILITATOR, [WS]: problem(404, 'RESOURCE_NOT_FOUND'), [POLICY]: problem(404, 'RESOURCE_NOT_FOUND'), [CLOCK]: problem(404, 'RESOURCE_NOT_FOUND') });
    expect(s.all('problem')).toHaveLength(1);
    expect(s.find('problem')?.textContent).toContain('não encontrado');
    expect(s.find('workspace-menu')).toBeNull();
    expect(s.find('policy-section')).toBeNull();
    expect(s.host.querySelectorAll('h1')).toHaveLength(1);
  });

  it('trocar de página na turma mantém o layout (uma busca da turma) e foca o novo título', async () => {
    const s = await start(PATH, { ...SETTINGS, 'GET /facilitator/workspaces/w1/onboarding-requests?status=PENDING&offset=0': { body: { items: [], nextOffset: null } } });
    await s.click('menu-requests');
    expect(document.activeElement?.textContent).toBe('Solicitações');
    expect(s.calls.filter((c) => c.path === '/facilitator/workspaces/w1')).toHaveLength(1);
  });

  it('turma sem código mostra o rótulo próprio', async () => {
    const s = await start(PATH, { ...SETTINGS, [WS]: { body: workspaceBody({ alias: null }) } });
    expect(s.find('alias')?.textContent).toBe('Turma sem código');
  });

  it('cliente na página da turma vê sem acesso', async () => {
    const s = await start(PATH, { 'GET /auth/me': { body: sessionBody('CUSTOMER') } });
    expect(s.find('message')?.textContent).toContain('não tem acesso');
    expect(s.calls.some((c) => c.path.startsWith('/facilitator'))).toBe(false);
  });
});

describe('política de aprovação', () => {
  it('salva com a revisão vigente; a mesma escolha não envia nada', async () => {
    const s = await start(PATH, { ...SETTINGS, [SET_POLICY]: policy('MANUAL', 3) });
    expect(s.find<HTMLInputElement>('mode-automatic')?.checked).toBe(true);
    await s.click('save-policy');
    expect(s.calls.some((c) => c.method === 'PATCH')).toBe(false);
    choose(s, 'mode-manual');
    await s.click('save-policy');
    expect(s.calls.filter((c) => c.method === 'PATCH')).toEqual([expect.objectContaining({ path: '/facilitator/workspaces/w1/onboarding-policy', body: { baseRevision: 2, mode: 'MANUAL' } })]);
    expect(s.find('policy-saved')?.textContent).toBe('Política salva.');
    choose(s, 'mode-automatic');
    await s.click('save-policy');
    expect(s.calls.filter((c) => c.method === 'PATCH').at(-1)?.body).toEqual({ baseRevision: 3, mode: 'AUTOMATIC' });
    await axeClean();
  });

  it('conflito avisa, recarrega o valor atual, foca a mensagem e não reenvia', async () => {
    const s = await start(PATH, { ...SETTINGS, [POLICY]: [policy('AUTOMATIC', 2), policy('MANUAL', 5)], [SET_POLICY]: problem(409, 'ONBOARDING_POLICY_CONFLICT') });
    choose(s, 'mode-manual');
    await s.click('save-policy');
    expect(s.find('problem')?.textContent).toContain('Outra sessão alterou esta configuração.');
    expect(s.find<HTMLInputElement>('mode-manual')?.checked).toBe(true);
    expect(s.calls.filter((c) => c.method === 'PATCH')).toHaveLength(1);
    expect(s.calls.filter((c) => c.path.endsWith('/onboarding-policy') && c.method === 'GET')).toHaveLength(2);
    expect(document.activeElement?.contains(s.find('problem'))).toBe(true);
    choose(s, 'mode-automatic');
    s.set(SET_POLICY, policy('AUTOMATIC', 6));
    await s.click('save-policy');
    expect(s.calls.filter((c) => c.method === 'PATCH').at(-1)?.body).toEqual({ baseRevision: 5, mode: 'AUTOMATIC' });
  });
});

describe('código de inscrição', () => {
  it('gerar confirma, mostra o código uma vez, copia e some ao fechar; a situação vem da resposta', async () => {
    const writeText = vi.fn(() => Promise.resolve());
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
    const s = await start(PATH, { ...SETTINGS, [CODE]: { body: { workspaceId: 'w1', active: true, revision: 1, required: false, code: 'ABCD-EFGH-JKMN' } } });
    expect(s.find('modality')?.textContent).toContain('Turma individual: o código é opcional.');
    expect(s.find('enrollment-status')?.textContent).toBe('Nenhum código vigente.');
    expect(s.find('revoke-code')).toBeNull();
    await s.click('issue-code');
    expect(s.find('confirm-question')?.textContent).toBe('Gerar um código de inscrição?');
    expect(s.calls.some((c) => c.method === 'POST' && c.path.endsWith('/enrollment-code'))).toBe(false);
    await axeClean();
    await s.click('confirm');
    expect(s.find('enrollment-code')?.textContent).toBe('ABCD-EFGH-JKMN');
    expect(document.activeElement).toBe(s.find('copy'));
    await s.click('copy');
    expect(writeText).toHaveBeenCalledWith('ABCD-EFGH-JKMN');
    expect(s.find('enrollment-status')?.textContent).toBe('Há um código vigente.');
    expect(s.find('issue-code')?.textContent).toBe('Gerar novo código');
    await axeClean();
    await s.click('close');
    expect(s.text()).not.toContain('ABCD-EFGH-JKMN');
  });

  it('código some ao navegar para outra página da turma', async () => {
    const s = await start(PATH, {
      ...SETTINGS, [CODE]: { body: { workspaceId: 'w1', active: true, revision: 1, required: false, code: 'ABCD-EFGH-JKMN' } },
      'GET /facilitator/workspaces/w1/customers?offset=0': { body: { items: [], nextOffset: null } },
    });
    await s.click('issue-code');
    await s.click('confirm');
    await s.click('menu-customers');
    expect(s.text()).not.toContain('ABCD-EFGH-JKMN');
  });

  it('rotacionar e revogar pedem confirmação com o texto certo', async () => {
    const s = await start(PATH, {
      ...SETTINGS, [WS]: { body: workspaceBody({ modality: 'SHARED', enrollment: { active: true, revision: 1, required: true } }) },
      [REVOKE]: { body: { workspaceId: 'w1', active: false, revision: 2, required: true } },
    });
    expect(s.find('modality')?.textContent).toContain('Turma compartilhada: o código é obrigatório.');
    await s.click('issue-code');
    expect(s.find('confirm-question')?.textContent).toBe('Gerar um novo código? O atual deixa de valer agora.');
    await s.click('cancel');
    expect(s.find('dialog')).toBeNull();
    await s.click('revoke-code');
    expect(s.find('confirm-question')?.textContent).toBe('Revogar o código atual? Novas solicitações não poderão usá-lo.');
    await s.click('confirm');
    expect(s.calls.filter((c) => c.method === 'DELETE')).toHaveLength(1);
    expect(s.find('enrollment-status')?.textContent).toBe('Nenhum código vigente.');
    expect(s.find('dialog')).toBeNull();
  });

  it('turma arquivada na escrita: mensagem da área do facilitador', async () => {
    const s = await start(PATH, { ...SETTINGS, [CODE]: problem(409, 'WORKSPACE_ARCHIVED') });
    await s.click('issue-code');
    await s.click('confirm');
    expect(s.find('problem')?.textContent).toContain('Esta turma está arquivada: só consulta.');
  });
});

describe('relógio', () => {
  it('mostra a data sem conversão; confirma, envia a revisão e a data; a mesma data não envia', async () => {
    const s = await start(PATH, { ...SETTINGS, [SET_CLOCK]: clock('2031-01-01', 2) });
    expect(s.find('clock-date')?.textContent).toBe('Data atual: 15/06/2030');
    await s.fill({ 'new-date': '2030-06-15' });
    await s.click('change-clock');
    expect(s.find('dialog')).toBeNull();
    await s.fill({ 'new-date': '2031-01-01' });
    await s.click('change-clock');
    expect(s.find('confirm-question')?.textContent).toBe('Alterar a data do ambiente para 01/01/2031?');
    await s.click('confirm');
    expect(s.calls.filter((c) => c.method === 'PATCH')).toEqual([expect.objectContaining({ body: { baseRevision: 1, date: '2031-01-01' } })]);
    expect(s.find('clock-date')?.textContent).toBe('Data atual: 01/01/2031');
    expect(s.value('new-date')).toBe('');
    await axeClean();
  });

  // Data inexistente o próprio campo nativo zera; a unidade de business-date cobre o caso.
  it.each(['', '1999-12-31', '2100-01-01'])('%j recusada no cliente, com foco no campo', async (date) => {
    const s = await start(PATH, SETTINGS);
    await s.fill({ 'new-date': date });
    await s.click('change-clock');
    expect(s.find('error-new-date')?.textContent).toBe(date === '' ? 'Preencha este campo.' : 'Informe uma data de 01/01/2000 a 31/12/2099.');
    expect(document.activeElement).toBe(s.find('field-new-date'));
    expect(s.find('dialog')).toBeNull();
  });

  it('422 da API aparece no campo', async () => {
    const s = await start(PATH, { ...SETTINGS, [SET_CLOCK]: problem(422, 'CLOCK_DATE_INVALID') });
    await s.fill({ 'new-date': '2031-01-01' });
    await s.click('change-clock');
    await s.click('confirm');
    expect(s.find('error-new-date')?.textContent).toBe('Informe uma data de 01/01/2000 a 31/12/2099.');
  });

  it('passo acima de 366 dias recusado pela API aparece no campo, com foco (DEV-061)', async () => {
    const s = await start(PATH, { ...SETTINGS, [SET_CLOCK]: problem(422, 'CLOCK_STEP_TOO_LARGE') });
    await s.fill({ 'new-date': '2032-01-01' });
    await s.click('change-clock');
    await s.click('confirm');
    expect(s.calls.filter((c) => c.method === 'PATCH')).toHaveLength(1);
    expect(s.find('error-new-date')?.textContent).toBe('A data avança no máximo 366 dias por vez. Para ir mais longe, mude em etapas.');
    expect(document.activeElement).toBe(s.find('field-new-date'));
    expect(s.find('clock-date')?.textContent).toBe('Data atual: 15/06/2030');
  });

  it('conflito recarrega a data atual sem reenviar', async () => {
    const s = await start(PATH, { ...SETTINGS, [CLOCK]: [clock('2030-06-15', 1), clock('2032-03-03', 4)], [SET_CLOCK]: problem(409, 'CLOCK_CONFLICT') });
    await s.fill({ 'new-date': '2031-01-01' });
    await s.click('change-clock');
    await s.click('confirm');
    expect(s.find('problem')?.textContent).toContain('Outra sessão alterou esta configuração.');
    expect(s.find('clock-date')?.textContent).toBe('Data atual: 03/03/2032');
    expect(s.calls.filter((c) => c.method === 'PATCH')).toHaveLength(1);
  });

  it('confirmar duas vezes envia uma', async () => {
    const s = await start(PATH, { ...SETTINGS, [SET_CLOCK]: clock('2031-01-01', 2) });
    await s.fill({ 'new-date': '2031-01-01' });
    await s.click('change-clock');
    const button = s.find('confirm');
    button?.click();
    button?.click();
    await s.click('confirm');
    expect(s.calls.filter((c) => c.method === 'PATCH')).toHaveLength(1);
  });
});

describe('turma arquivada', () => {
  it('mostra o aviso, as configurações vigentes e nenhuma ação de escrita', async () => {
    const s = await start(PATH, { ...SETTINGS, [WS]: { body: workspaceBody({ status: 'ARCHIVED' }) } });
    expect(s.find('workspace-archived')?.textContent).toBe('Esta turma está arquivada: só consulta.');
    expect(s.find('mode-automatic')?.matches(':disabled')).toBe(true);
    for (const id of ['save-policy', 'issue-code', 'revoke-code', 'change-clock']) {
      expect(s.find(id), id).toBeNull();
    }
    expect(s.find('clock-date')?.textContent).toBe('Data atual: 15/06/2030');
    await axeClean();
  });
});
