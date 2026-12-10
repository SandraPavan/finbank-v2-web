import axe from 'axe-core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { QrImageError, readQrImage } from '../support/qr';
import { type Answer, problem, sessionBody, start } from './support';

vi.mock('../support/qr', async (original) => ({ ...(await original<typeof import('../support/qr')>()), readQrImage: vi.fn() }));
const readImage = vi.mocked(readQrImage);

const CUSTOMER = { 'GET /auth/me': { body: sessionBody('CUSTOMER') } };
const ACCOUNT = 'GET /accounts/me';
const KEYS = 'GET /pix/keys';
const GENERATE = 'POST /pix/br-codes/generate';
const INTERPRET = 'POST /pix/br-codes/interpret';
const CONFIRM = 'POST /pix/payments';
const KEY_ID = '33333333-3333-4333-8333-333333333333';
const KEY_REF = '44444444-4444-4444-8444-444444444444';
const PAYMENT = '55555555-5555-4555-8555-555555555555';
const IDEM = /^[A-Za-z0-9_-]{22}$/;
/** O nome escrito no código nunca aparece: o destinatário vem da API. */
const CODE = '00020126330014br.gov.bcb.pix0111529982247255204000053039865406150.075802BR5914NOME DO CODIGO6009SAO PAULO62070503***6304ABCD';

const ownAccount = (status = 'ACTIVE', integrityHold = false): Answer => ({ body: { accountId: 'a1', status, integrityHold, balance: '100.00', currency: 'BRL' } });
const keyBody = (extra: Record<string, unknown> = {}) => ({ id: KEY_ID, type: 'CPF', value: '52998224725', status: 'ACTIVE', createdAt: '2026-11-30T15:00:00.000Z', deletedAt: null, ...extra });
const generated = (amount: string | null = '150.07'): Answer => ({
  body: { payload: CODE, keyType: 'CPF', key: '52998224725', amount, merchantName: 'ANA SOUZA', merchantCity: 'SAO PAULO' },
});
const interpreted = (extra: Record<string, unknown> = {}): Answer => ({
  body: { modality: 'STATIC', keyType: 'CPF', keyRef: KEY_REF, amount: '150.07', currency: 'BRL', recipient: { name: 'Ana Souza', document: '***.982.247-**' }, ...extra },
});
const payment = (extra: Record<string, unknown> = {}) => ({
  paymentId: PAYMENT, status: 'COMPLETED', rejectionReason: null, modality: 'PIX_COPY_PASTE', keyType: 'CPF', amount: '150.07', currency: 'BRL',
  recipient: { name: 'Ana Souza', document: '***.982.247-**' }, createdAt: '2026-11-30T15:00:00.000Z', ...extra,
});
const confirmed = (extra: Record<string, unknown> = {}, status = 201): Answer => ({ status, body: payment(extra) });
const routes = (extra: Record<string, Answer | Answer[]> = {}) => ({ ...CUSTOMER, [ACCOUNT]: ownAccount(), [KEYS]: { body: { items: [keyBody()] } }, ...extra });

type Screen = Awaited<ReturnType<typeof start>>;
const sent = (s: Screen, key: string) => s.calls.filter((c) => `${c.method} ${c.path}` === key);

async function axeClean(): Promise<void> {
  const result = await axe.run(document.body, { rules: { 'color-contrast': { enabled: false } } });
  expect(result.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
}

async function chooseImage(s: Screen): Promise<void> {
  const input = s.find<HTMLInputElement>('field-pix-code-image');
  if (input === null) {
    throw new Error('campo de imagem ausente');
  }
  const file = new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], 'qr.png', { type: 'image/png' });
  Object.defineProperty(input, 'files', { configurable: true, value: [file] });
  input.dispatchEvent(new Event('change'));
  await vi.waitFor(() => expect(readImage).toHaveBeenCalled());
  await new Promise((resolve) => setTimeout(resolve, 0));
  await s.fill({});
}

async function paste(s: Screen, code = CODE): Promise<void> {
  await s.fill({ 'pix-code': code });
  await s.click('pix-code-read');
}

