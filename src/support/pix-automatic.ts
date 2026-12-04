import type {
  AppNotification,
  AuthorizationRole,
  AuthorizationStatus,
  ExecutionRejection,
  FailureClass,
  OccurrenceStatus,
  PixAutomaticAuthorization,
  PixAutomaticOccurrence,
  SuspensionReason,
} from '../api/api';
import { formatBusinessDate } from './business-date';
import { formatBRL } from './money';

export const AUTHORIZATION_STATUS_LABELS: Readonly<Record<AuthorizationStatus, string>> = {
  PENDING: 'Aguardando decisão do pagador',
  ACTIVE: 'Ativa',
  REJECTED: 'Rejeitada',
  CANCELLED: 'Cancelada',
  EXPIRED: 'Expirada',
};

export const ROLE_LABELS: Readonly<Record<AuthorizationRole, string>> = { RECEIVER: 'Você recebe', PAYER: 'Você paga' };

/** O cliente não vê a suspensão técnica (D63): a ocorrência continua vencida até ser paga ou rejeitada. */
export const OCCURRENCE_STATUS_LABELS: Readonly<Record<OccurrenceStatus, string>> = {
  SCHEDULED: 'Agendada',
  DUE: 'Vencida, aguardando pagamento',
  PROCESSING: 'Em processamento',
  COMPLETED: 'Paga',
  REJECTED: 'Não paga',
  CANCELLED: 'Cancelada',
};

/** Motivo da rejeição de uma competência, para completar "não realizado: …". */
export const EXECUTION_REJECTION_LABELS: Readonly<Record<ExecutionRejection, string>> = {
  INSUFFICIENT_FUNDS: 'saldo insuficiente do pagador',
  PAYER_ACCOUNT_BLOCKED: 'conta do pagador bloqueada',
  RECEIVER_ACCOUNT_BLOCKED: 'conta do recebedor bloqueada',
  PAYER_UNAVAILABLE: 'pagador indisponível',
  RECEIVER_UNAVAILABLE: 'recebedor indisponível',
};

/** Classe neutra da última falha técnica, para o facilitador (D59): sem mensagem técnica. */
export const FAILURE_CLASS_LABELS: Readonly<Record<FailureClass, string>> = {
  DATABASE_UNAVAILABLE: 'banco de dados indisponível',
  CONTENTION: 'disputa com outra operação',
  TIMEOUT: 'tempo esgotado',
  INCONSISTENT_STATE: 'estado inconsistente',
  CONSTRAINT_VIOLATION: 'restrição do banco de dados',
  UNKNOWN: 'falha não classificada',
};

export const SUSPENSION_REASON_LABELS: Readonly<Record<SuspensionReason, string>> = {
  EXHAUSTED: 'tentativas esgotadas',
  PERMANENT: 'falha permanente',
  WINDOW: 'janela de recuperação vencida',
};

/** `2027-02` → `02/2027`. */
export function formatCompetence(value: string): string {
  return `${value.slice(5, 7)}/${value.slice(0, 4)}`;
}

/**
 * Ações que a tela oferece pelo papel e pelo estado vindos da API (P2). Esconder um botão é só apresentação: a API
 * continua decidindo e a recusa dela é sempre mostrada.
 */
export function authorizationActions(authorization: PixAutomaticAuthorization): { readonly decide: boolean; readonly cancel: boolean } {
  const { role, status } = authorization;
  return {
    decide: role === 'PAYER' && status === 'PENDING',
    cancel: status === 'ACTIVE' || (role === 'RECEIVER' && status === 'PENDING'),
  };
}

/** Só o recebedor ajusta, e só enquanto a competência não foi processada. */
export function canAdjust(authorization: PixAutomaticAuthorization, occurrence: PixAutomaticOccurrence): boolean {
  return authorization.role === 'RECEIVER' && (occurrence.status === 'SCHEDULED' || occurrence.status === 'DUE');
}

function payment(n: AppNotification): string {
  return `Pagamento de ${n.amount === null ? '' : formatBRL(n.amount)} da competência ${n.competence === null ? '' : formatCompetence(n.competence)}`;
}

/**
 * Texto da notificação montado só com o tipo e as referências (P5): nunca texto vindo do servidor nem nome da outra
 * parte, que aparece mascarada no detalhe da autorização.
 */
export function notificationText(n: AppNotification): string {
  switch (n.type) {
    case 'AUTHORIZATION_REQUESTED':
      return 'Você recebeu um pedido de autorização de PIX Automático.';
    case 'AUTHORIZATION_APPROVED':
      return 'Sua solicitação de PIX Automático foi aprovada pelo pagador.';
    case 'AUTHORIZATION_REJECTED':
      return 'Sua solicitação de PIX Automático foi rejeitada pelo pagador.';
    case 'AUTHORIZATION_CANCELLED':
      return 'Uma autorização de PIX Automático foi cancelada pela outra parte.';
    case 'AUTHORIZATION_EXPIRED':
      return 'Uma autorização de PIX Automático expirou.';
    case 'OCCURRENCE_UPCOMING':
      return `${payment(n)} vence em ${n.dueDate === null ? '' : formatBusinessDate(n.dueDate)}.`;
    case 'OCCURRENCE_COMPLETED':
      return `${payment(n)} concluído.`;
    case 'OCCURRENCE_REJECTED':
      return `${payment(n)} não realizado: ${n.rejectionReason === null ? '' : EXECUTION_REJECTION_LABELS[n.rejectionReason]}.`;
    case 'UNKNOWN':
      return 'Há uma atualização numa autorização de PIX Automático.';
  }
}
