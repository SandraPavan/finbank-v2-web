import axe from 'axe-core';
import { describe, expect, it, vi } from 'vitest';
import type { AppNotification, PixAutomaticAuthorization, PixAutomaticOccurrence } from '../api/api';
import { authorizationActions, canAdjust, formatCompetence, notificationText } from '../support/pix-automatic';
import { type Answer, problem, sessionBody, start } from './support';

const CUSTOMER = { 'GET /auth/me': { body: sessionBody('CUSTOMER') }, 'GET /notifications/unread-count': { body: { unread: 0 } } };
const AUTH = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const OCC = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const OP = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const LIST = 'GET /pix/automatic/authorizations';
const REQUEST = 'POST /pix/automatic/authorizations';
const DETAIL = `GET /pix/automatic/authorizations/${AUTH}`;
const OCCURRENCES = `GET /pix/automatic/authorizations/${AUTH}/occurrences`;
const IDEM = /^[A-Za-z0-9_-]{22}$/;

const authorization = (extra: Record<string, unknown> = {}) => ({
  authorizationId: AUTH, role: 'PAYER', status: 'PENDING', statusChangedBy: null, frequency: 'MONTHLY', description: 'Academia', defaultAmount: '10.00',
  suggestedLimit: '20.00', approvedLimit: null, currency: 'BRL', dueDay: 5, startDate: '2027-01-10', endDate: null,
  counterpart: { name: 'Bruno Lima', document: '***.982.247-**' }, createdAt: '2027-01-01T12:00:00.000Z', statusChangedAt: null, ...extra,
});
const occurrence = (extra: Record<string, unknown> = {}) => ({
  occurrenceId: OCC, authorizationId: AUTH, competence: '2027-02', dueDate: '2027-02-05', amount: '10.00', currency: 'BRL', status: 'SCHEDULED',
  statusChangedBy: null, createdAt: '2027-01-02T12:00:00.000Z', statusChangedAt: null, amountChangedAt: null, operationId: null, rejectionReason: null, ...extra,
});
const page = (items: unknown[], nextCursor: string | null = null): Answer => ({ body: { items, nextCursor } });
const detail = (extra: Record<string, unknown> = {}, occurrences: unknown[] = []) => ({
  ...CUSTOMER, [DETAIL]: { body: authorization(extra) } as Answer, [OCCURRENCES]: page(occurrences) as Answer | Answer[],
});