afterEach(() => {
  readImage.mockReset();
  Reflect.deleteProperty(navigator, 'clipboard');
});

describe('receber com código', () => {
  it('a área do cliente leva a receber e a pagar com código', async () => {
    const s = await start('/inicio', routes({ 'GET /accounts/me/statement': { body: { accountId: 'a1', items: [], nextCursor: null } } }));
    expect(s.find('pix-receive-link')?.getAttribute('href')).toBe('/inicio/pix/receber');
    expect(s.find('pix-code-link')?.getAttribute('href')).toBe('/inicio/pix/codigo');
    await s.click('pix-receive-link');
    expect(document.activeElement?.textContent).toBe('Receber com código');
  });

  it('gera com valor: Copia e Cola, imagem QR com alternativa textual e foco no resultado; nada é gravado na tela', async () => {
    const s = await start('/inicio/pix/receber', routes({ [GENERATE]: generated() }));
    s.find<HTMLInputElement>('receive-key-CPF')?.click();
    await s.fill({ 'receive-amount': '150,07' });
    await s.click('receive-generate');
    expect(sent(s, GENERATE)[0]?.body).toEqual({ keyId: KEY_ID, amount: '150.07' });
    expect(s.find<HTMLTextAreaElement>('receive-code')?.value).toBe(CODE);
    expect(s.find('receive-amount-shown')?.textContent).toBe('R$ 150,07');
    expect(s.find('receive-merchant')?.textContent).toBe('ANA SOUZA');
    const svg = s.find('qr-image');
    expect(svg?.getAttribute('role')).toBe('img');
    expect(svg?.getAttribute('aria-label')).toContain('Copia e Cola');
    expect(svg?.querySelector('path')?.getAttribute('d')).toMatch(/^M\d+ \d+h1v1h-1z/);
    expect(document.activeElement?.textContent).toBe('Código para receber');
    await axeClean();
  });

  it('gera sem valor (fora do corpo); mudar a chave ou o valor descarta o código', async () => {
    const s = await start('/inicio/pix/receber', routes({ [GENERATE]: generated(null) }));
    s.find<HTMLInputElement>('receive-key-CPF')?.click();
    await s.click('receive-generate');
    expect(sent(s, GENERATE)[0]?.body).toEqual({ keyId: KEY_ID });
    expect(s.find('receive-amount-shown')?.textContent).toBe('Quem paga informa');
    await s.fill({ 'receive-amount': '1,00' });
    expect(s.find('receive-result')).toBeNull();
  });

  it('copiar: anuncia o resultado; sem área de transferência, seleciona o código e orienta', async () => {
    const writeText = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    const s = await start('/inicio/pix/receber', routes({ [GENERATE]: generated() }));
    s.find<HTMLInputElement>('receive-key-CPF')?.click();
    await s.click('receive-generate');
    await s.click('receive-copy');
    expect(writeText).toHaveBeenCalledWith(CODE);
    expect(s.find('receive-copy-status')?.textContent).toBe('Código copiado.');
    expect(s.find('receive-copy-status')?.getAttribute('role')).toBe('status');
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: () => Promise.reject(new Error('negado')) } });
    await s.click('receive-copy');
    expect(s.find('receive-copy-status')?.textContent).toBe('Não foi possível copiar. O código está selecionado; copie pelo teclado.');
    expect(document.activeElement).toBe(s.find('receive-code'));
  });

  it('campos conferidos antes da API: chave obrigatória com foco; valor inválido no campo', async () => {
    const s = await start('/inicio/pix/receber', routes({ [GENERATE]: generated() }));
    await s.click('receive-generate');
    expect(s.find('error-receive-key')?.textContent).toBe('Escolha uma chave.');
    expect(document.activeElement).toBe(s.find('receive-key-CPF'));
    s.find<HTMLInputElement>('receive-key-CPF')?.click();
    await s.fill({ 'receive-amount': '0' });
    await s.click('receive-generate');
    expect(s.find('error-receive-amount')?.textContent).toBe('Informe um valor maior que zero, com até duas casas decimais.');
    expect(sent(s, GENERATE)).toHaveLength(0);
  });

  it('sem chave ativa: orientação com link para as chaves; conta bloqueada: aviso sem formulário', async () => {
    const none = await start('/inicio/pix/receber', routes({ [KEYS]: { body: { items: [] } } }));
    expect(none.find('receive-no-key')?.textContent).toContain('Cadastre uma chave PIX para receber com código.');
    expect(none.find('receive-keys-link')?.getAttribute('href')).toBe('/inicio/chaves');
    expect(none.find('receive-form')).toBeNull();
    none.host.remove();
    const blocked = await start('/inicio/pix/receber', routes({ [ACCOUNT]: ownAccount('BLOCKED') }));
    expect(blocked.find('receive-blocked')?.textContent).toBe('Sua conta está bloqueada: você não pode gerar códigos.');
    expect(blocked.find('receive-form')).toBeNull();
  });

  it.each<[string, Answer, string]>([
    ['chave grande demais', problem(422, 'BRCODE_KEY_NOT_REPRESENTABLE'), 'Esta chave não cabe num código PIX. Escolha outra chave.'],
    ['chave excluída', problem(404, 'PIX_KEY_NOT_FOUND'), 'Esta chave não existe mais. Escolha outra.'],
    ['conta bloqueada', problem(409, 'ACCOUNT_BLOCKED'), 'Sua conta está bloqueada: você não pode gerar códigos.'],
  ])('geração recusada (%s): texto próprio', async (_label, answer, message) => {
    const s = await start('/inicio/pix/receber', routes({ [GENERATE]: answer }));
    s.find<HTMLInputElement>('receive-key-CPF')?.click();
    await s.click('receive-generate');
    expect(s.text()).toContain(message);
    expect(s.find('receive-result')).toBeNull();
  });
});

