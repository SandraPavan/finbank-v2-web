import axe from 'axe-core';
import { describe, expect, it, vi } from 'vitest';
import { checkPeriod, looksLikeKey } from '../support/pix-payment';
import { type Answer, problem, sessionBody, start, workspaceBody } from './support';

const CUSTOMER = { 'GET /auth/me': { body: sessionBody('CUSTOMER') } };
const ACCOUNT = 'GET /accounts/me';
const PREVIEW = 'POST /pix/payments/preview';
const CONFIRM = 'POST /pix/payments';
const KEY_REF = '44444444-4444-4444-8444-444444444444';
const PAYMENT = '55555555-5555-4555-8555-555555555555';
const IDEM = /^[A-Za-z0-9_-]{22}$/;

const ownAccount = (status = 'ACTIVE'): Answer => ({ body: { accountId: 'a1', status, integrityHold: false, balance: '100.00', currency: 'BRL' } });
const preview = (extra: Record<string, unknown> = {}): Answer => ({
  body: { keyType: 'CPF', keyRef: KEY_REF, amount: '150.07', currency: 'BRL', recipient: { name: 'Ana Souza', document: '***.982.247-**' }, ...extra },
});
const payment = (extra: Record<string, unknown> = {}) => ({
  paymentId: PAYMENT, status: 'COMPLETED', rejectionReason: null, modality: 'PIX_KEY', keyType: 'CPF', amount: '150.07', currency: 'BRL',
  recipient: { name: 'Ana Souza', document: '***.982.247-**' }, createdAt: '2026-11-30T15:00:00.000Z', ...extra,
});
const confirmed = (extra: Record<string, unknown> = {}, status = 201): Answer => ({ status, body: payment(extra) });
const routes = (extra: Record<string, Answer | Answer[]> = {}) => ({ ...CUSTOMER, [ACCOUNT]: ownAccount(), ...extra });

