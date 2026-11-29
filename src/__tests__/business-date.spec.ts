import { describe, expect, it } from 'vitest';
import { formatBusinessDate, inBusinessRange, isBusinessDate } from '../support/business-date';

describe('data de negócio', () => {
  it.each([
    ['2030-06-15', '15/06/2030'],
    ['2000-01-01', '01/01/2000'],
    ['2099-12-31', '31/12/2099'],
    ['2024-02-29', '29/02/2024'],
    ['2000-02-29', '29/02/2000'],
  ])('%s → %s, sem conversão de fuso', (value, shown) => {
    expect(formatBusinessDate(value)).toBe(shown);
  });

  it.each(['', '2030-6-15', '15/06/2030', '2030-13-01', '2030-00-10', '2030-04-31', '2023-02-29', '2100-02-29', '2030-06-15T00:00', ' 2030-06-15'])(
    '%j não é data de negócio',
    (value) => {
      expect(isBusinessDate(value)).toBe(false);
      expect(() => formatBusinessDate(value)).toThrow(TypeError);
    },
  );

  it.each([
    ['2000-01-01', true], ['2099-12-31', true], ['1999-12-31', false], ['2100-01-01', false], ['2030-02-30', false],
  ] as const)('faixa: %s → %s', (value, ok) => {
    expect(inBusinessRange(value)).toBe(ok);
  });

  it('o mesmo resultado em qualquer fuso do navegador (nenhum Date envolvido)', () => {
    const original = process.env['TZ'];
    try {
      for (const zone of ['America/Sao_Paulo', 'Pacific/Kiritimati', 'Pacific/Pago_Pago', 'UTC']) {
        process.env['TZ'] = zone;
        expect(formatBusinessDate('2030-01-01')).toBe('01/01/2030');
      }
    } finally {
      process.env['TZ'] = original;
    }
  });
});
