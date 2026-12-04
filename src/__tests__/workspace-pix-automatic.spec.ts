// DEV-061: PIX Automático da turma pelo facilitador (processamento, varredura, competências e nova série).
import axe from 'axe-core';
import { describe, expect, it } from 'vitest';
import { type Answer, problem, sessionBody, start, workspaceBody } from './support';

const FACILITATOR = { 'GET /auth/me': { body: sessionBody('FACILITATOR') } };
const CUSTOMER = { 'GET /auth/me': { body: sessionBody('CUSTOMER') }, 'GET /notifications/unread-count': { body: { unread: 0 } } };
const W = '/facilitator/workspaces/w1';
const PAGE = '/facilitador/workspaces/w1/pix-automatico';
const STATE = `GET ${W}/scheduler`;
const PAUSE = `POST ${W}/scheduler/pause`;
const RESUME = `POST ${W}/scheduler/resume`;
const RESCAN = `POST ${W}/scheduler/rescan`;
const LIST = `GET ${W}/pix/automatic/occurrences`;
const OCC = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const OCC2 = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const OP = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const RETRY = `POST ${W}/pix/automatic/occurrences/${OCC}/retry`;

const scheduler = (extra: Record<string, unknown> = {}): Answer => ({
  body: { workspaceId: 'w1', paused: false, changedAt: null, lastCycleAt: '2027-02-05T12:00:00.000Z', activeClaims: 0, ...extra },
});
const recovery = (extra: Record<string, unknown> = {}) => ({
  series: 1, attempts: 3, lastFailureClass: 'TIMEOUT', lastFailureAt: '2027-02-05T12:00:00.000Z', nextAttemptAt: null, suspended: true, suspensionReason: 'EXHAUSTED', ...extra,
});
const occurrence = (extra: Record<string, unknown> = {}) => ({
  occurrenceId: OCC, authorizationId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', competence: '2027-02', dueDate: '2027-02-05', amount: '1234.50', currency: 'BRL',
  status: 'DUE', statusChangedBy: null, createdAt: '2027-01-02T12:00:00.000Z', statusChangedAt: null, amountChangedAt: null, operationId: null, rejectionReason: null,
  recovery: null, authorization: { description: 'Academia', payerEmail: 'pagador@example.test', receiverEmail: 'recebedor@example.test' }, ...extra,
});
const page = (items: unknown[], nextCursor: string | null = null): Answer => ({ body: { items, nextCursor } });
const routes = (extra: Record<string, Answer | Answer[]> = {}) => ({
  ...FACILITATOR, [`GET ${W}`]: { body: workspaceBody() }, [STATE]: scheduler(), [LIST]: page([]), ...extra,
});