async function axeClean(): Promise<void> {
  const result = await axe.run(document.body, { rules: { 'color-contrast': { enabled: false } } });
  expect(result.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
}

type Screen = Awaited<ReturnType<typeof start>>;
const sent = (s: Screen, key: string) => s.calls.filter((c) => `${c.method} ${c.path}` === key);

async function fillAndReview(s: Screen, type = 'CPF', key = '529.982.247-25', amount = '150,07'): Promise<void> {
  s.find<HTMLInputElement>(`pix-type-${type}`)?.click();
  await s.fill({ 'pix-key': key, 'pix-amount': amount });
  await s.click('pix-review');
}

describe('apoio', () => {
  it('forma da chave por tipo, só para avisar', () => {
    expect(looksLikeKey('CPF', '529.982.247-25')).toBe(true);
    expect(looksLikeKey('CPF', '5299822472')).toBe(false);
    expect(looksLikeKey('PHONE', '+55 (11) 98765-4321')).toBe(true);
    expect(looksLikeKey('PHONE', '1133334444')).toBe(false);
    expect(looksLikeKey('EMAIL', 'ana@example.test')).toBe(true);
    expect(looksLikeKey('RANDOM', '3F2A6C1E-8B4D-4E2F-9A7C-1D2E3F4A5B6C')).toBe(true);
  });

  it('período: pontas opcionais, início antes do fim e até 366 dias', () => {
    expect(checkPeriod('', '')).toEqual({ from: '', to: '' });
    expect(checkPeriod('2026-11-01', '2026-11-30')).toEqual({ from: '2026-11-01', to: '2026-11-30' });
    expect(checkPeriod('2026-12-01', '2026-11-30')).toBeNull();
    expect(checkPeriod('2025-01-01', '2026-01-02')).toBeNull();
    expect(checkPeriod('2026-02-30', '')).toBeNull();
  });
});

describe('fazer PIX', () => {
  it('a área do cliente leva ao envio e ao histórico', async () => {
    const s = await start('/inicio', routes({ 'GET /accounts/me/statement': { body: { accountId: 'a1', items: [], nextCursor: null } } }));
    expect(s.find('pix-payment-link')?.getAttribute('href')).toBe('/inicio/pix');
    expect(s.find('pix-history-link')?.getAttribute('href')).toBe('/inicio/pix/historico');
    await s.click('pix-payment-link');
    expect(s.path()).toBe('/inicio/pix');
    expect(document.activeElement?.textContent).toBe('Fazer PIX');
  });

  it('revisão: valor normalizado, destinatário mascarado e aviso de que nada foi movimentado', async () => {
    const s = await start('/inicio/pix', routes({ [PREVIEW]: preview() }));
    await fillAndReview(s);
    expect(sent(s, PREVIEW)[0]?.body).toEqual({ keyType: 'CPF', key: '529.982.247-25', amount: '150.07' });
    expect(s.find('pix-recipient')?.textContent).toBe('Ana Souza');
    expect(s.find('pix-recipient-document')?.textContent).toBe('***.982.247-**');
    expect(s.find('pix-review-amount')?.textContent).toBe('R$ 150,07');
    expect(s.text()).toContain('Confira antes de confirmar. Nada foi movimentado ainda.');
    expect(sent(s, CONFIRM)).toHaveLength(0);
    await axeClean();
  });

  it('campos conferidos antes da API; editar descarta a revisão', async () => {
    const s = await start('/inicio/pix', routes({ [PREVIEW]: preview() }));
    await s.click('pix-review');
    expect(s.text()).toContain('Escolha o tipo de chave.');
    await fillAndReview(s, 'CPF', '123', '0');
    expect(s.find('error-pix-key')?.textContent).toBe('Confira a chave no formato do tipo escolhido.');
    expect(s.find('error-pix-amount')).not.toBeNull();
    expect(sent(s, PREVIEW)).toHaveLength(0);
    await fillAndReview(s);
    expect(s.find('pix-review-section')).not.toBeNull();
    await s.fill({ 'pix-amount': '10,00' });
    expect(s.find('pix-review-section')).toBeNull();
  });

  describe('erros juntos e foco no primeiro (DEV-086)', () => {
    const TYPE = 'Escolha o tipo de chave.';
    const KEY = 'Informe a chave PIX.';
    const FORMAT = 'Confira a chave no formato do tipo escolhido.';
    const AMOUNT = 'Informe um valor maior que zero, com até duas casas decimais.';
    const focused = () => (document.activeElement as HTMLElement | null)?.dataset['testid'];
    const errors = (s: Screen) => ['error-pix-type', 'error-pix-key', 'error-pix-amount'].map((id) => s.find(id)?.textContent ?? null);

    it.each<[string, string | null, string, string, (string | null)[], string]>([
      ['tudo em branco', null, '', '', [TYPE, KEY, AMOUNT], 'pix-type-CPF'],
      ['só o tipo', 'CPF', '', '', [null, KEY, AMOUNT], 'field-pix-key'],
      ['chave preenchida sem tipo: sem erro de formato', null, '123', '10,00', [TYPE, null, null], 'pix-type-CPF'],
      ['chave só com espaços', 'CPF', '   ', '10,00', [null, KEY, null], 'field-pix-key'],
      ['chave fora do formato e valor zero', 'CPF', '123', '0', [null, FORMAT, AMOUNT], 'field-pix-key'],
      ['só o valor', 'CPF', '529.982.247-25', '', [null, null, AMOUNT], 'field-pix-amount'],
    ])('%s', async (_label, type, key, amount, expected, focus) => {
      const s = await start('/inicio/pix', routes({ [PREVIEW]: preview() }));
      if (type !== null) {
        s.find<HTMLInputElement>(`pix-type-${type}`)?.click();
      }
      await s.fill({ 'pix-key': key, 'pix-amount': amount });
      await s.click('pix-review');
      expect(errors(s)).toEqual(expected);
      expect(focused()).toBe(focus);
      expect(sent(s, PREVIEW)).toHaveLength(0);
      await axeClean();
    });

    it('a descrição do grupo só aponta para o erro quando ele existe', async () => {
      const s = await start('/inicio/pix', routes());
      const group = s.find('pix-form')?.querySelector('fieldset');
      expect(group?.hasAttribute('aria-describedby')).toBe(false);
      await s.click('pix-review');
      expect(group?.getAttribute('aria-describedby')).toBe('pix-type-error');
    });

    it.each<[string, string[], (string | null)[], string]>([
      ['chave e valor', ['amount', 'key'], [null, FORMAT, AMOUNT], 'field-pix-key'],
      ['só valor', ['amount'], [null, null, AMOUNT], 'field-pix-amount'],
    ])('recusa da API (%s): erros nos campos e foco no primeiro', async (_label, fields, expected, focus) => {
      const refusal: Answer = { status: 400, body: { type: 'urn:x', title: 't', status: 400, code: 'VALIDATION_FAILED', correlationId: 'corr-12345678', errors: fields.map((field) => ({ field, code: 'INVALID' })) } };
      const s = await start('/inicio/pix', routes({ [PREVIEW]: refusal }));
      await fillAndReview(s);
      expect(errors(s)).toEqual(expected);
      expect(focused()).toBe(focus);
    });

    it('Revisar e Revisar de novo levam ao título da revisão; Alterar volta ao valor', async () => {
      const s = await start('/inicio/pix', routes({ [PREVIEW]: preview(), [CONFIRM]: confirmed({ status: 'REJECTED', rejectionReason: 'RECIPIENT_CHANGED', recipient: null }) }));
      await fillAndReview(s);
      expect(document.activeElement?.id).toBe('review-heading');
      await s.click('pix-confirm');
      await s.click('pix-review-again');
      expect(document.activeElement?.id).toBe('review-heading');
      await s.click('pix-change');
      expect(s.find('pix-review-section')).toBeNull();
      expect(focused()).toBe('field-pix-amount');
      expect(s.find<HTMLInputElement>('field-pix-key')?.value).toBe('529.982.247-25');
    });
  });

  it.each<[string, Answer, string]>([
    ['chave não encontrada', problem(404, 'PIX_KEY_NOT_FOUND'), 'Chave não encontrada ou indisponível.'],
    ['própria chave', problem(422, 'PIX_SELF_TRANSFER_NOT_ALLOWED'), 'Não é possível fazer PIX para uma chave sua.'],
    ['pagador bloqueado', problem(409, 'ACCOUNT_BLOCKED'), 'Sua conta está bloqueada: você não pode enviar PIX.'],
  ])('prévia recusada (%s): texto próprio, sem eco', async (_label, answer, message) => {
    const s = await start('/inicio/pix', routes({ [PREVIEW]: answer }));
    await fillAndReview(s);
    expect(s.text()).toContain(message);
    expect(s.text()).not.toContain('529.982.247-25 ');
  });

  it('confirmação explícita com a referência revisada; concluído com link do comprovante; foco no resultado', async () => {
    const s = await start('/inicio/pix', routes({ [PREVIEW]: preview(), [CONFIRM]: confirmed() }));
    await fillAndReview(s);
    await s.click('pix-confirm');
    const [call] = sent(s, CONFIRM);
    expect(call?.body).toEqual({ keyType: 'CPF', key: '529.982.247-25', amount: '150.07', keyRef: KEY_REF });
    expect(call?.idempotencyKey).toMatch(IDEM);
    expect(s.find('pix-completed')?.textContent).toBe('PIX de R$ 150,07 concluído.');
    expect(s.find('pix-receipt-link')?.getAttribute('href')).toBe(`/inicio/pix/${PAYMENT}`);
    expect(document.activeElement?.textContent).toBe('Resultado');
    await axeClean();
  });

  it.each<[string, string]>([
    ['INSUFFICIENT_FUNDS', 'PIX não realizado: saldo insuficiente.'],
    ['PAYER_ACCOUNT_BLOCKED', 'PIX não realizado: sua conta está bloqueada.'],
    ['RECIPIENT_UNAVAILABLE', 'PIX não realizado: o destinatário não pode receber agora.'],
    ['SELF_TRANSFER', 'PIX não realizado: a chave é sua.'],
    ['INTEGRITY_HOLD', 'PIX não realizado: movimentações suspensas para conferência.'],
  ])('recusado (%s) vem como resultado, com o motivo', async (reason, message) => {
    const s = await start('/inicio/pix', routes({ [PREVIEW]: preview(), [CONFIRM]: confirmed({ status: 'REJECTED', rejectionReason: reason }) }));
    await fillAndReview(s);
    await s.click('pix-confirm');
    expect(s.find('pix-rejected')?.textContent).toBe(message);
    expect(s.find('pix-receipt-link')).toBeNull();
  });

  it('destinatário mudou: revisar de novo faz nova prévia e nova intenção', async () => {
    const s = await start('/inicio/pix', routes({ [PREVIEW]: [preview(), preview({ keyRef: PAYMENT })], [CONFIRM]: [confirmed({ status: 'REJECTED', rejectionReason: 'RECIPIENT_CHANGED', recipient: null }), confirmed()] }));
    await fillAndReview(s);
    await s.click('pix-confirm');
    expect(s.find('pix-rejected')?.textContent).toContain('o destinatário mudou desde a revisão');
    await s.click('pix-review-again');
    await s.click('pix-confirm');
    const [first, second] = sent(s, CONFIRM);
    expect(second?.body).toMatchObject({ keyRef: PAYMENT });
    expect(second?.idempotencyKey).not.toBe(first?.idempotencyKey);
  });

  it('sem resposta: resultado desconhecido, nova tentativa com a mesma chave devolve o gravado (200)', async () => {
    const s = await start('/inicio/pix', routes({ [PREVIEW]: preview(), [CONFIRM]: ['network', confirmed({}, 200)] }));
    await fillAndReview(s);
    await s.click('pix-confirm');
    expect(s.find('pix-unknown')?.textContent).toContain('O PIX pode ter sido feito');
    expect(s.text()).not.toContain('não realizado');
    await s.click('pix-confirm');
    const [first, second] = sent(s, CONFIRM);
    expect(second?.idempotencyKey).toBe(first?.idempotencyKey);
    expect(s.find('pix-replayed')?.textContent).toBe('Este PIX já tinha sido registrado; mostramos o resultado gravado.');
    expect(s.find('pix-completed')).not.toBeNull();
  });

  it('conflito de idempotência troca a chave; clique duplo envia uma requisição', async () => {
    const s = await start('/inicio/pix', routes({ [PREVIEW]: preview(), [CONFIRM]: [problem(409, 'IDEMPOTENCY_CONFLICT'), confirmed()] }));
    await fillAndReview(s);
    const button = s.find('pix-confirm');
    button?.click();
    button?.click();
    await vi.waitFor(() => expect(s.text()).toContain('Os dados mudaram desde a última tentativa'));
    expect(sent(s, CONFIRM)).toHaveLength(1);
    await s.click('pix-confirm');
    const [first, second] = sent(s, CONFIRM);
    expect(second?.idempotencyKey).not.toBe(first?.idempotencyKey);
  });

  it('sem conta: aviso, sem formulário; conta bloqueada: aviso, sem envio', async () => {
    const none = await start('/inicio/pix', routes({ [ACCOUNT]: problem(404, 'RESOURCE_NOT_FOUND') }));
    expect(none.find('no-account')).not.toBeNull();
    expect(none.find('pix-form')).toBeNull();
    none.host.remove();
    const blocked = await start('/inicio/pix', routes({ [ACCOUNT]: ownAccount('BLOCKED') }));
    expect(blocked.find('pix-payer-blocked')?.textContent).toBe('Sua conta está bloqueada: você não pode enviar PIX.');
    expect(blocked.find('pix-form')).toBeNull();
    expect(blocked.find('pix-history-link')).not.toBeNull();
  });

  it('sigilo: chave, referência e chave de idempotência fora de URL, armazenamento, título e console', async () => {
    const spies = (['log', 'error', 'warn', 'info', 'debug'] as const).map((m) => vi.spyOn(console, m));
    try {
      const s = await start('/inicio/pix', routes({ [PREVIEW]: preview(), [CONFIRM]: confirmed() }));
      await fillAndReview(s);
      await s.click('pix-confirm');
      const idem = sent(s, CONFIRM)[0]?.idempotencyKey ?? '-';
      const traces = [window.location.href, JSON.stringify(window.history.state), document.title, JSON.stringify({ ...localStorage }), JSON.stringify({ ...sessionStorage }), document.cookie, JSON.stringify(spies.flatMap((spy) => spy.mock.calls))].join('|');
      for (const value of ['529.982.247-25', '52998224725', KEY_REF, idem, 'Ana Souza']) {
        expect(traces).not.toContain(value);
      }
    } finally {
      spies.forEach((spy) => spy.mockRestore());
    }
  });
});

describe('histórico', () => {
  const HISTORY = 'GET /pix/payments';
  const page = (items: unknown[], nextCursor: string | null = null): Answer => ({ body: { items, nextCursor } });

  it('concluído e recusado distintos; detalhes; carregar mais pelo cursor', async () => {
    const rejected = payment({ paymentId: KEY_REF, status: 'REJECTED', rejectionReason: 'INSUFFICIENT_FUNDS', amount: '999.00' });
    const s = await start('/inicio/pix/historico', routes({ [HISTORY]: page([payment(), rejected], 'p1.1.x'), 'GET /pix/payments?cursor=p1.1.x': page([]) }));
    expect(s.all('pix-history-status').map((e) => e.textContent)).toEqual(['Concluído', 'Recusado: saldo insuficiente']);
    expect(s.all('pix-history-item')[1]?.classList.contains('rejected')).toBe(true);
    expect(s.all('pix-history-details')[0]?.getAttribute('href')).toBe(`/inicio/pix/${PAYMENT}`);
    await s.click('load-more');
    expect(s.calls.some((c) => c.path === '/pix/payments?cursor=p1.1.x')).toBe(true);
    await axeClean();
  });

  it('filtros vão para a API; vazio e filtro vazio têm mensagens próprias; período inválido no campo', async () => {
    const s = await start('/inicio/pix/historico', routes({ [HISTORY]: page([]), 'GET /pix/payments?status=REJECTED&from=2026-11-01&to=2026-11-30': page([]) }));
    expect(s.find('pix-history-empty')?.textContent).toBe('Nenhum PIX enviado ainda.');
    const select = s.find<HTMLSelectElement>('field-pix-history-status');
    if (select !== null) {
      select.value = 'REJECTED';
      select.dispatchEvent(new Event('change'));
    }
    await s.fill({ 'pix-history-from': '2026-11-01', 'pix-history-to': '2026-11-30' });
    await s.click('pix-history-apply');
    expect(s.calls.some((c) => c.path === '/pix/payments?status=REJECTED&from=2026-11-01&to=2026-11-30')).toBe(true);
    expect(s.find('pix-history-empty')?.textContent).toBe('Nenhum PIX no filtro escolhido.');
    await s.fill({ 'pix-history-from': '2026-12-01', 'pix-history-to': '2026-11-30' });
    const before = s.calls.length;
    await s.click('pix-history-apply');
    expect(s.find('error-pix-history-from')?.textContent).toBe('Use datas válidas, com o início antes do fim e até 366 dias.');
    expect(s.calls.length).toBe(before);
  });
});

describe('comprovante', () => {
  it('concluído: dados e impressão; recusado: tentativa sem comprovante; alheio: não encontrado', async () => {
    const print = vi.spyOn(window, 'print').mockImplementation(() => undefined);
    try {
      const done = await start(`/inicio/pix/${PAYMENT}`, routes({ [`GET /pix/payments/${PAYMENT}`]: { body: payment() } }));
      expect(done.find('pix-receipt-amount')?.textContent).toBe('R$ 150,07');
      expect(done.find('pix-receipt-recipient')?.textContent).toBe('Ana Souza (***.982.247-**)');
      expect(done.find('pix-receipt-status')?.textContent).toBe('Concluído');
      expect(done.find('pix-print')?.getAttribute('data-print')).toBe('hide');
      await done.click('pix-print');
      expect(print).toHaveBeenCalledTimes(1);
      await axeClean();
      done.host.remove();
      const refused = await start(`/inicio/pix/${KEY_REF}`, routes({ [`GET /pix/payments/${KEY_REF}`]: { body: payment({ paymentId: KEY_REF, status: 'REJECTED', rejectionReason: 'INSUFFICIENT_FUNDS' }) } }));
      expect(refused.find('pix-receipt-attempt')?.textContent).toBe('Tentativa não realizada: saldo insuficiente. Não há comprovante.');
      expect(refused.find('pix-print')).toBeNull();
      refused.host.remove();
      const missing = await start(`/inicio/pix/${PAYMENT}`, routes({ [`GET /pix/payments/${PAYMENT}`]: problem(404, 'RESOURCE_NOT_FOUND') }));
      expect(missing.find('pix-receipt-missing')).not.toBeNull();
    } finally {
      print.mockRestore();
    }
  });
});

describe('extrato com período', () => {
  it('cliente e facilitador filtram pela API; sem filtro, igual; período vazio com mensagem própria', async () => {
    const s = await start('/inicio', routes({
      'GET /accounts/me/statement': { body: { accountId: 'a1', items: [], nextCursor: null } },
      'GET /accounts/me/statement?from=2026-11-30': { body: { accountId: 'a1', items: [], nextCursor: null } },
    }));
    expect(s.find('statement-empty')?.textContent).toBe('Nenhuma movimentação ainda.');
    await s.fill({ 'statement-from': '2026-11-30' });
    await s.click('statement-apply');
    expect(s.calls.some((c) => c.path === '/accounts/me/statement?from=2026-11-30')).toBe(true);
    expect(s.find('statement-empty')?.textContent).toBe('Nenhuma movimentação no período.');
    await s.click('statement-clear');
    expect(s.find('statement-empty')?.textContent).toBe('Nenhuma movimentação ainda.');
    s.host.remove();
    const C = '/facilitator/workspaces/w1/customers/c1';
    const desk = await start('/facilitador/workspaces/w1/clientes/c1', {
      'GET /auth/me': { body: sessionBody('FACILITATOR') }, 'GET /facilitator/workspaces/w1': { body: workspaceBody() },
      [`GET ${C}/account`]: { body: { workspaceId: 'w1', customerId: 'c1', accountId: 'a1', status: 'ACTIVE', integrityHold: false, balance: '0.00', history: [] } },
      [`GET ${C}/account/statement`]: { body: { accountId: 'a1', items: [], nextCursor: null } },
      [`GET ${C}/account/statement?to=2026-11-29`]: { body: { accountId: 'a1', items: [], nextCursor: null } },
      [`GET ${C}/pix-keys`]: { body: { customerId: 'c1', items: [] } },
    });
    await desk.fill({ 'statement-to': '2026-11-29' });
    await desk.click('statement-apply');
    expect(desk.calls.some((c) => c.path === `${C}/account/statement?to=2026-11-29`)).toBe(true);
  });
});