async function axeClean(): Promise<void> {
  const result = await axe.run(document.body, { rules: { 'color-contrast': { enabled: false } } });
  expect(result.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
}

type Screen = Awaited<ReturnType<typeof start>>;
const sent = (s: Screen, key: string) => s.calls.filter((c) => `${c.method} ${c.path.split('?')[0] ?? ''}` === key);

describe('apoio', () => {
  const a = (role: string, status: string) => authorization({ role, status }) as unknown as PixAutomaticAuthorization;
  it('ações pelo papel e pelo estado (P2)', () => {
    expect(authorizationActions(a('PAYER', 'PENDING'))).toEqual({ decide: true, cancel: false });
    expect(authorizationActions(a('RECEIVER', 'PENDING'))).toEqual({ decide: false, cancel: true });
    expect(authorizationActions(a('PAYER', 'ACTIVE'))).toEqual({ decide: false, cancel: true });
    expect(authorizationActions(a('RECEIVER', 'ACTIVE'))).toEqual({ decide: false, cancel: true });
    for (const status of ['REJECTED', 'CANCELLED', 'EXPIRED']) {
      expect(authorizationActions(a('PAYER', status))).toEqual({ decide: false, cancel: false });
      expect(authorizationActions(a('RECEIVER', status))).toEqual({ decide: false, cancel: false });
    }
  });

  it('ajuste só pelo recebedor, só em SCHEDULED ou DUE', () => {
    const o = (status: string) => occurrence({ status }) as unknown as PixAutomaticOccurrence;
    expect(canAdjust(a('RECEIVER', 'ACTIVE'), o('SCHEDULED'))).toBe(true);
    expect(canAdjust(a('RECEIVER', 'ACTIVE'), o('DUE'))).toBe(true);
    expect(canAdjust(a('PAYER', 'ACTIVE'), o('DUE'))).toBe(false);
    for (const status of ['PROCESSING', 'COMPLETED', 'REJECTED', 'CANCELLED']) {
      expect(canAdjust(a('RECEIVER', 'ACTIVE'), o(status))).toBe(false);
    }
  });

  it('competência e texto das notificações só com tipo e referências (P5)', () => {
    expect(formatCompetence('2027-02')).toBe('02/2027');
    const n = (type: string, extra: Partial<AppNotification> = {}): AppNotification => ({
      notificationId: 'n', type, authorizationId: AUTH, competence: '2027-02', dueDate: '2027-02-05', amount: '1234.50', rejectionReason: null,
      createdAt: '2027-02-04T12:00:00.000Z', readAt: null, ...extra,
    }) as AppNotification;
    expect(notificationText(n('OCCURRENCE_UPCOMING'))).toBe('Pagamento de R$ 1.234,50 da competência 02/2027 vence em 05/02/2027.');
    expect(notificationText(n('OCCURRENCE_COMPLETED'))).toBe('Pagamento de R$ 1.234,50 da competência 02/2027 concluído.');
    expect(notificationText(n('OCCURRENCE_REJECTED', { rejectionReason: 'INSUFFICIENT_FUNDS' }))).toBe('Pagamento de R$ 1.234,50 da competência 02/2027 não realizado: saldo insuficiente do pagador.');
    expect(notificationText(n('AUTHORIZATION_REQUESTED'))).toBe('Você recebeu um pedido de autorização de PIX Automático.');
    expect(notificationText(n('AUTHORIZATION_CANCELLED'))).toBe('Uma autorização de PIX Automático foi cancelada pela outra parte.');
    expect(notificationText(n('UNKNOWN'))).toBe('Há uma atualização numa autorização de PIX Automático.');
  });
});

describe('lista de autorizações', () => {
  it('a área do cliente leva ao PIX Automático e às notificações', async () => {
    const s = await start('/inicio', { ...CUSTOMER, 'GET /accounts/me': { body: { accountId: 'a1', status: 'ACTIVE', integrityHold: false, balance: '0.00', currency: 'BRL' } }, 'GET /accounts/me/statement': page([]) });
    expect(s.find('pix-automatic-link')?.getAttribute('href')).toBe('/inicio/pix/automatico');
    expect(s.find('notifications-link')?.getAttribute('href')).toBe('/inicio/notificacoes');
  });

  it('papel, outra parte mascarada, situação e limite como a API devolve; filtros vão à API; cursor só repassado', async () => {
    const s = await start('/inicio/pix/automatico', {
      ...CUSTOMER,
      [LIST]: page([authorization(), authorization({ authorizationId: 'x', role: 'RECEIVER', status: 'ACTIVE', approvedLimit: '15.00' })], 'c-2'),
      [`${LIST}?cursor=c-2`]: page([]),
      [`${LIST}?role=PAYER&status=ACTIVE`]: page([]),
    });
    expect(s.all('authorization-role').map((e) => e.textContent)).toEqual(['Você paga', 'Você recebe']);
    expect(s.all('authorization-counterpart').map((e) => e.textContent)).toEqual(['Bruno Lima', 'Bruno Lima']);
    expect(s.all('authorization-status').map((e) => e.textContent)).toEqual(['Aguardando decisão do pagador', 'Ativa']);
    expect(s.all('authorization-limit').map((e) => e.textContent)).toEqual(['R$ 20,00 (sugerido)', 'R$ 15,00']);
    expect(s.find('authorization-details')?.getAttribute('href')).toBe(`/inicio/pix/automatico/${AUTH}`);
    await s.click('load-more');
    expect(s.calls.some((c) => c.path === '/pix/automatic/authorizations?cursor=c-2')).toBe(true);
    const role = s.find<HTMLSelectElement>('field-auto-role');
    const status = s.find<HTMLSelectElement>('field-auto-status');
    if (role === null || status === null) {
      throw new Error('filtros ausentes');
    }
    role.value = 'PAYER';
    role.dispatchEvent(new Event('change'));
    status.value = 'ACTIVE';
    status.dispatchEvent(new Event('change'));
    await s.click('authorization-filter-apply');
    expect(s.find('authorizations-empty')?.textContent).toBe('Nenhuma autorização no filtro escolhido.');
    await axeClean();
  });

  it('sem autorizações: aviso e caminho para pedir', async () => {
    const s = await start('/inicio/pix/automatico', { ...CUSTOMER, [LIST]: page([]) });
    expect(s.find('authorizations-empty')?.textContent).toBe('Nenhuma autorização de PIX Automático ainda.');
    expect(s.find('pix-automatic-new-link')?.getAttribute('href')).toBe('/inicio/pix/automatico/nova');
  });

  it('só para cliente: facilitador vê sem acesso; sem sessão vai para a entrada', async () => {
    const facilitator = await start('/inicio/pix/automatico', { 'GET /auth/me': { body: sessionBody('FACILITATOR') } });
    expect(facilitator.find('message')?.textContent).toContain('não tem acesso');
    expect(facilitator.calls.some((c) => c.path.startsWith('/pix/automatic') || c.path.startsWith('/notifications'))).toBe(false);
    const anonymous = await start('/inicio/notificacoes', { 'GET /auth/me': problem(401, 'AUTH_SESSION_REQUIRED') });
    expect(anonymous.path()).toBe('/');
  });
});

describe('solicitação pelo recebedor', () => {
  const created = (status = 201): Answer => ({ status, body: authorization({ role: 'RECEIVER' }) });
  async function fill(s: Screen, values: Record<string, string> = {}): Promise<void> {
    s.find<HTMLInputElement>('auto-type-CPF')?.click();
    await s.fill({
      'auto-payer-key': '529.982.247-25', 'auto-description': ' Academia ', 'auto-default-amount': '10', 'auto-suggested-limit': '20,5',
      'auto-due-day': '5', 'auto-start-date': '2027-01-10', 'auto-end-date': '', ...values,
    });
  }

  it('campos conferidos antes da API, com foco no primeiro erro', async () => {
    const s = await start('/inicio/pix/automatico/nova', CUSTOMER);
    await s.submit();
    expect(s.find('error-auto-type')?.textContent).toBe('Escolha o tipo de chave.');
    await fill(s, { 'auto-payer-key': '123', 'auto-suggested-limit': '9,99', 'auto-due-day': '32', 'auto-end-date': '2027-01-09' });
    await s.submit();
    expect(s.find('error-auto-payer-key')?.textContent).toBe('Confira a chave no formato do tipo escolhido.');
    expect(s.find('error-auto-suggested-limit')?.textContent).toBe('O limite sugerido não pode ser menor que o valor padrão.');
    expect(s.find('error-auto-due-day')?.textContent).toBe('Informe um dia de 1 a 31.');
    expect(s.find('error-auto-end-date')?.textContent).toBe('A data final não pode ser anterior à inicial.');
    expect(document.activeElement).toBe(s.find('field-auto-payer-key'));
    expect(sent(s, REQUEST)).toHaveLength(0);
  });

  it('envio com termos normalizados e sem data final; resultado com link; foco no resultado', async () => {
    const s = await start('/inicio/pix/automatico/nova', { ...CUSTOMER, [REQUEST]: created() });
    await fill(s);
    await s.submit();
    const [call] = sent(s, REQUEST);
    expect(call?.body).toEqual({ payerKeyType: 'CPF', payerKey: '529.982.247-25', description: 'Academia', defaultAmount: '10.00', suggestedLimit: '20.50', dueDay: 5, startDate: '2027-01-10' });
    expect(call?.idempotencyKey).toMatch(IDEM);
    expect(s.find('auto-requested')?.textContent).toBe('Solicitação enviada. Aguarde a decisão do pagador.');
    expect(s.find('auto-result-link')?.getAttribute('href')).toBe(`/inicio/pix/automatico/${AUTH}`);
    expect(document.activeElement).toBe(s.find('auto-request-result'));
    await axeClean();
  });

  it('com data final, ela vai no corpo', async () => {
    const s = await start('/inicio/pix/automatico/nova', { ...CUSTOMER, [REQUEST]: created() });
    await fill(s, { 'auto-end-date': '2027-12-31' });
    await s.submit();
    expect(sent(s, REQUEST)[0]?.body).toMatchObject({ endDate: '2027-12-31' });
  });

  it('sem resposta: aviso, nova tentativa com a mesma chave devolve a registrada (200); mudar o pedido troca a chave', async () => {
    const s = await start('/inicio/pix/automatico/nova', { ...CUSTOMER, [REQUEST]: ['network', created(200), 'network', created()] });
    await fill(s);
    await s.submit();
    expect(s.find('auto-unknown')?.textContent).toContain('pode ter sido registrada');
    await s.submit();
    const [first, second] = sent(s, REQUEST);
    expect(second?.idempotencyKey).toBe(first?.idempotencyKey);
    expect(s.find('auto-requested')?.textContent).toBe('Esta solicitação já tinha sido registrada; nada foi feito de novo.');
    await s.submit();
    await fill(s, { 'auto-description': 'Outra' });
    await s.submit();
    const [, , third, fourth] = sent(s, REQUEST);
    expect(third?.idempotencyKey).not.toBe(second?.idempotencyKey);
    expect(fourth?.idempotencyKey).not.toBe(third?.idempotencyKey);
  });

  it.each<[Answer, string]>([
    [problem(404, 'PIX_KEY_NOT_FOUND'), 'Chave não encontrada ou indisponível.'],
    [problem(422, 'PIX_AUTOMATIC_SELF_AUTHORIZATION'), 'Não é possível pedir autorização para uma chave sua.'],
    [problem(422, 'PIX_AUTOMATIC_TERMS_INVALID'), 'Termos recusados. Confira as datas, os valores e o dia de vencimento.'],
    [problem(409, 'ACCOUNT_BLOCKED'), 'Sua conta está bloqueada: você não pode pedir autorizações.'],
  ])('recusa da API com mensagem neutra (%#)', async (answer, message) => {
    const s = await start('/inicio/pix/automatico/nova', { ...CUSTOMER, [REQUEST]: answer });
    await fill(s);
    await s.submit();
    expect(s.text()).toContain(message);
    expect(s.find('auto-request-result')).toBeNull();
  });

  it('clique duplo envia uma requisição', async () => {
    const s = await start('/inicio/pix/automatico/nova', { ...CUSTOMER, [REQUEST]: created() });
    await fill(s);
    const button = s.find('auto-request-submit');
    button?.click();
    button?.click();
    await vi.waitFor(() => expect(s.find('auto-requested')).not.toBeNull());
    expect(sent(s, REQUEST)).toHaveLength(1);
  });
});

describe('detalhe e decisões', () => {
  it('pagador com PENDING: termos, recebedor mascarado, limite preenchido com o sugerido; aprova com confirmação', async () => {
    const s = await start(`/inicio/pix/automatico/${AUTH}`, { ...detail(), [`POST /pix/automatic/authorizations/${AUTH}/approve`]: { body: authorization({ status: 'ACTIVE', approvedLimit: '15.00' }) } });
    expect(s.find('auto-counterpart')?.textContent).toBe('Bruno Lima · ***.982.247-**');
    expect(s.find('auto-limit')?.textContent).toBe('R$ 20,00');
    expect(s.value('auto-approved-limit')).toBe('20,00');
    expect(s.find('auto-cancel')).toBeNull();
    await s.fill({ 'auto-approved-limit': '15' });
    await s.click('auto-approve');
    expect(s.find('dialog-question')?.textContent).toBe('Você autoriza cobranças mensais de até R$ 15,00. Depois de aprovado, o limite não pode ser aumentado.');
    await axeClean();
    await s.click('dialog-confirm');
    expect(sent(s, `POST /pix/automatic/authorizations/${AUTH}/approve`)[0]?.body).toEqual({ approvedLimit: '15.00' });
    expect(s.find('auto-status')?.textContent).toBe('Ativa');
    expect(s.find('auto-limit')?.textContent).toBe('R$ 15,00');
    expect(s.find('auto-action-result')?.textContent).toBe('Autorização aprovada.');
    expect(document.activeElement).toBe(s.find('auto-action-result'));
    expect(s.find('auto-decide')).toBeNull();
    expect(s.find('auto-cancel')).not.toBeNull();
  });

  it('limite fora da faixa: aviso no campo sem chamar a API; recusa da API também vai ao campo', async () => {
    const s = await start(`/inicio/pix/automatico/${AUTH}`, { ...detail(), [`POST /pix/automatic/authorizations/${AUTH}/approve`]: problem(422, 'PIX_AUTOMATIC_LIMIT_OUT_OF_RANGE') });
    await s.fill({ 'auto-approved-limit': '25' });
    await s.click('auto-approve');
    expect(s.find('error-auto-approved-limit')?.textContent).toBe('O limite precisa ficar entre o valor padrão e o limite sugerido.');
    expect(s.find('dialog')).toBeNull();
    await s.fill({ 'auto-approved-limit': '9,99' });
    await s.click('auto-approve');
    expect(s.find('dialog')).toBeNull();
    await s.fill({ 'auto-approved-limit': '12' });
    await s.click('auto-approve');
    await s.click('dialog-confirm');
    expect(s.find('error-auto-approved-limit')?.textContent).toBe('O limite precisa ficar entre o valor padrão e o limite sugerido.');
  });

  it('rejeitar e voltar no diálogo não envia; confirmar envia sem corpo', async () => {
    const s = await start(`/inicio/pix/automatico/${AUTH}`, { ...detail(), [`POST /pix/automatic/authorizations/${AUTH}/reject`]: { body: authorization({ status: 'REJECTED', statusChangedBy: 'PAYER' }) } });
    await s.click('auto-reject');
    await s.click('dialog-cancel');
    expect(s.find('dialog')).toBeNull();
    await s.click('auto-reject');
    expect(s.find('dialog-question')?.textContent).toBe('A solicitação será encerrada e nada será cobrado.');
    await s.click('dialog-confirm');
    const [call] = sent(s, `POST /pix/automatic/authorizations/${AUTH}/reject`);
    expect(call?.body).toBeUndefined();
    expect(s.find('auto-status')?.textContent).toBe('Rejeitada');
    expect(s.find('auto-decide')).toBeNull();
  });

  it('recebedor cancela com aviso de que nada é estornado', async () => {
    const s = await start(`/inicio/pix/automatico/${AUTH}`, {
      ...detail({ role: 'RECEIVER', status: 'ACTIVE', approvedLimit: '15.00' }),
      [`POST /pix/automatic/authorizations/${AUTH}/cancel`]: { body: authorization({ role: 'RECEIVER', status: 'CANCELLED', approvedLimit: '15.00', statusChangedBy: 'RECEIVER' }) },
    });
    expect(s.find('auto-decide')).toBeNull();
    await s.click('auto-cancel');
    expect(s.find('dialog-question')?.textContent).toBe('As competências ainda não pagas serão canceladas. Pagamentos já feitos não são estornados.');
    await s.click('dialog-confirm');
    expect(s.find('auto-status')?.textContent).toBe('Cancelada');
    expect(s.find('auto-cancel')).toBeNull();
  });

  it('a outra parte agiu antes: a recusa recarrega o detalhe e avisa', async () => {
    const s = await start(`/inicio/pix/automatico/${AUTH}`, {
      ...detail({ role: 'RECEIVER', status: 'ACTIVE', approvedLimit: '15.00' }),
      [DETAIL]: [{ body: authorization({ role: 'RECEIVER', status: 'ACTIVE', approvedLimit: '15.00' }) }, { body: authorization({ role: 'RECEIVER', status: 'CANCELLED', approvedLimit: '15.00', statusChangedBy: 'PAYER' }) }],
      [`POST /pix/automatic/authorizations/${AUTH}/cancel`]: problem(409, 'INVALID_STATE_TRANSITION'),
    });
    await s.click('auto-cancel');
    await s.click('dialog-confirm');
    expect(s.find('auto-action-result')?.textContent).toBe('Esta autorização mudou enquanto a tela estava aberta. Mostramos o estado atual.');
    expect(s.find('auto-status')?.textContent).toBe('Cancelada');
  });

  it('autorização de outro cliente ou inexistente: não encontrada, sem distinguir', async () => {
    const s = await start(`/inicio/pix/automatico/${AUTH}`, { ...CUSTOMER, [DETAIL]: problem(404, 'RESOURCE_NOT_FOUND') });
    expect(s.find('auto-missing')?.textContent).toBe('Autorização não encontrada.');
    expect(s.find('auto-terms')).toBeNull();
  });
});

describe('competências', () => {
  const ACTIVE_RECEIVER = { role: 'RECEIVER', status: 'ACTIVE', approvedLimit: '15.00' };

  it('resultado como a API devolve: paga com a operação, não paga com o motivo; sem suspensão técnica', async () => {
    const s = await start(`/inicio/pix/automatico/${AUTH}`, detail({ status: 'ACTIVE', approvedLimit: '15.00' }, [
      occurrence({ occurrenceId: 'o3', competence: '2027-04', dueDate: '2027-04-05', status: 'DUE' }),
      occurrence({ occurrenceId: 'o2', competence: '2027-03', dueDate: '2027-03-05', status: 'REJECTED', rejectionReason: 'INSUFFICIENT_FUNDS' }),
      occurrence({ occurrenceId: 'o1', status: 'COMPLETED', operationId: OP }),
    ]));
    expect(s.all('occurrence-competence').map((e) => e.textContent)).toEqual(['04/2027', '03/2027', '02/2027']);
    expect(s.all('occurrence-status').map((e) => e.textContent?.trim())).toEqual([
      'Vencida, aguardando pagamento', 'Não paga: saldo insuficiente do pagador', `Paga (operação ${OP})`,
    ]);
    // Pagador não ajusta valor.
    expect(s.find('occurrence-adjust')).toBeNull();
    await axeClean();
  });

  it('resposta incoerente (paga sem operação) não vira dado parcial', async () => {
    const s = await start(`/inicio/pix/automatico/${AUTH}`, detail({ status: 'ACTIVE', approvedLimit: '15.00' }, [occurrence({ status: 'COMPLETED' })]));
    expect(s.find('occurrences')).toBeNull();
    expect(s.text()).toContain('Algo deu errado');
  });

  it('recebedor ajusta uma competência agendada até o limite; acima, a mensagem da API; depois, a lista recarrega', async () => {
    const PATCH = `PATCH /pix/automatic/occurrences/${OCC}/amount`;
    const s = await start(`/inicio/pix/automatico/${AUTH}`, {
      ...detail(ACTIVE_RECEIVER),
      [OCCURRENCES]: [page([occurrence(), occurrence({ occurrenceId: 'o0', status: 'COMPLETED', operationId: OP })]), page([occurrence({ amount: '12.00' })])],
      [PATCH]: [problem(422, 'PIX_AUTOMATIC_AMOUNT_ABOVE_LIMIT'), { body: occurrence({ amount: '12.00' }) }],
    });
    expect(s.all('occurrence-adjust')).toHaveLength(1);
    await s.click('occurrence-adjust');
    expect(s.value('occurrence-amount')).toBe('10,00');
    expect(document.activeElement).toBe(s.find('field-occurrence-amount'));
    await s.fill({ 'occurrence-amount': '16' });
    await s.click('adjust-confirm');
    expect(s.find('error-occurrence-amount')?.textContent).toBe('O valor passa do limite aprovado pelo pagador.');
    await s.fill({ 'occurrence-amount': '12' });
    await s.click('adjust-confirm');
    expect(sent(s, PATCH).map((c) => c.body)).toEqual([{ amount: '16.00' }, { amount: '12.00' }]);
    expect(s.find('dialog')).toBeNull();
    expect(s.find('auto-action-result')?.textContent).toBe('Valor da competência atualizado.');
    expect(s.find('occurrence-amount')?.textContent).toBe('R$ 12,00');
  });
});
