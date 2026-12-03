import type { Modality, Period, PixKeyType, PixPaymentStatus, RejectionReason } from '../api/api';
import { inBusinessRange, isBusinessDate } from './business-date';

/** Modalidade da operação, no extrato, no histórico e no comprovante. */
export const MODALITY_LABELS: Readonly<Record<Modality, string>> = { PIX_KEY: 'PIX por chave', PIX_COPY_PASTE: 'PIX Copia e Cola', PIX_QR_STATIC: 'PIX por QR Code' };

export const STATUS_LABELS: Readonly<Record<PixPaymentStatus, string>> = { COMPLETED: 'Concluído', REJECTED: 'Recusado' };

/** Motivo de uma tentativa recusada, para completar "PIX não realizado: …". */
export const REJECTION_LABELS: Readonly<Record<RejectionReason, string>> = {
  RECIPIENT_CHANGED: 'o destinatário mudou desde a revisão; revise de novo',
  INSUFFICIENT_FUNDS: 'saldo insuficiente',
  PAYER_ACCOUNT_BLOCKED: 'sua conta está bloqueada',
  RECIPIENT_UNAVAILABLE: 'o destinatário não pode receber agora',
  SELF_TRANSFER: 'a chave é sua',
  INTEGRITY_HOLD: 'movimentações suspensas para conferência',
};

export const KEY_HINTS: Readonly<Record<PixKeyType, string>> = {
  CPF: 'Com ou sem pontos e traço.',
  PHONE: 'Com DDD; o +55 é opcional.',
  EMAIL: 'O e-mail cadastrado na chave.',
  RANDOM: 'Os 36 caracteres da chave.',
};

/** Conferência só de forma, para avisar no campo; a API valida e decide. */
export function looksLikeKey(type: PixKeyType, raw: string): boolean {
  const value = raw.trim();
  switch (type) {
    case 'CPF':
      return /^(\d{11}|\d{3}\.\d{3}\.\d{3}-\d{2})$/.test(value);
    case 'PHONE': {
      const digits = value.replace(/[\s()-]/g, '');
      return /^(\+55)?[1-9]{2}9\d{8}$/.test(digits);
    }
    case 'EMAIL':
      return /^[^@\s]+@[^@\s]+$/.test(value);
    case 'RANDOM':
      return /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/.test(value);
  }
}

/** Mesmo limite da API: só para avisar no campo. */
export const MAX_PERIOD_DAYS = 366;

const dayNumber = (value: string): number => Date.UTC(Number(value.slice(0, 4)), Number(value.slice(5, 7)) - 1, Number(value.slice(8, 10))) / 86_400_000;

/** Período digitado (pontas opcionais): null se alguma data é inválida, o início vem depois do fim ou passa de 366 dias. */
export function checkPeriod(from: string, to: string): Period | null {
  const valid = (value: string): boolean => value === '' || (isBusinessDate(value) && inBusinessRange(value));
  if (!valid(from) || !valid(to)) {
    return null;
  }
  if (from !== '' && to !== '' && (from > to || dayNumber(to) - dayNumber(from) + 1 > MAX_PERIOD_DAYS)) {
    return null;
  }
  return { from, to };
}
