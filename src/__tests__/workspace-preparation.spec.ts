import { flushPromises } from '@vue/test-utils';
import axe from 'axe-core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { type Answer, problem, sessionBody, start } from './support';

const FACILITATOR = { 'GET /auth/me': { body: sessionBody('FACILITATOR') } };
const CATALOG = 'GET /facilitator/seed-catalog';
const PREPARE = 'POST /facilitator/workspace-preparations';
const PATH = '/facilitador/workspaces/nova';
const SEED = {
  seedId: 'turma-basica', version: 1, description: 'Turma básica: clientes fictícios.',
  parameters: { customers: { min: 1, max: 10, default: 3 }, initialCredit: { min: '0.00', max: '1000.00', default: '100.00' } }, creates: ['x'],
};
const customer = (name: string, credential: string) => ({
  reference: `customer:${name}`, customerId: `c-${name}`, email: `${name}@example.test`, accountId: `a-${name}`, initialBalance: '100.00',
  temporaryCredential: credential, credentialExpiresAt: '2026-11-30T12:00:00.000Z',
});
const PREPARED = {
  status: 201,
  body: {
    preparationId: 'p1', workspaceId: 'w9', alias: 'turma-nova', modality: 'ISOLATED', seed: { seedId: 'turma-basica', version: 1 },
    parameters: { customers: 2, initialCredit: '100.00' }, createdAt: '2026-11-29T12:00:00.000Z',
    customers: [customer('ana', 'AAAA-BBBB-CCCC-DDDD-EEEE'), customer('bruno', 'FFFF-GGGG-HHHH-JJJJ-KKKK')],
  },
} satisfies Answer;
const routes = (extra: Record<string, Answer | Answer[]> = {}) => ({ ...FACILITATOR, [CATALOG]: { body: { items: [SEED] } }, ...extra });

