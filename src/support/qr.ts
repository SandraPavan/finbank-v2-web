import { encode } from 'uqr';

/** Imagem aceita para leitura (D32): PNG ou JPEG de até 2 MB, lida só no navegador e nunca enviada à API. */
export const MAX_IMAGE_BYTES = 2 * 1024 * 1024;

/** Maior lado desenhado para a leitura: limita a memória sem perder um QR legível. */
const MAX_SIDE = 1600;

export type ImageProblem = 'FORMAT' | 'SIZE' | 'UNREADABLE';

export class QrImageError extends Error {
  constructor(readonly reason: ImageProblem) {
    super(reason);
    this.name = 'QrImageError';
  }
}

/** Módulos do QR (true = escuro), com margem de quatro módulos. A imagem é só a apresentação do payload da API. */
export function qrMatrix(payload: string): readonly (readonly boolean[])[] {
  return encode(payload, { ecc: 'M', border: 4 }).data;
}

/** Pixels RGBA de uma matriz, `scale` pixels por módulo. */
export function qrPixels(matrix: readonly (readonly boolean[])[], scale: number): { data: Uint8ClampedArray; width: number; height: number } {
  const side = matrix.length * scale;
  const data = new Uint8ClampedArray(side * side * 4).fill(255);
  for (let y = 0; y < side; y += 1) {
    const row = matrix[Math.floor(y / scale)] ?? [];
    for (let x = 0; x < side; x += 1) {
      if (row[Math.floor(x / scale)] === true) {
        const at = (y * side + x) * 4;
        data[at] = 0;
        data[at + 1] = 0;
        data[at + 2] = 0;
      }
    }
  }
  return { data, width: side, height: side };
}

const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const JPEG = [0xff, 0xd8, 0xff];

function readBytes(blob: Blob): Promise<ArrayBuffer> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      resolve(reader.result as ArrayBuffer);
    };
    reader.onerror = () => {
      reject(new QrImageError('UNREADABLE'));
    };
    reader.readAsArrayBuffer(blob);
  });
}

/** Tamanho e formato pelos bytes iniciais, não pelo nome nem pelo tipo declarado. */
export async function checkImageFile(file: Blob): Promise<void> {
  if (file.size > MAX_IMAGE_BYTES) {
    throw new QrImageError('SIZE');
  }
  const head = new Uint8Array(await readBytes(file.slice(0, PNG.length)));
  const starts = (signature: readonly number[]): boolean => signature.every((byte, i) => head[i] === byte);
  if (!starts(PNG) && !starts(JPEG)) {
    throw new QrImageError('FORMAT');
  }
}

/** Texto do QR nos pixels; null se não houver um legível. O leitor só é carregado quando uma imagem é escolhida. */
export async function decodeQrPixels(data: Uint8ClampedArray, width: number, height: number): Promise<string | null> {
  const { default: jsQR } = await import('jsqr');
  const found = jsQR(data, width, height, { inversionAttempts: 'attemptBoth' });
  return found === null || found.data === '' ? null : found.data;
}

/** Lê o QR de uma imagem escolhida pelo cliente, sem enviá-la a lugar nenhum. */
export async function readQrImage(file: File): Promise<string> {
  await checkImageFile(file);
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new QrImageError('UNREADABLE');
  }
  try {
    const ratio = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * ratio));
    const height = Math.max(1, Math.round(bitmap.height * ratio));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (context === null) {
      throw new QrImageError('UNREADABLE');
    }
    context.fillStyle = '#fff';
    context.fillRect(0, 0, width, height);
    context.drawImage(bitmap, 0, 0, width, height);
    const text = await decodeQrPixels(context.getImageData(0, 0, width, height).data, width, height);
    if (text === null) {
      throw new QrImageError('UNREADABLE');
    }
    return text;
  } finally {
    bitmap.close();
  }
}
