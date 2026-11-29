import { describe, expect, it } from 'vitest';
import { formatBRL, isMoney } from '../support/money';

describe('valor monetário', () => {
  it.each([
    ['0.00', 'R$ 0,00'],
    ['0.01', 'R$ 0,01'],
    ['150.08', 'R$ 150,08'],
    ['999.99', 'R$ 999,99'],
    ['1000.00', 'R$ 1.000,00'],
    ['10000.00', 'R$ 10.000,00'],
    ['1234567.89', 'R$ 1.234.567,89'],
    // 9007199254740993 centavos: além do maior inteiro exato de um double.
    ['90071992547409.93', 'R$ 90.071.992.547.409,93'],
    ['123456789012345678901234.56', 'R$ 123.456.789.012.345.678.901.234,56'],
  ])('%s → %s, exato', (value, shown) => {
    expect(formatBRL(value)).toBe(shown);
  });

  it.each(['', '1', '1.0', '1.000', '-1.00', '01.00', '1,00', ' 1.00', '1.00 ', '1e3.00', 'NaN', '0x10.00'])('%j fora do contrato', (value) => {
    expect(isMoney(value)).toBe(false);
    expect(() => formatBRL(value)).toThrow(TypeError);
  });
});