describe('pagar com código', () => {
  it('Copia e Cola: revisão com o destinatário da API (não o nome do código), valor sugerido editável e modalidade', async () => {
    const s = await start('/inicio/pix/codigo', routes({ [INTERPRET]: interpreted(), [CONFIRM]: confirmed() }));
    await paste(s, `  ${CODE}\n`);
    expect(sent(s, INTERPRET)[0]?.body).toEqual({ payload: CODE });
    expect(s.find('pix-recipient')?.textContent).toBe('Ana Souza');
    expect(s.text()).not.toContain('NOME DO CODIGO');
    expect(s.find('pix-review-modality')?.textContent).toBe('PIX Copia e Cola');
    expect(s.find('pix-suggested-amount')?.textContent).toBe('R$ 150,07');
    expect(s.value('pix-code-amount')).toBe('150,07');
    expect(document.activeElement?.textContent).toBe('Revisão');
    expect(sent(s, CONFIRM)).toHaveLength(0);
    await axeClean();
    await s.fill({ 'pix-code-amount': '99,9' });
    await s.click('pix-confirm');
    const [call] = sent(s, CONFIRM);
    expect(call?.body).toEqual({ modality: 'PIX_COPY_PASTE', payload: CODE, amount: '99.90', keyRef: KEY_REF });
    expect(call?.idempotencyKey).toMatch(IDEM);
    expect(s.find('pix-completed')?.textContent).toBe('PIX de R$ 150,07 concluído.');
    expect(s.find('pix-receipt-link')?.getAttribute('href')).toBe(`/inicio/pix/${PAYMENT}`);
    expect(document.activeElement?.textContent).toBe('Resultado');
    await axeClean();
  });

  it('código sem valor: o pagador informa; sem valor válido nada é enviado', async () => {
    const s = await start('/inicio/pix/codigo', routes({ [INTERPRET]: interpreted({ amount: null }), [CONFIRM]: confirmed() }));
    await paste(s);
    expect(s.find('pix-suggested-amount')).toBeNull();
    expect(s.value('pix-code-amount')).toBe('');
    await s.click('pix-confirm');
    expect(s.find('error-pix-code-amount')?.textContent).toBe('Informe um valor maior que zero, com até duas casas decimais.');
    expect(document.activeElement).toBe(s.find('field-pix-code-amount'));
    expect(sent(s, CONFIRM)).toHaveLength(0);
    await s.fill({ 'pix-code-amount': '10' });
    await s.click('pix-confirm');
    expect(sent(s, CONFIRM)[0]?.body).toMatchObject({ amount: '10.00' });
  });

  it.each<[string, Answer, string]>([
    ['inválido', problem(422, 'BRCODE_INVALID'), 'Código PIX inválido. Confira se copiou o código inteiro.'],
    ['não suportado', problem(422, 'BRCODE_UNSUPPORTED'), 'Este tipo de código PIX não é aceito aqui. Use um código estático.'],
    ['chave fora da turma', problem(404, 'PIX_KEY_NOT_FOUND'), 'Nenhuma chave PIX desta turma corresponde a este código.'],
  ])('código %s: recusado no campo, com foco, sem travar', async (_label, answer, message) => {
    const s = await start('/inicio/pix/codigo', routes({ [INTERPRET]: [answer, interpreted()] }));
    await paste(s);
    expect(s.find('error-pix-code')?.textContent).toBe(message);
    expect(document.activeElement).toBe(s.find('field-pix-code'));
    expect(s.find('pix-review-section')).toBeNull();
    await paste(s);
    expect(s.find('pix-review-section')).not.toBeNull();
    await axeClean();
  });

  it.each<[string, Answer, string]>([
    ['própria chave', problem(422, 'PIX_SELF_TRANSFER_NOT_ALLOWED'), 'Não é possível fazer PIX para uma chave sua.'],
    ['pagador bloqueado', problem(409, 'ACCOUNT_BLOCKED'), 'Sua conta está bloqueada: você não pode enviar PIX.'],
  ])('interpretação recusada (%s): texto próprio', async (_label, answer, message) => {
    const s = await start('/inicio/pix/codigo', routes({ [INTERPRET]: answer }));
    await paste(s);
    expect(s.text()).toContain(message);
  });

  it('código vazio: aviso no campo sem chamar a API', async () => {
    const s = await start('/inicio/pix/codigo', routes());
    await paste(s, '   ');
    expect(s.find('error-pix-code')?.textContent).toBe('Cole o código PIX.');
    expect(sent(s, INTERPRET)).toHaveLength(0);
  });

  it.each<[string, string]>([
    ['INSUFFICIENT_FUNDS', 'PIX não realizado: saldo insuficiente.'],
    ['INTEGRITY_HOLD', 'PIX não realizado: movimentações suspensas para conferência.'],
    ['RECIPIENT_UNAVAILABLE', 'PIX não realizado: o destinatário não pode receber agora.'],
  ])('recusado (%s) vem como resultado, com o motivo', async (reason, message) => {
    const s = await start('/inicio/pix/codigo', routes({ [INTERPRET]: interpreted(), [CONFIRM]: confirmed({ status: 'REJECTED', rejectionReason: reason }) }));
    await paste(s);
    await s.click('pix-confirm');
    expect(s.find('pix-rejected')?.textContent).toBe(message);
  });

  it('Alterar devolve o foco ao campo de origem: o texto colado ou a imagem (DEV-086)', async () => {
    const s = await start('/inicio/pix/codigo', routes({ [INTERPRET]: interpreted() }));
    await paste(s);
    expect(document.activeElement?.id).toBe('code-review-heading');
    await s.click('pix-change');
    expect(s.find('pix-review-section')).toBeNull();
    expect(document.activeElement).toBe(s.find('field-pix-code'));
    readImage.mockResolvedValue(CODE);
    await chooseImage(s);
    expect(document.activeElement?.id).toBe('code-review-heading');
    await s.click('pix-change');
    expect(document.activeElement).toBe(s.find('field-pix-code-image'));
  });

  it('código inválido na confirmação: texto próprio', async () => {
    const s = await start('/inicio/pix/codigo', routes({ [INTERPRET]: interpreted(), [CONFIRM]: problem(422, 'BRCODE_INVALID') }));
    await paste(s);
    await s.click('pix-confirm');
    expect(s.text()).toContain('Código PIX inválido. Confira se copiou o código inteiro.');
  });

  it('destinatário mudou: revisar de novo interpreta o mesmo código e é outra intenção', async () => {
    const s = await start('/inicio/pix/codigo', routes({
      [INTERPRET]: [interpreted(), interpreted({ keyRef: PAYMENT })],
      [CONFIRM]: [confirmed({ status: 'REJECTED', rejectionReason: 'RECIPIENT_CHANGED', recipient: null }), confirmed()],
    }));
    await paste(s);
    await s.click('pix-confirm');
    await s.click('pix-review-again');
    expect(sent(s, INTERPRET).map((c) => c.body)).toEqual([{ payload: CODE }, { payload: CODE }]);
    await s.click('pix-confirm');
    const [first, second] = sent(s, CONFIRM);
    expect(second?.body).toMatchObject({ keyRef: PAYMENT, payload: CODE });
    expect(second?.idempotencyKey).not.toBe(first?.idempotencyKey);
  });

  it('sem resposta: a nova tentativa usa a mesma chave; depois do resultado, outra; clique duplo envia uma vez', async () => {
    const s = await start('/inicio/pix/codigo', routes({ [INTERPRET]: interpreted(), [CONFIRM]: ['network', confirmed({}, 200), confirmed()] }));
    await paste(s);
    await s.click('pix-confirm');
    expect(s.find('pix-unknown')).not.toBeNull();
    await s.click('pix-confirm');
    expect(s.find('pix-replayed')).not.toBeNull();
    await paste(s);
    const button = s.find('pix-confirm');
    button?.click();
    button?.click();
    await vi.waitFor(() => expect(sent(s, CONFIRM)).toHaveLength(3));
    await s.fill({});
    const [first, second, third] = sent(s, CONFIRM);
    expect(second?.idempotencyKey).toBe(first?.idempotencyKey);
    expect(third?.idempotencyKey).not.toBe(second?.idempotencyKey);
  });

  it('valor alterado depois de uma resposta perdida é outra intenção', async () => {
    const s = await start('/inicio/pix/codigo', routes({ [INTERPRET]: interpreted(), [CONFIRM]: ['network', confirmed()] }));
    await paste(s);
    await s.click('pix-confirm');
    await s.fill({ 'pix-code-amount': '1,00' });
    await s.click('pix-confirm');
    const [first, second] = sent(s, CONFIRM);
    expect(second?.idempotencyKey).not.toBe(first?.idempotencyKey);
  });

  it('imagem: o texto lido segue como QR Code; a imagem não vai para a API; ler de novo não cria intenção', async () => {
    readImage.mockResolvedValue(`${CODE}\n`);
    const s = await start('/inicio/pix/codigo', routes({ [INTERPRET]: interpreted(), [CONFIRM]: confirmed({ modality: 'PIX_QR_STATIC' }) }));
    await chooseImage(s);
    await chooseImage(s);
    expect(readImage).toHaveBeenCalledTimes(2);
    expect(sent(s, INTERPRET).map((c) => c.body)).toEqual([{ payload: CODE }, { payload: CODE }]);
    expect(sent(s, CONFIRM)).toHaveLength(0);
    expect(s.find('pix-review-modality')?.textContent).toBe('PIX por QR Code');
    await s.click('pix-confirm');
    expect(sent(s, CONFIRM)).toHaveLength(1);
    expect(sent(s, CONFIRM)[0]?.body).toEqual({ modality: 'PIX_QR_STATIC', payload: CODE, amount: '150.07', keyRef: KEY_REF });
    for (const call of s.calls.filter((c) => c.method !== 'GET')) {
      expect(call.body).toBeTypeOf('object');
    }
    await axeClean();
  });

  it.each<[QrImageError['reason'], string]>([
    ['FORMAT', 'Escolha uma imagem PNG ou JPEG.'],
    ['SIZE', 'A imagem passa de 2 MB.'],
    ['UNREADABLE', 'Não encontramos um QR Code legível na imagem. Tente outra imagem ou cole o código.'],
  ])('imagem recusada (%s): aviso no campo, com foco, sem chamar a API', async (reason, message) => {
    readImage.mockRejectedValue(new QrImageError(reason));
    const s = await start('/inicio/pix/codigo', routes());
    await chooseImage(s);
    expect(s.find('error-pix-code-image')?.textContent).toBe(message);
    expect(document.activeElement).toBe(s.find('field-pix-code-image'));
    expect(sent(s, INTERPRET)).toHaveLength(0);
    await axeClean();
  });

  it('imagem com código recusado: aviso no campo da imagem', async () => {
    readImage.mockResolvedValue('lixo');
    const s = await start('/inicio/pix/codigo', routes({ [INTERPRET]: problem(422, 'BRCODE_INVALID') }));
    await chooseImage(s);
    expect(s.find('error-pix-code-image')?.textContent).toBe('Código PIX inválido. Confira se copiou o código inteiro.');
  });

  it('conta bloqueada ou em conferência: aviso, sem formulário', async () => {
    const blocked = await start('/inicio/pix/codigo', routes({ [ACCOUNT]: ownAccount('BLOCKED') }));
    expect(blocked.find('pix-payer-blocked')).not.toBeNull();
    expect(blocked.find('pix-code-form')).toBeNull();
    blocked.host.remove();
    const held = await start('/inicio/pix/codigo', routes({ [ACCOUNT]: ownAccount('ACTIVE', true) }));
    expect(held.find('pix-integrity-hold')).not.toBeNull();
    expect(held.find('pix-code-form')).toBeNull();
  });

  it('sigilo: código, chave, referência, valor e chave de idempotência fora de URL, armazenamento, título e console; HTML vira texto', async () => {
    const spies = (['log', 'error', 'warn', 'info', 'debug'] as const).map((m) => vi.spyOn(console, m));
    try {
      const html = '<img src=x onerror=alert(1)>';
      const s = await start('/inicio/pix/codigo', routes({ [INTERPRET]: interpreted({ recipient: { name: html, document: null } }), [CONFIRM]: confirmed() }));
      await paste(s);
      expect(s.find('pix-recipient')?.textContent).toBe(html);
      expect(s.host.querySelector('img')).toBeNull();
      await s.click('pix-confirm');
      const idem = sent(s, CONFIRM)[0]?.idempotencyKey ?? '-';
      const traces = [window.location.href, JSON.stringify(window.history.state), document.title, JSON.stringify({ ...localStorage }), JSON.stringify({ ...sessionStorage }), document.cookie, JSON.stringify(spies.flatMap((spy) => spy.mock.calls))].join('|');
      for (const value of [CODE, '52998224725', KEY_REF, idem, '150.07', '150,07']) {
        expect(traces).not.toContain(value);
      }
    } finally {
      spies.forEach((spy) => spy.mockRestore());
    }
  });
});

describe('modalidade no histórico e no comprovante', () => {
  it.each<[string, string]>([
    ['PIX_KEY', 'PIX por chave'],
    ['PIX_COPY_PASTE', 'PIX Copia e Cola'],
    ['PIX_QR_STATIC', 'PIX por QR Code'],
  ])('%s', async (modality, label) => {
    const s = await start('/inicio/pix/historico', routes({ 'GET /pix/payments': { body: { items: [payment({ modality })], nextCursor: null } } }));
    expect(s.find('pix-history-modality')?.textContent).toBe(`(${label}, CPF)`);
    s.host.remove();
    const receipt = await start(`/inicio/pix/${PAYMENT}`, routes({ [`GET /pix/payments/${PAYMENT}`]: { body: payment({ modality }) } }));
    expect(receipt.find('pix-receipt-modality')?.textContent).toBe(label);
  });
});
