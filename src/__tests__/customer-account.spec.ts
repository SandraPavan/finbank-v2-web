import { flushPromises } from '@vue/test-utils';
import axe from 'axe-core';
import { describe, expect, it } from 'vitest';
import { customerLabel } from '../support/customer-labels';
import { type Answer, problem, sessionBody, start, workspaceBody } from './support';

const FACILITATOR = { 'GET /auth/me': { body: sessionBody('FACILITATOR') } };
const C = '/facilitator/workspaces/w1/customers/c1';
const ACCOUNT = `GET ${C}/account`;
const STATEMENT = `GET ${C}/account/statement`;
const BLOCK = `POST ${C}/account/block`;
const UNBLOCK = `POST ${C}/account/unblock`;
const CREDIT = `POST ${C}/account/educational-credits`;
const PATH = '/facilitador/workspaces/w1/clientes/c1';
const KEY = /^[A-Za-z0-9_-]{22}$/;

const account = (balance: string, status = 'ACTIVE', history: unknown[] = []): Answer => ({
  body: { workspaceId: 'w1', customerId: 'c1', accountId: 'a1', status, integrityHold: false, balance, history },
});
const change = (from: string, to: string, justification: string, at: string) => ({ fromStatus: from, toStatus: to, justification, changedBy: 'f1', changedAt: at });
const page = (items: unknown[] = []): Answer => ({ body: { accountId: 'a1', items, nextCursor: null } });
const entry = (amount: string) => ({
  entryId: `e${amount}`, operationId: 'o', type: 'EDUCATIONAL_CREDIT', modality: null, direction: 'CREDIT', amount, status: 'COMPLETED', reversesOperationId: null, occurredAt: '2026-11-29T12:00:00.000Z',
});
const credited = (amount: string, replayed = false): Answer => ({ status: replayed ? 200 : 201, body: { creditId: 'k', operationId: 'o', workspaceId: 'w1', customerId: 'c1', accountId: 'a1', amount, replayed } });
const routes = (extra: Record<string, Answer | Answer[]> = {}) => ({
  ...FACILITATOR, 'GET /facilitator/workspaces/w1': { body: workspaceBody() }, [ACCOUNT]: account('10.00'), [STATEMENT]: page(),
  [`GET ${C}/pix-keys`]: { body: { customerId: 'c1', items: [] } }, ...extra,
});

