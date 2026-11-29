/** Data de negócio do ambiente (`YYYY-MM-DD`), sem fuso: tratada só como texto, nunca convertida por `Date`. */
const FORMAT = /^([0-9]{4})-([0-9]{2})-([0-9]{2})$/;
export const MIN_BUSINESS_DATE = '2000-01-01';
export const MAX_BUSINESS_DATE = '2099-12-31';

function daysIn(year: number, month: number): number {
  if (month === 2) {
    return year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0) ? 29 : 28;
  }
  return [4, 6, 9, 11].includes(month) ? 30 : 31;
}

/** Data real no formato do contrato. */
export function isBusinessDate(value: string): boolean {
  const match = FORMAT.exec(value);
  if (match === null) {
    return false;
  }
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  return month >= 1 && month <= 12 && day >= 1 && day <= daysIn(year, month);
}

/** Dentro da faixa aceita pela API; a comparação de texto vale porque o formato é fixo. */
export function inBusinessRange(value: string): boolean {
  return isBusinessDate(value) && value >= MIN_BUSINESS_DATE && value <= MAX_BUSINESS_DATE;
}

/** `2030-06-15` → `15/06/2030`. */
export function formatBusinessDate(value: string): string {
  const match = FORMAT.exec(value);
  if (match === null || !isBusinessDate(value)) {
    throw new TypeError('data de negócio esperada');
  }
  return `${match[3]}/${match[2]}/${match[1]}`;
}
