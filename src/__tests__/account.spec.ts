import { flushPromises } from '@vue/test-utils';
import axe from 'axe-core';
import { describe, expect, it } from 'vitest';
import { type Answer, problem, sessionBody, start } from './support';

const CUSTOMER = { 'GET /auth/me': { body: sessionBody('CUSTOMER') } };
const ME = 'GET /accounts/me';
const FIRST = 'GET /accounts/me/statement';
const account = (balance: string, status = 'ACTIVE'): Answer => ({ body: { accountId: 'a1', status, integrityHold: false, balance, currency: 'BRL' } });
const item = (n: number, extra: Record<string, unknown> = {}) => ({
  entryId: `e${n}`, operationId: `o${n}`, type: 'EDUCATIONAL_CREDIT', modality: null, direction: 'CREDIT', amount: '1.00',
  status: 'COMPLETED', reversesOperationId: null, occurredAt: '2026-11-29T12:00:00.000Z', ...extra,
});
const page = (items: unknown[], nextCursor: string | null = null): Answer => ({ body: { accountId: 'a1', items, nextCursor } });

async function axeClean(): Promise<void> {
  const result = await axe.run(document.body, { rules: { 'color-contrast': { enabled: false } } });
  expect(result.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
}

describe('sua conta', () => {
  it('mostra situação e saldo exatos a partir do texto da API', async () => {
    const s = await start('/inicio', { ...CUSTOMER, [ME]: account('90071992547409.93'), [FIRST]: page([]) });
    expect(s.find('balance')?.textContent).toBe('R$ 90.071.992.547.409,93');
    expect(s.find('account-status')?.textContent).toBe('Ativa');
    expect(s.find('account-blocked')).toBeNull();
    expect(s.find('statement-empty')?.textContent).toBe('Nenhuma movimentação ainda.');
    expect(document.title).toBe('Sua conta — FinBank V2');
    await axeClean();
  });

  it('conta bloqueada continua consultável, com aviso', async () => {
    const s = await start('/inicio', { ...CUSTOMER, [ME]: account('0.00', 'BLOCKED'), [FIRST]: page([item(1)]) });
    expect(s.find('account-status')?.textContent).toBe('Bloqueada');
    expect(s.find('account-blocked')?.textContent).toContain('você pode consultar, mas não movimentar');
    expect(s.all('statement-item')).toHaveLength(1);
    await axeClean();
  });

  it('extrato com tipo, modalidade, direção, valor e data', async () => {
    const items = [
      item(3, { type: 'REVERSAL', direction: 'CREDIT', amount: '10.50', reversesOperationId: 'o2' }),
      item(2, { type: 'TRANSFER', modality: 'PIX_KEY', direction: 'DEBIT', amount: '10.50' }),
      item(1, { amount: '150.07' }),
    ];
    const s = await start('/inicio', { ...CUSTOMER, [ME]: account('150.07'), [FIRST]: page(items) });
    const rows = s.all('statement-item').map((row) =>
      ['entry-type', 'entry-direction', 'entry-amount'].map((id) => row.querySelector(`[data-testid="${id}"]`)?.textContent?.trim()),
    );
    expect(rows).toEqual([
      ['Estorno', 'Entrada', '+ R$ 10,50'],
      ['Transferência (PIX por chave)', 'Saída', '− R$ 10,50'],
      ['Crédito educacional', 'Entrada', '+ R$ 150,07'],
    ]);
    expect(s.find('entry-date')?.textContent).toMatch(/^\d{2}\/\d{2}\/\d{4}/);
    expect(s.find('load-more')).toBeNull();
    await axeClean();
  });

  it('"Carregar mais" repassa só o cursor devolvido, não repete itens e some na última página', async () => {
    const cursor = 's1.1764417600000.e20';
    const s = await start('/inicio', {
      ...CUSTOMER, [ME]: account('25.00'),
      [FIRST]: page(Array.from({ length: 20 }, (_, i) => item(25 - i)), cursor),
      [`${FIRST}?cursor=${encodeURIComponent(cursor)}`]: page(Array.from({ length: 5 }, (_, i) => item(5 - i))),
    });
    expect(s.all('statement-item')).toHaveLength(20);
    await s.click('load-more');
    expect(s.all('statement-item')).toHaveLength(25);
    expect(s.calls.filter((c) => c.path.startsWith('/accounts/me/statement')).map((c) => c.path)).toEqual([
      '/accounts/me/statement', `/accounts/me/statement?cursor=${encodeURIComponent(cursor)}`,
    ]);
    expect(s.find('load-more')).toBeNull();
  });

  it('cliques repetidos em "Carregar mais" pedem uma vez', async () => {
    const s = await start('/inicio', {
      ...CUSTOMER, [ME]: account('2.00'), [FIRST]: page([item(2)], 'c2'), [`${FIRST}?cursor=c2`]: page([item(1)]),
    });
    const button = s.find('load-more');
    button?.click();
    button?.click();
    await flushPromises();
    expect(s.calls.filter((c) => c.path === `/accounts/me/statement?cursor=c2`)).toHaveLength(1);
    expect(s.all('statement-item')).toHaveLength(2);
  });

  it('cliente sem conta: aviso próprio e nenhum extrato pedido', async () => {
    const s = await start('/inicio', { ...CUSTOMER, [ME]: problem(404, 'RESOURCE_NOT_FOUND') });
    expect(s.find('no-account')?.textContent).toBe('Você ainda não tem conta nesta turma.');
    expect(s.calls.some((c) => c.path.startsWith('/accounts/me/statement'))).toBe(false);
    await axeClean();
  });

  it('resposta fora do contrato não vira dado parcial', async () => {
    const s = await start('/inicio', { ...CUSTOMER, [ME]: { body: { accountId: 'a1', status: 'ACTIVE', integrityHold: false, balance: 150.07, currency: 'BRL' } } });
    expect(s.find('balance')).toBeNull();
    expect(s.find('problem')?.textContent).toContain('Algo deu errado.');
  });

  it('falha no extrato aparece sem esconder o saldo', async () => {
    const s = await start('/inicio', { ...CUSTOMER, [ME]: account('1.00'), [FIRST]: 'network' });
    expect(s.find('balance')?.textContent).toBe('R$ 1,00');
    expect(s.find('problem')?.textContent).toContain('Serviço indisponível');
  });

  it('sessão expirada na consulta leva ao início com aviso', async () => {
    const s = await start('/inicio', { ...CUSTOMER, [ME]: problem(401, 'AUTH_SESSION_EXPIRED') });
    expect(s.path()).toBe('/');
    expect(s.find('notice')?.textContent).toContain('Sua sessão expirou');
  });

  it('troca obrigatória na consulta leva à recuperação', async () => {
    const s = await start('/inicio', { ...CUSTOMER, [ME]: problem(403, 'PASSWORD_CHANGE_REQUIRED') });
    expect(s.path()).toBe('/recuperar');
  });

  it('403 da API é mostrado: a tela não decide', async () => {
    const s = await start('/inicio', { ...CUSTOMER, [ME]: problem(403, 'ACCESS_DENIED') });
    expect(s.find('problem')?.textContent).toContain('Você não tem acesso a esta página.');
    expect(s.find('balance')).toBeNull();
  });

  it('facilitador em /inicio vê sem acesso e não consulta a conta', async () => {
    const s = await start('/inicio', { 'GET /auth/me': { body: sessionBody('FACILITATOR') } });
    expect(s.find('message')?.textContent).toContain('não tem acesso');
    expect(s.calls.some((c) => c.path.startsWith('/accounts'))).toBe(false);
  });

  it('valor com marcação nunca é interpretado como HTML', async () => {
    const s = await start('/inicio', { ...CUSTOMER, [ME]: { body: { accountId: '<b>a</b>', status: 'ACTIVE', integrityHold: false, balance: '1.00', currency: 'BRL' } }, [FIRST]: page([]) });
    expect(s.host.querySelector('b')).toBeNull();
  });
});
