import axe from 'axe-core';
import { flushPromises } from '@vue/test-utils';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { NOTIFICATION_POLL_MS } from '../support/notifications';
import { type Answer, problem, sessionBody, start } from './support';

const AUTH = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const N1 = '11111111-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const N2 = '22222222-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const COUNT = 'GET /notifications/unread-count';
const LIST = 'GET /notifications';
const ME = { 'GET /auth/me': { body: sessionBody('CUSTOMER') } };

const notification = (extra: Record<string, unknown> = {}) => ({
  notificationId: N1, type: 'OCCURRENCE_UPCOMING', authorizationId: AUTH, occurrenceId: 'o1', competence: '2027-02', dueDate: '2027-02-05',
  amount: '10.00', currency: 'BRL', rejectionReason: null, createdAt: '2027-02-04T12:00:00.000Z', readAt: null, ...extra,
});
const page = (items: unknown[], nextCursor: string | null = null): Answer => ({ body: { items, nextCursor } });
const count = (unread: number): Answer => ({ body: { unread } });
const detail = {
  [`GET /pix/automatic/authorizations/${AUTH}`]: {
    body: {
      authorizationId: AUTH, role: 'PAYER', status: 'ACTIVE', statusChangedBy: 'PAYER', frequency: 'MONTHLY', description: 'Academia', defaultAmount: '10.00',
      suggestedLimit: '20.00', approvedLimit: '15.00', currency: 'BRL', dueDay: 5, startDate: '2027-01-10', endDate: null,
      counterpart: { name: 'Bruno Lima', document: null }, createdAt: '2027-01-01T12:00:00.000Z', statusChangedAt: '2027-01-02T12:00:00.000Z',
    },
  },
  [`GET /pix/automatic/authorizations/${AUTH}/occurrences`]: page([]),
};

type Screen = Awaited<ReturnType<typeof start>>;
const countCalls = (s: Screen) => s.calls.filter((c) => c.path === '/notifications/unread-count').length;

let visibility: DocumentVisibilityState = 'visible';
Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => visibility });
async function setVisibility(state: DocumentVisibilityState): Promise<void> {
  visibility = state;
  document.dispatchEvent(new Event('visibilitychange'));
  await flushPromises();
}

afterEach(() => {
  vi.useRealTimers();
  visibility = 'visible';
});

describe('contagem de não lidas (P6)', () => {
  it('consulta ao entrar e a cada 30 s; mostra e anuncia sem interromper', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    const s = await start('/inicio/notificacoes', { ...ME, [COUNT]: [count(2), count(3)], [LIST]: page([]) });
    expect(s.find('unread-count')?.textContent).toBe('2');
    expect(s.find('nav-notifications')?.textContent?.replace(/\s+/g, ' ').trim()).toBe('Notificações 2 não lidas');
    expect(s.find('nav-notifications')?.hasAttribute('aria-label')).toBe(false);
    expect(s.find('unread-announcement')?.textContent).toBe('Notificações, 2 não lidas');
    expect(s.find('unread-announcement')?.getAttribute('aria-live')).toBe('polite');
    expect(countCalls(s)).toBe(1);
    vi.advanceTimersByTime(NOTIFICATION_POLL_MS - 1);
    await flushPromises();
    expect(countCalls(s)).toBe(1);
    vi.advanceTimersByTime(1);
    await flushPromises();
    expect(countCalls(s)).toBe(2);
    expect(s.find('unread-count')?.textContent).toBe('3');
  });

  it('aba oculta não consulta; ao voltar, consulta na hora', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    const s = await start('/inicio/notificacoes', { ...ME, [COUNT]: [count(1), count(4)], [LIST]: page([]) });
    await setVisibility('hidden');
    vi.advanceTimersByTime(NOTIFICATION_POLL_MS * 3);
    await flushPromises();
    expect(countCalls(s)).toBe(1);
    await setVisibility('visible');
    expect(countCalls(s)).toBe(2);
    expect(s.find('unread-count')?.textContent).toBe('4');
  });

  it('falha mantém o último valor, sem mensagem; zero não mostra o número', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    const s = await start('/inicio/notificacoes', { ...ME, [COUNT]: [count(5), 'network', count(0)], [LIST]: page([]) });
    vi.advanceTimersByTime(NOTIFICATION_POLL_MS);
    await flushPromises();
    expect(s.find('unread-count')?.textContent).toBe('5');
    expect(s.text()).not.toContain('indisponível');
    vi.advanceTimersByTime(NOTIFICATION_POLL_MS);
    await flushPromises();
    expect(s.find('unread-count')).toBeNull();
    expect(s.find('nav-notifications')?.textContent?.trim()).toBe('Notificações');
    expect(s.find('unread-announcement')?.textContent).toBe('Notificações, nenhuma não lida');
  });

  it('para ao sair: sem indicador e sem novas consultas', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    const s = await start('/inicio/notificacoes', { ...ME, [COUNT]: count(2), [LIST]: page([]), 'POST /auth/logout': { status: 204 } });
    await s.click('logout');
    const before = countCalls(s);
    vi.advanceTimersByTime(NOTIFICATION_POLL_MS * 2);
    await flushPromises();
    expect(countCalls(s)).toBe(before);
    expect(s.find('nav-notifications')).toBeNull();
  });

  it('facilitador não consulta nem vê o indicador', async () => {
    const s = await start('/facilitador/workspaces', { 'GET /auth/me': { body: sessionBody('FACILITATOR') }, 'GET /facilitator/workspaces?offset=0': { body: { items: [], nextOffset: null } } });
    expect(countCalls(s)).toBe(0);
    expect(s.find('nav-notifications')).toBeNull();
  });
});