async function axeClean(): Promise<void> {
  const result = await axe.run(document.body, { rules: { 'color-contrast': { enabled: false } } });
  expect(result.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('preparar nova turma', () => {
  it('a lista de workspaces leva à preparação', async () => {
    const s = await start('/facilitador/workspaces', routes({ 'GET /facilitator/workspaces?offset=0': { body: { items: [], nextOffset: null } } }));
    expect(s.find<HTMLAnchorElement>('prepare-workspace-link')?.getAttribute('href')).toBe(PATH);
  });

  it('formulário com o seed e os padrões do catálogo; confirma e envia o corpo do contrato', async () => {
    const s = await start(PATH, routes({ [PREPARE]: PREPARED }));
    expect(s.find('seed')?.textContent).toBe('Seed: Turma básica (versão 1)');
    expect([s.value('customers'), s.value('initial-credit')]).toEqual(['3', '100,00']);
    expect(s.find<HTMLInputElement>('modality-isolated')?.checked).toBe(true);
    await axeClean();
    await s.fill({ 'new-alias': 'turma-nova', customers: '2', 'initial-credit': '100' });
    await s.submit();
    expect(s.find('confirm-question')?.textContent).toBe('Preparar a turma turma-nova com 2 clientes e R$ 100,00 de crédito inicial para cada um?');
    expect(s.calls.some((c) => c.method === 'POST' && c.path === '/facilitator/workspace-preparations')).toBe(false);
    await axeClean();
    const button = s.find('confirm');
    button?.click();
    button?.click();
    await flushPromises();
    const sent = s.calls.filter((c) => c.method === 'POST' && c.path === '/facilitator/workspace-preparations');
    expect(sent).toHaveLength(1);
    expect(sent[0]?.body).toEqual({ seedId: 'turma-basica', seedVersion: 1, alias: 'turma-nova', modality: 'ISOLATED', customers: 2, initialCredit: '100.00' });
  });

  it('resultado mostra credenciais uma vez, copia tudo e leva à turma; somem ao sair', async () => {
    const writeText = vi.fn(() => Promise.resolve());
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
    const s = await start(PATH, routes({ [PREPARE]: PREPARED, 'GET /facilitator/workspaces?offset=0': { body: { items: [], nextOffset: null } } }));
    await s.fill({ 'new-alias': 'turma-nova', customers: '2' });
    await s.submit();
    await s.click('confirm');
    expect(document.activeElement?.textContent).toBe('Turma preparada');
    expect(s.all('prepared-credential').map((c) => c.textContent)).toEqual(['AAAA-BBBB-CCCC-DDDD-EEEE', 'FFFF-GGGG-HHHH-JJJJ-KKKK']);
    expect(s.find('credentials-notice')?.textContent).toMatch(/Vale até|vale até \d{2}\/\d{2}\/\d{4}/);
    expect(s.find<HTMLAnchorElement>('prepared-workspace-link')?.getAttribute('href')).toBe('/facilitador/workspaces/w9');
    expect(document.title).not.toContain('AAAA');
    await axeClean();
    await s.click('copy-all');
    expect(writeText).toHaveBeenCalledWith('Turma: turma-nova\nana@example.test\tAAAA-BBBB-CCCC-DDDD-EEEE\nbruno@example.test\tFFFF-GGGG-HHHH-JJJJ-KKKK');
    await s.router.push('/facilitador/workspaces');
    await flushPromises();
    await s.router.back();
    await flushPromises();
    expect(s.text()).not.toContain('AAAA-BBBB');
  });

  it('confere alias, número de clientes e crédito antes de enviar, com foco no primeiro erro', async () => {
    const s = await start(PATH, routes());
    await s.fill({ 'new-alias': 'Turma Nova', customers: '11', 'initial-credit': '1000,01' });
    await s.submit();
    expect([s.find('error-new-alias')?.textContent, s.find('error-customers')?.textContent, s.find('error-initial-credit')?.textContent]).toEqual([
      'Use de 3 a 40 letras minúsculas, números ou hífens.', 'Informe de 1 a 10.', 'O crédito inicial passa do limite do crédito educacional.',
    ]);
    expect(document.activeElement).toBe(s.find('field-new-alias'));
    await s.fill({ 'new-alias': 'turma-nova', customers: '0', 'initial-credit': 'abc' });
    await s.submit();
    expect([s.find('error-customers')?.textContent, s.find('error-initial-credit')?.textContent]).toEqual(['Informe de 1 a 10.', 'Informe um valor de R$ 0,00 até o limite, com até duas casas decimais.']);
    expect(s.find('dialog')).toBeNull();
    await axeClean();
  });

  it('crédito R$ 0,00 é aceito', async () => {
    const s = await start(PATH, routes({ [PREPARE]: PREPARED }));
    await s.fill({ 'new-alias': 'turma-nova', 'initial-credit': '0' });
    await s.submit();
    expect(s.find('confirm-question')?.textContent).toContain('R$ 0,00 de crédito inicial');
    await s.click('confirm');
    expect(s.calls.at(-1)?.body).toMatchObject({ initialCredit: '0.00' });
  });

  it.each<[string, Answer, string, string]>([
    ['código já usado', problem(409, 'WORKSPACE_ALIAS_TAKEN'), 'error-new-alias', 'Este código de turma já está em uso.'],
    ['limite', problem(422, 'CREDIT_LIMIT_EXCEEDED'), 'error-initial-credit', 'O crédito inicial passa do limite do crédito educacional.'],
    ['campo recusado', { status: 400, body: { code: 'VALIDATION_ERROR', correlationId: 'corr-12345678', errors: [{ field: 'customers' }] } }, 'error-customers', 'Informe de 1 a 10.'],
    ['API fora', 'network', 'problem', 'Serviço indisponível'],
    ['falha de banco', problem(503, 'TEMPORARY_UNAVAILABLE'), 'problem', 'Serviço indisponível'],
  ])('%s', async (_label, answer, id, message) => {
    const s = await start(PATH, routes({ [PREPARE]: answer }));
    await s.fill({ 'new-alias': 'turma-nova' });
    await s.submit();
    await s.click('confirm');
    expect(s.find(id)?.textContent).toContain(message);
    expect(s.find('prepared-customers')).toBeNull();
  });

  it('catálogo indisponível mostra o problema e não o formulário', async () => {
    const s = await start(PATH, { ...FACILITATOR, [CATALOG]: 'network' });
    expect(s.find('problem')?.textContent).toContain('Serviço indisponível');
    expect(s.find('preparation-form')).toBeNull();
  });

  it('cliente vê sem acesso', async () => {
    const s = await start(PATH, { 'GET /auth/me': { body: sessionBody('CUSTOMER') } });
    expect(s.find('message')?.textContent).toContain('não tem acesso');
    expect(s.calls.some((c) => c.path.includes('seed-catalog'))).toBe(false);
  });
});