async function axeClean(): Promise<void> {
  const result = await axe.run(document.body, { rules: { 'color-contrast': { enabled: false } } });
  expect(result.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
}

type Screen = Awaited<ReturnType<typeof start>>;
const posts = (s: Screen, key: string) => s.calls.filter((c) => `${c.method} ${c.path}` === key);

async function credit(s: Screen, amount: string, justification = 'Saldo inicial do exercício'): Promise<void> {
  await s.fill({ 'credit-amount': amount, 'credit-justification': justification });
  await s.click('credit');
}

describe('acesso à conta do cliente', () => {
  it('a lista leva à conta com o e-mail guardado só em memória; "Clientes" continua atual', async () => {
    const s = await start('/facilitador/workspaces/w1', routes({
      'GET /facilitator/workspaces/w1/customers?offset=0': { body: { items: [{ customerId: 'c1', email: 'ana@example.test', status: 'ACTIVE' }], nextOffset: null } },
    }));
    const link = s.find<HTMLAnchorElement>('customer-account-link');
    expect(link?.getAttribute('href')).toBe(PATH);
    expect(link?.textContent?.replace(/\s+/g, ' ').trim()).toBe('Ver conta de ana@example.test');
    await s.click('customer-account-link');
    expect(s.path()).toBe(PATH);
    expect(s.find('customer-label')?.textContent).toBe('Cliente: ana@example.test');
    expect(s.find('menu-customers')?.getAttribute('aria-current')).toBe('page');
    expect(document.activeElement?.textContent).toBe('Conta do cliente');
    expect(window.location.href + JSON.stringify(window.history.state)).not.toContain('ana@example.test');
    await axeClean();
  });

  it('link direto (ou recarga) identifica como "este cliente"', async () => {
    const s = await start(PATH, routes());
    expect(s.find('customer-label')?.textContent).toBe('Cliente: este cliente');
    expect(s.find('customers-link')?.getAttribute('href')).toBe('/facilitador/workspaces/w1');
  });

  it('sem conta ou alheio (a API responde igual): aviso único, sem seções nem extrato', async () => {
    const s = await start(PATH, routes({ [ACCOUNT]: problem(404, 'RESOURCE_NOT_FOUND') }));
    expect(s.find('no-account')?.textContent).toBe('Cliente não encontrado ou ainda sem conta nesta turma.');
    expect(s.find('balance')).toBeNull();
    expect(s.find('credit-form')).toBeNull();
    expect(s.calls.some((c) => c.path.includes('/statement'))).toBe(false);
    await axeClean();
  });
});

describe('situação, saldo, histórico e extrato', () => {
  it('saldo exato, histórico do mais recente ao mais antigo e extrato', async () => {
    const history = [
      change('BLOCKED', 'ACTIVE', 'Liberada após conversa', '2026-11-29T13:00:00.000Z'),
      change('ACTIVE', 'BLOCKED', 'Uso fora do combinado', '2026-11-29T12:00:00.000Z'),
    ];
    const s = await start(PATH, routes({ [ACCOUNT]: account('90071992547409.93', 'ACTIVE', history), [STATEMENT]: page([entry('150.07')]) }));
    expect(s.find('balance')?.textContent).toBe('R$ 90.071.992.547.409,93');
    expect(s.find('account-status')?.textContent).toBe('Ativa');
    const items = s.all('history-item').map((i) => i.textContent?.replace(/\s+/g, ' ').trim());
    expect(items[0]).toMatch(/^Bloqueada → Ativa em \d{2}\/\d{2}\/\d{4}.*: Liberada após conversa$/);
    expect(items[1]).toMatch(/^Ativa → Bloqueada em .*: Uso fora do combinado$/);
    expect(s.find('entry-amount')?.textContent?.trim()).toBe('+ R$ 150,07');
    await axeClean();
  });

  it('histórico e extrato vazios têm mensagem própria', async () => {
    const s = await start(PATH, routes());
    expect(s.find('history-empty')?.textContent).toBe('Nenhum bloqueio registrado.');
    expect(s.find('statement-empty')).not.toBeNull();
  });

  it('justificativa com marcação nunca é interpretada como HTML', async () => {
    const s = await start(PATH, routes({ [ACCOUNT]: account('1.00', 'BLOCKED', [change('ACTIVE', 'BLOCKED', '<b>marcação</b> aqui', '2026-11-29T12:00:00.000Z')]) }));
    expect(s.host.querySelector('b')).toBeNull();
  });
});

describe('bloqueio e desbloqueio', () => {
  it('confere a justificativa, confirma, envia e recarrega a conta da API', async () => {
    const s = await start(PATH, routes({
      [ACCOUNT]: [account('10.00'), account('10.00', 'BLOCKED', [change('ACTIVE', 'BLOCKED', 'Uso fora do combinado', '2026-11-29T12:00:00.000Z')])],
      [BLOCK]: { body: { workspaceId: 'w1', customerId: 'c1', accountId: 'a1', status: 'BLOCKED' } },
    }));
    await s.fill({ 'status-justification': 'curta' });
    await s.click('change-status');
    expect(s.find('error-status-justification')?.textContent).toBe('Use de 10 a 200 caracteres.');
    expect(document.activeElement).toBe(s.find('field-status-justification'));
    await s.fill({ 'status-justification': '  Uso fora do combinado  ' });
    await s.click('change-status');
    expect(s.find('confirm-question')?.textContent).toBe('Bloquear a conta de este cliente? Ela não poderá enviar nem receber movimentações.');
    expect(posts(s, BLOCK)).toHaveLength(0);
    await axeClean();
    await s.click('confirm');
    expect(posts(s, BLOCK).map((c) => c.body)).toEqual([{ justification: 'Uso fora do combinado' }]);
    expect(s.find('account-status')?.textContent).toBe('Bloqueada');
    expect(s.all('history-item')).toHaveLength(1);
    expect(s.find('change-status')?.textContent).toBe('Desbloquear conta');
    expect(s.find('credit-form')).toBeNull();
    expect(s.value('status-justification')).toBe('');
  });

  it('desbloquear usa a rota própria', async () => {
    const s = await start(PATH, routes({ [ACCOUNT]: [account('1.00', 'BLOCKED'), account('1.00')], [UNBLOCK]: { body: { workspaceId: 'w1', customerId: 'c1', accountId: 'a1', status: 'ACTIVE' } } }));
    await s.fill({ 'status-justification': 'Conversa resolvida' });
    await s.click('change-status');
    expect(s.find('confirm-question')?.textContent).toBe('Desbloquear a conta de este cliente?');
    await s.click('confirm');
    expect(posts(s, UNBLOCK)).toHaveLength(1);
    expect(s.find('credit-form')).not.toBeNull();
  });

  it('justificativa recusada pela API aparece no campo, sem eco', async () => {
    const s = await start(PATH, routes({ [BLOCK]: { status: 400, body: { code: 'VALIDATION_ERROR', correlationId: 'corr-12345678', errors: [{ field: 'justification' }] } } }));
    await s.fill({ 'status-justification': 'Justificativa\u0007 com controle' });
    await s.click('change-status');
    await s.click('confirm');
    expect(s.find('error-status-justification')?.textContent).toBe('Use de 10 a 200 caracteres.');
    expect(s.text()).not.toContain('com controle\u0007');
  });

  it('turma arquivada na escrita: mensagem do facilitador', async () => {
    const s = await start(PATH, routes({ [BLOCK]: problem(409, 'WORKSPACE_ARCHIVED') }));
    await s.fill({ 'status-justification': 'Uso fora do combinado' });
    await s.click('change-status');
    await s.click('confirm');
    expect(s.find('problem')?.textContent).toContain('Esta turma está arquivada: só consulta.');
  });
});

describe('crédito educacional', () => {
  it('normaliza o valor, confirma com o valor por extenso, envia uma vez e recarrega saldo e extrato da API', async () => {
    const s = await start(PATH, routes({
      // A segunda leitura difere da soma (outro crédito concorrente): a tela mostra o que a API diz.
      [ACCOUNT]: [account('10.00'), account('260.07')],
      [STATEMENT]: [page(), page([entry('150.07')])],
      [CREDIT]: credited('150.07'),
    }));
    await credit(s, '150,07');
    expect(s.find('confirm-question')?.textContent).toBe('Conceder R$ 150,07 a este cliente? O crédito não pode ser desfeito.');
    expect(posts(s, CREDIT)).toHaveLength(0);
    await axeClean();
    const button = s.find('confirm');
    button?.click();
    button?.click();
    await flushPromises();
    const sent = posts(s, CREDIT);
    expect(sent).toHaveLength(1);
    expect(sent[0]?.body).toEqual({ amount: '150.07', justification: 'Saldo inicial do exercício' });
    expect(sent[0]?.idempotencyKey).toMatch(KEY);
    expect(sent[0]?.token).not.toBeNull();
    expect(s.find('credit-notice')?.textContent).toBe('Crédito de R$ 150,07 concedido.');
    // Valor da segunda leitura, não a soma feita no navegador (que daria R$ 160,07).
    expect(s.find('balance')?.textContent).toBe('R$ 260,07');
    expect(s.calls.filter((c) => `${c.method} ${c.path}` === ACCOUNT)).toHaveLength(2);
    expect(s.all('statement-item')).toHaveLength(1);
    expect([s.value('credit-amount'), s.value('credit-justification')]).toEqual(['', '']);
    await axeClean();
  });

  it.each([['', 'credit-amount'], ['0,00', 'credit-amount'], ['1.000,00', 'credit-amount'], ['12,345', 'credit-amount']])(
    'valor %j recusado no campo, com foco',
    async (amount, field) => {
      const s = await start(PATH, routes());
      await credit(s, amount);
      expect(s.find(`error-${field}`)?.textContent).toBe('Informe um valor maior que zero, com até duas casas decimais.');
      expect(document.activeElement).toBe(s.find(`field-${field}`));
      expect(s.find('dialog')).toBeNull();
    },
  );

  it('justificativa curta recusada no campo', async () => {
    const s = await start(PATH, routes());
    await credit(s, '10', 'curta');
    expect(s.find('error-credit-justification')?.textContent).toBe('Use de 10 a 200 caracteres.');
    expect(s.find('dialog')).toBeNull();
  });

  it('nova tentativa da mesma intenção repete a chave; mudar o valor troca a chave', async () => {
    const s = await start(PATH, routes({ [CREDIT]: ['network', problem(503, 'TEMPORARY_UNAVAILABLE'), credited('20.00')] }));
    await credit(s, '10');
    await s.click('confirm');
    expect(s.find('problem')?.textContent).toContain('Serviço indisponível');
    await s.click('credit');
    await s.click('confirm');
    await s.fill({ 'credit-amount': '20' });
    await s.click('credit');
    await s.click('confirm');
    const keys = posts(s, CREDIT).map((c) => c.idempotencyKey);
    expect(keys).toHaveLength(3);
    expect(keys[0]).toMatch(KEY);
    expect(keys[1]).toBe(keys[0]);
    expect(keys[2]).not.toBe(keys[0]);
  });

  it('depois do sucesso, o crédito seguinte usa outra chave; repetição registrada avisa', async () => {
    const s = await start(PATH, routes({ [CREDIT]: [credited('10.00', true), credited('10.00')] }));
    await credit(s, '10');
    await s.click('confirm');
    expect(s.find('credit-notice')?.textContent).toBe('Este crédito já tinha sido registrado; nada foi creditado de novo.');
    await credit(s, '10');
    await s.click('confirm');
    const keys = posts(s, CREDIT).map((c) => c.idempotencyKey);
    expect(keys[1]).not.toBe(keys[0]);
  });

  it('chave usada com outro conteúdo: avisa e a próxima tentativa usa outra chave', async () => {
    const s = await start(PATH, routes({ [CREDIT]: [problem(409, 'IDEMPOTENCY_CONFLICT'), credited('10.00')] }));
    await credit(s, '10');
    await s.click('confirm');
    expect(s.find('problem')?.textContent).toContain('Os dados mudaram desde a última tentativa.');
    await s.click('credit');
    await s.click('confirm');
    const keys = posts(s, CREDIT).map((c) => c.idempotencyKey);
    expect(keys[1]).not.toBe(keys[0]);
  });

  it.each<[string, Answer, string]>([
    ['limite', problem(422, 'CREDIT_LIMIT_EXCEEDED'), 'O valor passa do limite do crédito educacional.'],
    ['turma arquivada', problem(409, 'WORKSPACE_ARCHIVED'), 'Esta turma está arquivada: só consulta.'],
    ['CSRF', problem(403, 'CSRF_VALIDATION_FAILED'), 'Sua sessão mudou em outra aba.'],
    ['falha inesperada', problem(500, 'INTERNAL_ERROR'), 'Código para suporte: corr-12345678'],
  ])('%s', async (_label, answer, message) => {
    const s = await start(PATH, routes({ [CREDIT]: answer }));
    await credit(s, '10');
    await s.click('confirm');
    expect(s.find('problem')?.textContent).toContain(message);
    expect(s.value('credit-amount')).toBe('10');
  });

  it('conta bloqueada por outra sessão: avisa e recarrega a situação', async () => {
    const s = await start(PATH, routes({ [ACCOUNT]: [account('10.00'), account('10.00', 'BLOCKED')], [CREDIT]: problem(409, 'ACCOUNT_BLOCKED') }));
    await credit(s, '10');
    await s.click('confirm');
    expect(s.find('account-status')?.textContent).toBe('Bloqueada');
    expect(s.find('credit-form')).toBeNull();
    expect(s.find('problem')?.textContent).toContain('A conta está bloqueada: desbloqueie antes de creditar.');
  });

  it('cancelar não envia', async () => {
    const s = await start(PATH, routes());
    await credit(s, '10');
    await s.click('cancel');
    expect(posts(s, CREDIT)).toHaveLength(0);
  });

  it('sessão expirada no crédito leva ao login do facilitador', async () => {
    const s = await start(PATH, routes({ [CREDIT]: problem(401, 'AUTH_SESSION_EXPIRED') }));
    await credit(s, '10');
    await s.click('confirm');
    expect(s.path()).toBe('/facilitador');
  });
});

describe('estados que escondem ações', () => {
  it('conta bloqueada esconde o crédito e oferece desbloquear', async () => {
    const s = await start(PATH, routes({ [ACCOUNT]: account('1.00', 'BLOCKED') }));
    expect(s.find('credit-form')).toBeNull();
    expect(s.find('change-status')?.textContent).toBe('Desbloquear conta');
    await axeClean();
  });

  it('turma arquivada: só consulta', async () => {
    const s = await start(PATH, routes({ 'GET /facilitator/workspaces/w1': { body: workspaceBody({ status: 'ARCHIVED' }) } }));
    expect(s.find('balance')).not.toBeNull();
    expect(s.find('status-form')).toBeNull();
    expect(s.find('credit-form')).toBeNull();
    await axeClean();
  });
});

describe('memória dos e-mails', () => {
  it('sair da sessão esquece os e-mails vistos', async () => {
    const s = await start('/facilitador/workspaces/w1', routes({
      'GET /facilitator/workspaces/w1/customers?offset=0': { body: { items: [{ customerId: 'c1', email: 'ana@example.test', status: 'ACTIVE' }], nextOffset: null } },
    }));
    expect(customerLabel('w1', 'c1')).toBe('ana@example.test');
    s.session.leave();
    expect(customerLabel('w1', 'c1')).toBeNull();
  });
});
