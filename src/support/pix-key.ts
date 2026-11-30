import type { PixKey, PixKeyType } from '../api/api';

/** Só apresentação: a API decide o limite. */
export const MAX_PIX_KEYS = 5;

export const PIX_KEY_LABELS: Readonly<Record<PixKeyType, string>> = {
  CPF: 'CPF',
  PHONE: 'Celular',
  EMAIL: 'E-mail',
  RANDOM: 'Chave aleatória',
};

const CPF = /^(\d{3})(\d{3})(\d{3})(\d{2})$/;
const MOBILE = /^\+55(\d{2})(\d{5})(\d{4})$/;

/** Valor para leitura: CPF e celular formatados; o que não estiver no formato canônico aparece como veio. */
export function formatPixKey(type: PixKeyType, value: string): string {
  if (type === 'CPF') {
    return value.replace(CPF, '$1.$2.$3-$4');
  }
  if (type === 'PHONE') {
    return value.replace(MOBILE, '+55 $1 $2-$3');
  }
  return value;
}

/** Tipos com no máximo uma chave ativa (CPF, celular, e-mail) que já têm chave. A aleatória pode repetir. */
export function takenTypes(keys: readonly PixKey[]): ReadonlySet<PixKeyType> {
  return new Set(keys.map((key) => key.type).filter((type) => type !== 'RANDOM'));
}
