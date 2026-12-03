import { describe, expect, it } from 'vitest';
import { checkImageFile, decodeQrPixels, MAX_IMAGE_BYTES, qrMatrix, qrPixels, QrImageError } from '../support/qr';

const PAYLOAD = '00020126330014br.gov.bcb.pix0111529982247255204000053039865406150.075802BR5914NOME DO CODIGO6009SAO PAULO62070503***6304ABCD';

async function reason(work: Promise<unknown>): Promise<string> {
  const error = await work.then(() => 'ACCEPTED', (e: unknown) => (e instanceof QrImageError ? e.reason : 'OTHER'));
  return error;
}

describe('QR', () => {
  it('a matriz gerada do payload é lida de volta pelo leitor, com margem', async () => {
    const matrix = qrMatrix(PAYLOAD);
    expect(matrix.length).toBeGreaterThan(21);
    expect(matrix[0]?.every((dark) => !dark)).toBe(true);
    const { data, width, height } = qrPixels(matrix, 4);
    expect(await decodeQrPixels(data, width, height)).toBe(PAYLOAD);
  });

  it('pixels sem QR: nada lido', async () => {
    const blank = new Uint8ClampedArray(100 * 100 * 4).fill(255);
    expect(await decodeQrPixels(blank, 100, 100)).toBeNull();
  });

  it('arquivo: PNG e JPEG pelos bytes iniciais, até 2 MB; outro formato ou maior, recusado', async () => {
    const png = new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0])]);
    const jpeg = new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0])]);
    expect(await reason(checkImageFile(png))).toBe('ACCEPTED');
    expect(await reason(checkImageFile(jpeg))).toBe('ACCEPTED');
    expect(await reason(checkImageFile(new Blob(['GIF89a'], { type: 'image/png' })))).toBe('FORMAT');
    expect(await reason(checkImageFile(new Blob([])))).toBe('FORMAT');
    const big = new Uint8Array(MAX_IMAGE_BYTES + 1);
    big.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    expect(await reason(checkImageFile(new Blob([big])))).toBe('SIZE');
    const limit = new Uint8Array(MAX_IMAGE_BYTES);
    limit.set([0xff, 0xd8, 0xff]);
    expect(await reason(checkImageFile(new Blob([limit])))).toBe('ACCEPTED');
  });
});
