import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { compareMoney, formatBRL, isMoney, parseAmount } from '../support/money';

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

describe('valor digitado do crédito', () => {
  it.each([
    ['150,07', '150.07'], ['150.07', '150.07'], ['150,5', '150.50'], ['150', '150.00'], ['0,01', '0.01'], [' 7 ', '7.00'],
    ['0007', '7.00'], ['000,10', '0.10'], ['999999999,99', '999999999.99'], ['1000', '1000.00'],
  ])('%j → %s, exato', (typed, normalized) => {
    expect(parseAmount(typed)).toBe(normalized);
  });

  it.each(['', '0', '0,00', '00.0', '-1', '1.000,00', '1,000.00', '1,234', '1e3', 'NaN', 'R$ 10', '10,', ',5', '1234567890', '1 000', '0x10', 'Infinity'])(
    '%j recusado',
    (typed) => {
      expect(parseAmount(typed)).toBeNull();
    },
  );
});

describe('dinheiro sem ponto flutuante', () => {
  // Até nove dígitos inteiros cabem exatos num double, então a conversão não muda o resultado nos testes de
  // comportamento; a regra é não converter, e esta verificação a protege onde valores monetários são tratados.
  it.each(['src/support/money.ts', 'src/views/CustomerAccountView.vue', 'src/components/StatementSection.vue', 'src/views/CustomerAreaView.vue'])(
    '%s não converte valores para número',
    (path) => {
      expect(readFileSync(path, 'utf8')).not.toMatch(/parseFloat|parseInt|Number\(|toFixed|Math\.round|\* ?100\b/);
    },
  );
});

describe('crédito inicial e comparação', () => {
  it('zero só quando permitido', () => {
    expect(parseAmount('0,00', { allowZero: true })).toBe('0.00');
    expect(parseAmount('0', { allowZero: true })).toBe('0.00');
    expect(parseAmount('0,00')).toBeNull();
  });

  it.each([
    ['1000.00', '1000.00', 0], ['1000.01', '1000.00', 1], ['999.99', '1000.00', -1], ['0.00', '0.01', -1],
    ['90071992547409.93', '90071992547409.92', 1], ['10.00', '9.99', 1],
  ])('compara %s com %s sem converter: %i', (a, b, sign) => {
    expect(Math.sign(compareMoney(a, b))).toBe(sign);
  });
});
