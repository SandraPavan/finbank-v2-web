/** Valor monetário da API: reais com duas casas, em texto, sem sinal. */
const MONEY = /^(0|[1-9][0-9]*)\.([0-9]{2})$/;

export function isMoney(value: string): boolean {
  return MONEY.test(value);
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