describe('lista de notificações (P5)', () => {
  it('texto montado pela interface, não lida destacada, tipo desconhecido genérico; sem dados pessoais', async () => {
    const s = await start('/inicio/notificacoes', {
      ...ME, [COUNT]: count(2),
      [LIST]: page([
        notification(),
        notification({ notificationId: N2, type: 'AUTHORIZATION_APPROVED', occurrenceId: null, competence: null, dueDate: null, amount: null, readAt: '2027-02-04T13:00:00.000Z' }),
        notification({ notificationId: 'n3', type: 'SOMETHING_NEW', occurrenceId: null, competence: null, dueDate: null, amount: null }),
      ]),
    });
    expect(s.all('notification-text').map((e) => e.textContent)).toEqual([
      'Pagamento de R$ 10,00 da competência 02/2027 vence em 05/02/2027.',
      'Sua solicitação de PIX Automático foi aprovada pelo pagador.',
      'Há uma atualização numa autorização de PIX Automático.',
    ]);
    expect(s.all('notification').map((e) => e.classList.contains('unread'))).toEqual([true, false, true]);
    expect(s.all('notification-unread')).toHaveLength(2);
    const result = await axe.run(document.body, { rules: { 'color-contrast': { enabled: false } } });
    expect(result.violations.map((v) => v.id)).toEqual([]);
  });

  it('filtro de não lidas vai à API; vazio com o aviso certo; cursor só repassado', async () => {
    const s = await start('/inicio/notificacoes', {
      ...ME, [COUNT]: count(0), [LIST]: page([notification()], 'c-2'), [`${LIST}?cursor=c-2`]: page([]), [`${LIST}?unread=true`]: page([]),
    });
    await s.click('load-more');
    expect(s.calls.some((c) => c.path === '/notifications?cursor=c-2')).toBe(true);
    s.find<HTMLInputElement>('field-unread-only')?.click();
    await flushPromises();
    expect(s.calls.some((c) => c.path === '/notifications?unread=true')).toBe(true);
    expect(s.find('notifications-empty')?.textContent).toBe('Nenhuma notificação não lida.');
  });

  it('abrir marca como lida, atualiza a contagem e leva à autorização', async () => {
    const s = await start('/inicio/notificacoes', {
      ...ME, ...detail, [COUNT]: [count(1), count(0)], [LIST]: page([notification()]),
      [`POST /notifications/${N1}/read`]: { body: notification({ readAt: '2027-02-04T14:00:00.000Z' }) },
    });
    await s.click('notification-open');
    expect(s.calls.filter((c) => c.method === 'POST' && c.path === `/notifications/${N1}/read`)).toHaveLength(1);
    expect(s.path()).toBe(`/inicio/pix/automatico/${AUTH}`);
    expect(s.find('unread-count')).toBeNull();
  });

  it('já lida não marca de novo; falha na marcação não impede a navegação', async () => {
    const read = await start('/inicio/notificacoes', { ...ME, ...detail, [COUNT]: count(0), [LIST]: page([notification({ readAt: '2027-02-04T14:00:00.000Z' })]) });
    await read.click('notification-open');
    expect(read.calls.some((c) => c.method === 'POST')).toBe(false);
    expect(read.path()).toBe(`/inicio/pix/automatico/${AUTH}`);

    const failing = await start('/inicio/notificacoes', { ...ME, ...detail, [COUNT]: count(1), [LIST]: page([notification()]), [`POST /notifications/${N1}/read`]: problem(503, 'TEMPORARY_UNAVAILABLE') });
    await failing.click('notification-open');
    expect(failing.path()).toBe(`/inicio/pix/automatico/${AUTH}`);
  });

  it('marcar todas: explícito, idempotente, recarrega a lista e a contagem; foco no aviso', async () => {
    const s = await start('/inicio/notificacoes', {
      ...ME, [COUNT]: [count(2), count(0)],
      [LIST]: [page([notification(), notification({ notificationId: N2 })]), page([notification({ readAt: '2027-02-04T14:00:00.000Z' }), notification({ notificationId: N2, readAt: '2027-02-04T14:00:00.000Z' })])],
      'POST /notifications/read-all': [{ body: { updated: 2 } }, { body: { updated: 0 } }],
    });
    await s.click('read-all');
    expect(s.find('read-all-result')?.textContent).toBe('2 notificações marcadas como lidas.');
    expect(document.activeElement).toBe(s.find('read-all-result'));
    expect(s.all('notification-unread')).toHaveLength(0);
    expect(s.find('unread-count')).toBeNull();
    await s.click('read-all');
    expect(s.find('read-all-result')?.textContent).toBe('Não havia notificações não lidas.');
  });
});
