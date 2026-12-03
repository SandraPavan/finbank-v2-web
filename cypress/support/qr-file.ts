import { qrMatrix, qrPixels } from '../../src/support/qr';

type Bytes = ReturnType<typeof Cypress.Buffer.from>;

/** Arquivo para `selectFile`. */
export interface TestFile {
  readonly contents: Bytes;
  readonly fileName: string;
  readonly mimeType: string;
}

function png(data: Uint8ClampedArray, width: number, height: number): Promise<Bytes> {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (context === null) {
    return Promise.reject(new Error('canvas indisponível'));
  }
  context.putImageData(new ImageData(new Uint8ClampedArray(data), width, height), 0, 0);
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob === null) {
        reject(new Error('PNG não gerado'));
        return;
      }
      void blob.arrayBuffer().then((buffer) => {
        resolve(Cypress.Buffer.from(buffer));
      });
    }, 'image/png');
  });
}

/** PNG com o QR do texto, gerado no próprio teste (fora da aplicação). */
export function qrPng(payload: string): Cypress.Chainable<TestFile> {
  const { data, width, height } = qrPixels(qrMatrix(payload), 6);
  return cy.wrap(png(data, width, height).then((contents) => ({ contents, fileName: 'qr.png', mimeType: 'image/png' })), { log: false });
}

/** PNG legível, mas sem QR. */
export function blankPng(): Cypress.Chainable<TestFile> {
  return cy.wrap(png(new Uint8ClampedArray(120 * 120 * 4).fill(255), 120, 120).then((contents) => ({ contents, fileName: 'branco.png', mimeType: 'image/png' })), { log: false });
}

/** GIF (formato não aceito), mesmo com nome e tipo de PNG. */
export const gifAsPng: TestFile = { contents: Cypress.Buffer.from('GIF89a\u0001\u0000\u0001\u0000'), fileName: 'imagem.png', mimeType: 'image/png' };

/** Cabeçalho PNG com mais de 2 MB. */
export function bigPng(): TestFile {
  const bytes = new Uint8Array(2 * 1024 * 1024 + 1);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  return { contents: Cypress.Buffer.from(bytes), fileName: 'grande.png', mimeType: 'image/png' };
}
