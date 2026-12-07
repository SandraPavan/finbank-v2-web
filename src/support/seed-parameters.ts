// Parâmetros da massa do seed (número de clientes e crédito inicial), conferidos na tela antes do envio, como a API
// confere de novo. Usado pela preparação e pelo reinício de turma.
import type { SeedSummary } from '../api/api';
import { TEXTS } from '../texts';
import { compareMoney, parseAmount } from './money';

export interface SeedParameterErrors {
  customers?: string;
  initialCredit?: string;
}

export type SeedParameters =
  | { readonly ok: true; readonly customers: number; readonly initialCredit: string }
  | { readonly ok: false; readonly errors: SeedParameterErrors };

export function checkSeedParameters(seed: SeedSummary, customers: string, initialCredit: string): SeedParameters {
  const errors: SeedParameterErrors = {};
  const count = /^[0-9]{1,2}$/.test(customers.trim()) ? Number.parseInt(customers.trim(), 10) : Number.NaN;
  if (!(count >= seed.customers.min && count <= seed.customers.max)) {
    errors.customers = TEXTS.customersRange(seed.customers.min, seed.customers.max);
  }
  const credit = parseAmount(initialCredit, { allowZero: true });
  if (credit === null) {
    errors.initialCredit = TEXTS.initialCreditInvalid;
  } else if (compareMoney(credit, seed.initialCredit.max) > 0) {
    errors.initialCredit = TEXTS.initialCreditLimit;
  }
  return credit === null || Object.keys(errors).length > 0 ? { ok: false, errors } : { ok: true, customers: count, initialCredit: credit };
}

/** Campos recusados pela API (`VALIDATION_ERROR`) em mensagens da tela. */
export function refusedSeedParameters(seed: SeedSummary, fields: readonly string[]): SeedParameterErrors {
  return {
    ...(fields.includes('customers') ? { customers: TEXTS.customersRange(seed.customers.min, seed.customers.max) } : {}),
    ...(fields.includes('initialCredit') ? { initialCredit: TEXTS.initialCreditInvalid } : {}),
  };
}

/** Valores iniciais dos campos, no formato digitado (vírgula decimal). */
export function seedDefaults(seed: SeedSummary): { customers: string; initialCredit: string } {
  return { customers: String(seed.customers.default), initialCredit: seed.initialCredit.default.replace('.', ',') };
}
