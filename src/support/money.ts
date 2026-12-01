/** Valor monetário da API: reais com duas casas, em texto, sem sinal. */
const MONEY = /^(0|[1-9][0-9]*)\.([0-9]{2})$/;
/** Como MONEY, com sinal quando negativo (divergências da reconciliação). */
const SIGNED_MONEY = /^-?(0|[1-9][0-9]*)\.([0-9]{2})$/;

export function isMoney(value: string): boolean {
  return MONEY.test(value);
}

export function isSignedMoney(value: string): boolean {
  return SIGNED_MONEY.test(value) && value !== '-0.00';
}

/**
 * Apresenta o texto decimal da API em reais (`1234.56` → `R$ 1.234,56`) só por manipulação de texto:
 * nenhum valor passa por número de ponto flutuante, então os centavos ficam exatos em qualquer tamanho.
 */
export function formatBRL(value: string): string {
  const match = MONEY.exec(value);
  if (match === null) {
    throw new TypeError('valor monetário esperado');
  }
  const [, reais = '', cents = ''] = match;
  const groups: string[] = [];
  for (let end = reais.length; end > 0; end -= 3) {
    groups.unshift(reais.slice(Math.max(0, end - 3), end));
  }
  return `R$ ${groups.join('.')},${cents}`;
}

/** Como `formatBRL`, aceitando o sinal negativo (`-0.07` → `-R$ 0,07`), também só por texto. */
export function formatSignedBRL(value: string): string {
  if (!isSignedMoney(value)) {
    throw new TypeError('valor monetário esperado');
  }
  return value.startsWith('-') ? `-${formatBRL(value.slice(1))}` : formatBRL(value);
}

/** Valor digitado: inteiros (até nove dígitos) e até duas casas, com vírgula ou ponto; sem separador de milhar. */
const TYPED = /^([0-9]{1,9})(?:[.,]([0-9]{1,2}))?$/;

/**
 * Normaliza o valor digitado para o texto do contrato (`150,5` → `150.50`), só por manipulação de texto.
 * Devolve null se o formato não serve ou se o valor é zero.
 */
export function parseAmount(typed: string, options: { readonly allowZero?: boolean } = {}): string | null {
  const match = TYPED.exec(typed.trim());
  if (match === null) {
    return null;
  }
  const reais = (match[1] ?? '').replace(/^0+(?=[0-9])/, '');
  const cents = (match[2] ?? '').padEnd(2, '0');
  return reais === '0' && cents === '00' && options.allowZero !== true ? null : `${reais}.${cents}`;
}

/** Compara dois valores do contrato (`150.07`) sem converter para número: pelo comprimento e depois pelo texto. */
export function compareMoney(a: string, b: string): number {
  const [left, right] = [a.replace('.', ''), b.replace('.', '')].map((digits) => digits.replace(/^0+(?=[0-9])/, ''));
  return (left ?? '').length - (right ?? '').length || ((left ?? '') < (right ?? '') ? -1 : (left ?? '') > (right ?? '') ? 1 : 0);
}