async function axeClean(): Promise<void> {
  const result = await axe.run(document.body, { rules: { 'color-contrast': { enabled: false } } });
  expect(result.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
}

type Screen = Awaited<ReturnType<typeof start>>;
const sent = (s: Screen, key: string) => s.calls.filter((c) => `${c.method} ${c.path}` === key);

describe('PIX Automático da turma (facilitador)', () => {
  it('menu leva à página; estado do processamento e lista vazia', async () => {
    const s = await start('/facilitador/workspaces/w1', routes());
    await s.click('menu-pix-automatic');
    expect(s.path()).toBe(PAGE);
    expect(document.title).toContain('PIX Automático da turma');
    expect(s.find('processing-status')?.textContent).toBe('Ativo');
    expect(s.find('processing-last-cycle')?.textContent).toBe('05/02/2027, 09:00');
    expect(s.find('processing-claims')?.textContent).toBe('0');
    expect(s.find('processing-pause')).not.toBeNull();
    expect(s.find('processing-resume')).toBeNull();
    expect(s.find('fac-occurrences-empty')?.textContent).toBe('Nenhuma competência na turma.');
    await axeClean();
  });

  it('sem ciclo ainda e pausado', async () => {
    const s = await start(PAGE, routes({ [STATE]: scheduler({ paused: true, changedAt: '2027-02-01T12:00:00.000Z', lastCycleAt: null }) }));
    expect(s.find('processing-status')?.textContent).toBe('Pausado: nenhuma execução nova começa até a retomada.');
    expect(s.find('processing-last-cycle')?.textContent).toBe('Nenhum ciclo ainda');
    expect(s.find('processing-pause')).toBeNull();
    expect(s.find('processing-resume')).not.toBeNull();
  });

  it('pausar pede confirmação; Voltar não envia', async () => {
    const s = await start(PAGE, routes({ [STATE]: scheduler({ activeClaims: 2 }) }));
    await s.click('processing-pause');
    expect(s.find('dialog')).not.toBeNull();
    expect(s.find('dialog-question')?.textContent).toBe('Nenhuma execução nova começa até a retomada. As 2 execuções em curso terminam normalmente.');
    await axeClean();
    await s.click('dialog-cancel');
    expect(s.find('dialog')).toBeNull();
    expect(sent(s, PAUSE)).toHaveLength(0);
  });

  it('pausar confirmado relê o estado e anuncia com foco', async () => {
    const s = await start(PAGE, routes({ [STATE]: [scheduler(), scheduler({ paused: true, changedAt: '2027-02-06T12:00:00.000Z' })], [PAUSE]: scheduler({ paused: true, changedAt: '2027-02-06T12:00:00.000Z' }) }));
    await s.click('processing-pause');
    await s.click('dialog-confirm');
    expect(sent(s, PAUSE)).toHaveLength(1);
    expect(sent(s, PAUSE)[0]?.token).not.toBeNull();
    expect(s.find('dialog')).toBeNull();
    expect(s.find('fac-action-result')?.textContent?.trim()).toBe('Processamento pausado.');
    expect(document.activeElement).toBe(s.find('fac-action-result'));
    expect(s.find('processing-resume')).not.toBeNull();
    expect(sent(s, STATE)).toHaveLength(2);
  });

  it('retomar confirmado', async () => {
    const s = await start(PAGE, routes({ [STATE]: [scheduler({ paused: true }), scheduler()], [RESUME]: scheduler() }));
    await s.click('processing-resume');
    expect(s.find('dialog-question')?.textContent).toBe('As competências vencidas voltam a ser pagas no próximo ciclo, pelas regras de sempre.');
    await s.click('dialog-confirm');
    expect(sent(s, RESUME)).toHaveLength(1);
    expect(s.find('fac-action-result')?.textContent?.trim()).toBe('Processamento retomado.');
    expect(s.find('processing-status')?.textContent).toBe('Ativo');
  });

  it('confirmação clicada duas vezes envia uma vez', async () => {
    const s = await start(PAGE, routes({ [PAUSE]: scheduler({ paused: true }) }));
    await s.click('processing-pause');
    const confirm = s.find('dialog-confirm');
    confirm?.click();
    confirm?.click();
    await s.click('processing-refresh');
    expect(sent(s, PAUSE)).toHaveLength(1);
  });

  it('varredura sem confirmação mostra as contagens; pausada, avisa que nada será pago', async () => {
    const s = await start(PAGE, routes({ [STATE]: scheduler({ paused: true }), [RESCAN]: { body: { generated: 2, due: 1, scheduled: 0 } } }));
    const button = s.find('processing-rescan');
    button?.click();
    button?.click();
    await s.click('processing-claims');
    expect(sent(s, RESCAN)).toHaveLength(1);
    expect(s.find('dialog')).toBeNull();
    expect(s.find('fac-action-result')?.textContent).toContain('Varredura feita: 2 competência(s) gerada(s), 1 vencida(s) e 0 agendada(s).');
    expect(s.find('fac-action-note')?.textContent).toBe('A turma está pausada: nada será pago até a retomada.');
    expect(document.activeElement).toBe(s.find('fac-action-result'));
  });

  it('varredura ativa não mostra a nota de pausa', async () => {
    const s = await start(PAGE, routes({ [RESCAN]: { body: { generated: 0, due: 0, scheduled: 0 } } }));
    await s.click('processing-rescan');
    expect(s.find('fac-action-result')).not.toBeNull();
    expect(s.find('fac-action-note')).toBeNull();
  });

  it('lista com partes por e-mail, série técnica, filtro e cursor', async () => {
    const completed = occurrence({ occurrenceId: OCC2, competence: '2027-01', status: 'COMPLETED', operationId: OP, recovery: recovery({ suspended: false, suspensionReason: null, attempts: 1, nextAttemptAt: null, lastFailureClass: 'CONTENTION' }) });
    const s = await start(PAGE, routes({
      [LIST]: page([occurrence({ recovery: recovery() })], 'k1'),
      [`${LIST}?cursor=k1`]: page([completed]),
      [`${LIST}?status=REJECTED`]: page([]),
    }));
    expect(s.all('fac-occurrence')).toHaveLength(1);
    expect(s.find('fac-occurrence-competence')?.textContent).toBe('02/2027');
    expect(s.find('fac-occurrence-parties')?.textContent).toContain('Academia');
    expect(s.find('fac-occurrence-parties')?.textContent).toContain('De pagador@example.test para recebedor@example.test');
    expect(s.find('fac-occurrence-amount')?.textContent).toContain('1.234,50');
    expect(s.find('fac-occurrence-recovery')?.textContent).toContain('Série 1, 3 falha(s); última: tempo esgotado');
    expect(s.find('fac-occurrence-suspended')?.textContent?.trim()).toBe('Suspensa: tentativas esgotadas.');
    expect(s.find('fac-occurrence-retry')?.getAttribute('aria-label')).toBe('Pedir nova série para a competência 02/2027');
    await s.click('load-more');
    expect(s.all('fac-occurrence')).toHaveLength(2);
    expect(s.all('fac-occurrence-retry')).toHaveLength(1);
    expect(s.all('fac-occurrence-operation')[0]?.textContent).toContain(OP);
    expect(s.all('fac-occurrence-recovery')[1]?.textContent).toContain('disputa com outra operação');
    expect(s.find('load-more')).toBeNull();
    await axeClean();
    const select = s.find<HTMLSelectElement>('field-fac-occurrence-status');
    if (select !== null) {
      select.value = 'REJECTED';
      select.dispatchEvent(new Event('change'));
    }
    await s.click('fac-occurrence-filter-apply');
    expect(sent(s, `${LIST}?status=REJECTED`)).toHaveLength(1);
    expect(s.find('fac-occurrences-empty')?.textContent).toBe('Nenhuma competência na situação escolhida.');
  });

  it('sem falhas mostra "Nenhuma falha" e não oferece nova série', async () => {
    const s = await start(PAGE, routes({ [LIST]: page([occurrence(), occurrence({ occurrenceId: OCC2, recovery: recovery({ suspended: false, suspensionReason: null, nextAttemptAt: '2027-02-05T12:05:00.000Z' }) })]) }));
    expect(s.all('fac-occurrence-recovery')[0]?.textContent?.trim()).toBe('Nenhuma falha');
    expect(s.all('fac-occurrence-recovery')[1]?.textContent).toContain('Próxima tentativa em 05/02/2027, 09:05.');
    expect(s.find('fac-occurrence-retry')).toBeNull();
  });

  it('nova série confirmada relê a lista e anuncia', async () => {
    const s = await start(PAGE, routes({
      [LIST]: [page([occurrence({ recovery: recovery() })]), page([occurrence({ recovery: recovery({ series: 2, attempts: 0, suspended: false, suspensionReason: null, nextAttemptAt: '2027-02-05T12:05:00.000Z' }) })])],
      [RETRY]: { body: occurrence({ recovery: recovery({ series: 2, attempts: 0, suspended: false, suspensionReason: null, nextAttemptAt: '2027-02-05T12:05:00.000Z' }) }) },
    }));
    await s.click('fac-occurrence-retry');
    expect(s.find('dialog')?.textContent).toContain('Nova série para a competência 02/2027?');
    expect(s.find('dialog-question')?.textContent).toContain('pode terminar pago ou não pago');
    await s.click('dialog-confirm');
    expect(sent(s, RETRY)).toHaveLength(1);
    expect(s.find('fac-action-result')?.textContent?.trim()).toBe('Nova série pedida. A próxima tentativa acontece no próximo ciclo.');
    expect(s.find('fac-occurrence-retry')).toBeNull();
    expect(s.find('fac-occurrence-recovery')?.textContent).toContain('Série 2');
  });

  it('nova série recusada por estado relê e explica, sem repetir', async () => {
    const s = await start(PAGE, routes({
      [LIST]: [page([occurrence({ recovery: recovery() })]), page([occurrence({ status: 'COMPLETED', operationId: OP })])],
      [RETRY]: problem(409, 'INVALID_STATE_TRANSITION'),
    }));
    await s.click('fac-occurrence-retry');
    await s.click('dialog-confirm');
    expect(sent(s, RETRY)).toHaveLength(1);
    expect(s.find('dialog')).toBeNull();
    expect(s.find('fac-action-result')?.textContent?.trim()).toBe('Esta competência já não estava suspensa. Mostramos a situação atual.');
    expect(s.find('fac-occurrence-retry')).toBeNull();
    expect(s.find('problem')).toBeNull();
  });

  it('turma arquivada: recusa da API aparece', async () => {
    const s = await start(PAGE, routes({ [PAUSE]: problem(409, 'WORKSPACE_ARCHIVED'), [RESCAN]: problem(409, 'WORKSPACE_ARCHIVED') }));
    await s.click('processing-pause');
    await s.click('dialog-confirm');
    expect(s.find('problem')?.textContent).toContain('Esta turma está arquivada: só consulta.');
    await s.click('processing-rescan');
    expect(s.find('problem')?.textContent).toContain('Esta turma está arquivada: só consulta.');
    expect(s.find('fac-action-result')).toBeNull();
  });

  it('cliente não vê a página nem chama a API da turma', async () => {
    const s = await start(PAGE, CUSTOMER);
    expect(s.text()).toContain('Você não tem acesso a esta página.');
    expect(s.find('processing-state')).toBeNull();
    expect(s.calls.some((c) => c.path.startsWith(W))).toBe(false);
  });

  it('recusa de acesso pela API é mostrada: a tela não decide', async () => {
    const s = await start(PAGE, routes({ [STATE]: problem(403, 'ACCESS_DENIED') }));
    expect(s.find('problem')?.textContent).toContain('não tem acesso');
    expect(s.find('processing-state')).toBeNull();
    expect(s.find('processing-pause')).toBeNull();
  });
});
