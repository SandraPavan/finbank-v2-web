import { isBusinessDate } from '../support/business-date';
import { isMoney, isSignedMoney } from '../support/money';
import { type Http, oneOf, record, text } from './http';

export type Profile = 'CUSTOMER' | 'FACILITATOR';
export type CustomerStatus = 'ACTIVE' | 'DISABLED';

export interface SessionInfo {
  readonly identityId: string;
  readonly profile: Profile;
  readonly workspaceId: string | null;
  readonly passwordChangeRequired: boolean;
}

export interface Workspace {
  readonly workspaceId: string;
  readonly alias: string | null;
  /** Código que a turma tinha ao ser arquivada pelo reinício; nulo nas ativas. */
  readonly archivedAlias: string | null;
  /** Turma anterior, quando esta nasceu de um reinício. */
  readonly previousWorkspaceId: string | null;
}

export interface EnrollmentState {
  /** Há código vigente. */
  readonly active: boolean;
  /** Turma compartilhada: o onboarding exige código. */
  readonly required: boolean;
}

export interface WorkspaceDetail extends Workspace {
  readonly modality: 'SHARED' | 'ISOLATED';
  readonly status: 'ACTIVE' | 'ARCHIVED';
  readonly enrollment: EnrollmentState;
}

export type ApprovalMode = 'AUTOMATIC' | 'MANUAL';

export interface OnboardingPolicy {
  readonly mode: ApprovalMode;
  readonly revision: number;
}

export type EducationalMode = 'STUDENT' | 'CONTROLLED';
export type EducationalPreset = 'NONE' | 'ALL' | 'LAB';

/** Configuração educacional vigente da turma, como a API resolveu. */
export interface EducationalConfig {
  readonly revision: number;
  readonly stale: boolean;
  readonly mode: EducationalMode;
  /** null em CONTROLLED. */
  readonly preset: EducationalPreset | null;
  readonly enabledDefectIds: readonly string[];
  readonly environment: 'ISOLATED' | 'SHARED';
  readonly availableDefectIds: readonly string[];
}

/** O que a pessoa escolheu; o código de laboratório só existe no corpo do envio. */
export type EducationalChoice =
  | { readonly mode: 'STUDENT'; readonly preset: { readonly kind: 'NONE' } | { readonly kind: 'ALL' } | { readonly kind: 'LAB'; readonly code: string } }
  | { readonly mode: 'CONTROLLED'; readonly enabledDefectIds: readonly string[] };

export interface SimulationClock {
  /** `YYYY-MM-DD`, sem fuso. */
  readonly date: string;
  readonly revision: number;
}

export interface IssuedEnrollmentCode {
  readonly code: string;
  readonly enrollment: EnrollmentState;
}

/** Sem CPF, telefone nem credencial: o contrato não os traz. */
export interface OnboardingRequestSummary {
  readonly requestId: string;
  readonly status: OnboardingStatus;
  readonly name: string;
  readonly email: string;
  readonly businessDate: string;
  readonly createdAt: string;
  readonly decidedAt: string | null;
}

export interface StatusChange {
  readonly fromStatus: AccountStatus;
  readonly toStatus: AccountStatus;
  readonly justification: string;
  readonly changedAt: string;
}

/** Conta de um cliente vista pelo facilitador; saldo em texto, nunca convertido para número. */
export interface CustomerAccount {
  readonly accountId: string;
  readonly status: AccountStatus;
  /** Bloqueio de integridade ativo (conta ou turma); independe de `status`, que é o bloqueio pelo facilitador. */
  readonly integrityHold: boolean;
  readonly balance: string;
  /** Do mais recente ao mais antigo. */
  readonly history: readonly StatusChange[];
}

export interface EducationalCredit {
  readonly amount: string;
  /** A mesma chave e o mesmo conteúdo devolveram o crédito original. */
  readonly replayed: boolean;
}

export interface SeedSummary {
  readonly seedId: string;
  readonly version: number;
  readonly description: string;
  readonly customers: { readonly min: number; readonly max: number; readonly default: number };
  readonly initialCredit: { readonly min: string; readonly max: string; readonly default: string };
}

export interface PreparationForm {
  readonly seedId: string;
  readonly seedVersion: number;
  readonly alias: string;
  readonly modality: 'SHARED' | 'ISOLATED';
  readonly customers: number;
  /** Já normalizado (`100.00`). */
  readonly initialCredit: string;
}

export interface PreparedCustomer {
  readonly reference: string;
  readonly customerId: string;
  readonly email: string;
  readonly initialBalance: string;
  /** Só na resposta da preparação; o relatório consultado depois nunca a traz. */
  readonly temporaryCredential: string | null;
  readonly credentialExpiresAt: string | null;
}

export interface PreparationReport {
  readonly preparationId: string;
  readonly workspaceId: string;
  readonly alias: string;
  readonly customers: readonly PreparedCustomer[];
}

export interface ResetForm {
  /** Código atual da turma, digitado como confirmação. */
  readonly confirmAlias: string;
  readonly customers: number;
  /** Já normalizado (`100.00`). */
  readonly initialCredit: string;
}

/** Reinício da turma: a nova (com credenciais só na primeira resposta) e a anterior, arquivada. */
export interface WorkspaceReset {
  readonly resetId: string;
  readonly previousWorkspace: { readonly workspaceId: string; readonly archivedAlias: string | null };
  readonly workspace: PreparationReport;
  /** Repetição com a mesma chave: o resultado gravado, sem credenciais. */
  readonly replayed: boolean;
}

export interface Customer {
  readonly customerId: string;
  readonly email: string;
  readonly status: CustomerStatus;
}

/** Página da API; `next` é o deslocamento ou o cursor opaco da continuação, null na última. */
export interface Page<T, C = number> {
  readonly items: readonly T[];
  readonly next: C | null;
}

export type OnboardingStatus = 'PENDING' | 'APPROVED' | 'REJECTED';

export interface OnboardingForm {
  readonly alias: string;
  readonly enrollmentCode: string;
  readonly name: string;
  readonly cpf: string;
  readonly birthDate: string;
  readonly email: string;
  readonly phone: string;
  readonly password: string;
}

export type OnboardingResult =
  | { readonly status: 'APPROVED'; readonly requestId: string }
  | { readonly status: 'PENDING'; readonly requestId: string; readonly statusCredential: string; readonly statusCredentialExpiresAt: string };

export type AccountStatus = 'ACTIVE' | 'BLOCKED';

export interface OwnAccount {
  readonly accountId: string;
  readonly status: AccountStatus;
  /** Movimentações suspensas por bloqueio de integridade; a API não manda o detalhe. */
  readonly integrityHold: boolean;
  /** Reais com duas casas, em texto: nunca convertido para número. */
  readonly balance: string;
}

export type EntryType = 'EDUCATIONAL_CREDIT' | 'TRANSFER' | 'REVERSAL';
export type Modality = 'PIX_KEY' | 'PIX_COPY_PASTE' | 'PIX_QR_STATIC';

export interface StatementItem {
  readonly entryId: string;
  readonly type: EntryType;
  readonly modality: Modality | null;
  readonly direction: 'CREDIT' | 'DEBIT';
  readonly amount: string;
  readonly occurredAt: string;
}

export const PIX_KEY_TYPES = ['CPF', 'PHONE', 'EMAIL', 'RANDOM'] as const;
export type PixKeyType = (typeof PIX_KEY_TYPES)[number];

/** Chave PIX como a API devolve: o valor é canônico e vem do cadastro (ou gerado, na aleatória). */
export interface PixKey {
  readonly id: string;
  readonly type: PixKeyType;
  readonly value: string;
  readonly status: 'ACTIVE' | 'DELETED';
  readonly createdAt: string;
  readonly deletedAt: string | null;
}

/** `replayed`: a mesma intenção já tinha sido registrada (200); nada foi feito de novo. */
export interface CreatedPixKey {
  readonly key: PixKey;
  readonly replayed: boolean;
}

/** Período de calendário (YYYY-MM-DD, inclusivo); vazio = sem essa ponta. */
export interface Period {
  readonly from: string;
  readonly to: string;
}

export const NO_PERIOD: Period = Object.freeze({ from: '', to: '' });

export const PIX_PAYMENT_STATUSES = ['COMPLETED', 'REJECTED'] as const;
export type PixPaymentStatus = (typeof PIX_PAYMENT_STATUSES)[number];
export const REJECTION_REASONS = ['RECIPIENT_CHANGED', 'SELF_TRANSFER', 'RECIPIENT_UNAVAILABLE', 'PAYER_ACCOUNT_BLOCKED', 'INSUFFICIENT_FUNDS', 'INTEGRITY_HOLD'] as const;
export type RejectionReason = (typeof REJECTION_REASONS)[number];

/** Destinatário como a API apresenta: nome (ou e-mail mascarado) e CPF mascarado, quando houver. */
export interface Recipient {
  readonly name: string;
  readonly document: string | null;
}

export interface PixPreview {
  readonly keyType: PixKeyType;
  readonly keyRef: string;
  readonly amount: string;
  readonly recipient: Recipient;
}

/** Intenção gravada: concluída (com a transferência) ou recusada (com o motivo, sem lançamento). */
export interface PixPayment {
  readonly paymentId: string;
  readonly status: PixPaymentStatus;
  readonly rejectionReason: RejectionReason | null;
  readonly keyType: PixKeyType;
  readonly modality: Modality;
  readonly amount: string;
  readonly recipient: Recipient | null;
  readonly createdAt: string;
}

/** Código gerado de uma chave própria (D28 a D31): o payload vem pronto da API; a imagem é só a apresentação dele. */
export interface GeneratedBrCode {
  readonly payload: string;
  readonly keyType: PixKeyType;
  readonly key: string;
  readonly amount: string | null;
  readonly merchantName: string;
  readonly merchantCity: string;
}

/** Interpretação de um código: destinatário resolvido na turma pela API, nunca o nome escrito no código. */
export interface InterpretedBrCode {
  readonly keyType: PixKeyType;
  readonly keyRef: string;
  /** Valor sugerido pelo código; null quando o pagador informa. */
  readonly amount: string | null;
  readonly recipient: Recipient;
}

/** Origem declarada do código no pagamento. */
export type CodeModality = 'PIX_COPY_PASTE' | 'PIX_QR_STATIC';

/** `replayed`: a mesma intenção já tinha sido registrada (200); é o resultado gravado. */
export interface ConfirmedPixPayment {
  readonly payment: PixPayment;
  readonly replayed: boolean;
}

export interface PixHistoryFilter extends Period {
  /** Vazio = todos. */
  readonly status: PixPaymentStatus | '';
}

/** Divergência como a API apresenta: valores em reais com sinal, em texto; contas técnicas sem cliente. */
export type Divergence =
  | {
      readonly type: 'BALANCE_MISMATCH';
      readonly accountId: string;
      readonly customerId: string | null;
      readonly recorded: string;
      readonly ledger: string;
      readonly difference: string;
    }
  | {
      readonly type: 'UNBALANCED_OPERATION';
      readonly operationId: string;
      readonly entryCount: number;
      readonly sum: string;
      readonly accounts: readonly { readonly accountId: string; readonly customerId: string | null }[];
    }
  | { readonly type: 'WORKSPACE_TOTAL_NONZERO'; readonly total: string };

export type DivergenceType = Divergence['type'];

export interface ReconciliationRun {
  readonly runId: string;
  readonly purpose: 'CHECK' | 'RELEASE';
  readonly triggeredBy: 'FACILITATOR' | 'OPERATOR';
  readonly consistent: boolean;
  readonly accountCount: number;
  readonly operationCount: number;
  readonly divergences: readonly Divergence[];
  readonly createdAt: string;
}

export interface IntegrityHold {
  readonly holdId: string;
  readonly scope: 'ACCOUNT' | 'WORKSPACE';
  readonly accountId: string | null;
  readonly customerId: string | null;
  readonly reason: DivergenceType;
  readonly originRunId: string;
  readonly createdAt: string;
  readonly status: 'ACTIVE' | 'RELEASED';
  readonly releasedAt: string | null;
  readonly releaseRunId: string | null;
  readonly releaseJustification: string | null;
}

export interface ReconciliationOutcome {
  readonly run: ReconciliationRun;
  /** Só os criados agora; um bloqueio já ativo não se repete. */
  readonly createdHolds: readonly IntegrityHold[];
}

/** Vazio = ativos e encerrados. */
export type HoldStatusFilter = 'ACTIVE' | 'RELEASED' | '';

export const AUTHORIZATION_STATUSES = ['PENDING', 'ACTIVE', 'REJECTED', 'CANCELLED', 'EXPIRED'] as const;
export type AuthorizationStatus = (typeof AUTHORIZATION_STATUSES)[number];
export const AUTHORIZATION_ROLES = ['RECEIVER', 'PAYER'] as const;
export type AuthorizationRole = (typeof AUTHORIZATION_ROLES)[number];
export const AUTHORIZATION_ACTORS = ['RECEIVER', 'PAYER', 'SYSTEM'] as const;
export type AuthorizationActor = (typeof AUTHORIZATION_ACTORS)[number];

/** Autorização de PIX Automático como a API apresenta a quem é parte: papel, estado e termos vêm sempre dela. */
export interface PixAutomaticAuthorization {
  readonly authorizationId: string;
  /** Papel de quem consulta. */
  readonly role: AuthorizationRole;
  readonly status: AuthorizationStatus;
  readonly statusChangedBy: AuthorizationActor | null;
  readonly description: string;
  readonly defaultAmount: string;
  readonly suggestedLimit: string;
  /** Definido pelo pagador na aprovação; null antes dela. */
  readonly approvedLimit: string | null;
  readonly dueDay: number;
  readonly startDate: string;
  readonly endDate: string | null;
  /** A outra parte, mascarada como na prévia do PIX. */
  readonly counterpart: Recipient;
  readonly createdAt: string;
  readonly statusChangedAt: string | null;
}

/** `replayed`: a mesma solicitação já tinha sido registrada (200). */
export interface RequestedAuthorization {
  readonly authorization: PixAutomaticAuthorization;
  readonly replayed: boolean;
}

/** Termos propostos pelo recebedor; dinheiro em texto do contrato, datas de negócio `YYYY-MM-DD`. */
export interface AuthorizationRequestForm {
  readonly payerKeyType: PixKeyType;
  readonly payerKey: string;
  readonly description: string;
  readonly defaultAmount: string;
  readonly suggestedLimit: string;
  readonly dueDay: number;
  readonly startDate: string;
  /** null: sem data final. */
  readonly endDate: string | null;
}

/** Vazio = todos. */
export interface AuthorizationFilter {
  readonly role: AuthorizationRole | '';
  readonly status: AuthorizationStatus | '';
}

export const OCCURRENCE_STATUSES = ['SCHEDULED', 'DUE', 'PROCESSING', 'COMPLETED', 'REJECTED', 'CANCELLED'] as const;
export type OccurrenceStatus = (typeof OCCURRENCE_STATUSES)[number];
export const EXECUTION_REJECTIONS = ['INSUFFICIENT_FUNDS', 'PAYER_ACCOUNT_BLOCKED', 'RECEIVER_ACCOUNT_BLOCKED', 'PAYER_UNAVAILABLE', 'RECEIVER_UNAVAILABLE'] as const;
export type ExecutionRejection = (typeof EXECUTION_REJECTIONS)[number];

/** Uma competência da autorização: paga (com a operação) ou rejeitada (com o motivo) quando terminou. */
export interface PixAutomaticOccurrence {
  readonly occurrenceId: string;
  readonly authorizationId: string;
  readonly competence: string;
  readonly dueDate: string;
  readonly amount: string;
  readonly status: OccurrenceStatus;
  readonly operationId: string | null;
  readonly rejectionReason: ExecutionRejection | null;
}

/** Classes neutras de falha técnica e motivos de suspensão, como a API devolve ao facilitador (D59). */
export const FAILURE_CLASSES = ['DATABASE_UNAVAILABLE', 'CONTENTION', 'TIMEOUT', 'INCONSISTENT_STATE', 'CONSTRAINT_VIOLATION', 'UNKNOWN'] as const;
export type FailureClass = (typeof FAILURE_CLASSES)[number];
export const SUSPENSION_REASONS = ['EXHAUSTED', 'PERMANENT', 'WINDOW'] as const;
export type SuspensionReason = (typeof SUSPENSION_REASONS)[number];

/** Série de tentativas técnicas de uma ocorrência; só o facilitador vê. */
export interface OccurrenceRecovery {
  readonly series: number;
  readonly attempts: number;
  readonly lastFailureClass: FailureClass;
  readonly lastFailureAt: string;
  readonly nextAttemptAt: string | null;
  readonly suspended: boolean;
  readonly suspensionReason: SuspensionReason | null;
}

/** Ocorrência vista pelo facilitador: resultado, recuperação e as partes por e-mail (P3, P5). */
export interface FacilitatorOccurrence extends PixAutomaticOccurrence {
  readonly recovery: OccurrenceRecovery | null;
  readonly description: string;
  readonly payerEmail: string;
  readonly receiverEmail: string;
}

/** Estado do processamento automático da turma. */
export interface ProcessingState {
  readonly paused: boolean;
  readonly changedAt: string | null;
  readonly lastCycleAt: string | null;
  readonly activeClaims: number;
}

/** Resultado da varredura: competências geradas, vencidas e agendadas. */
export interface RescanCounts {
  readonly generated: number;
  readonly due: number;
  readonly scheduled: number;
}

export const NOTIFICATION_TYPES = [
  'AUTHORIZATION_REQUESTED',
  'AUTHORIZATION_APPROVED',
  'AUTHORIZATION_REJECTED',
  'AUTHORIZATION_CANCELLED',
  'AUTHORIZATION_EXPIRED',
  'OCCURRENCE_UPCOMING',
  'OCCURRENCE_COMPLETED',
  'OCCURRENCE_REJECTED',
] as const;
/** `UNKNOWN`: tipo que esta versão da interface não conhece; mostrado com uma mensagem genérica. */
export type NotificationType = (typeof NOTIFICATION_TYPES)[number] | 'UNKNOWN';

/** Notificação interna: só tipo e referências; o texto é montado pela interface, sem dados da outra parte. */
export interface AppNotification {
  readonly notificationId: string;
  readonly type: NotificationType;
  readonly authorizationId: string;
  readonly competence: string | null;
  readonly dueDate: string | null;
  readonly amount: string | null;
  readonly rejectionReason: ExecutionRejection | null;
  readonly createdAt: string;
  readonly readAt: string | null;
}

export interface IssuedCredential {
  readonly temporaryCredential: string;
  readonly expiresAt: string;
}

function nullableText(value: unknown): string | null {
  return value === null ? null : text(value);
}

function session(value: unknown): SessionInfo {
  const body = record(value);
  if (typeof body['passwordChangeRequired'] !== 'boolean') {
    throw new TypeError('lógico esperado');
  }
  return {
    identityId: text(body['identityId']),
    profile: oneOf(body['profile'], ['CUSTOMER', 'FACILITATOR']),
    workspaceId: nullableText(body['workspaceId']),
    passwordChangeRequired: body['passwordChangeRequired'],
  };
}

/** Login, troca e conclusão sempre trazem o token do novo contexto. */
function openedSession(value: unknown): SessionInfo {
  text(record(value)['csrfToken']);
  return session(value);
}

function workspace(value: unknown): Workspace {
  const body = record(value);
  return {
    workspaceId: text(body['workspaceId']),
    alias: nullableText(body['alias']),
    // Ausentes valem nulo: campos acrescentados pelo reinício de turma.
    archivedAlias: body['archivedAlias'] === undefined ? null : nullableText(body['archivedAlias']),
    previousWorkspaceId: body['previousWorkspaceId'] === undefined ? null : nullableText(body['previousWorkspaceId']),
  };
}

function revision(value: unknown): number {
  if (!Number.isSafeInteger(value) || (value as number) < 0) {
    throw new TypeError('revisão esperada');
  }
  return value as number;
}

function flag(value: unknown): boolean {
  if (typeof value !== 'boolean') {
    throw new TypeError('lógico esperado');
  }
  return value;
}

function businessDate(value: unknown): string {
  const date = text(value);
  if (!isBusinessDate(date)) {
    throw new TypeError('data de negócio esperada');
  }
  return date;
}

function enrollmentState(value: unknown): EnrollmentState {
  const body = record(value);
  revision(body['revision']);
  return { active: flag(body['active']), required: flag(body['required']) };
}

function workspaceDetail(value: unknown): WorkspaceDetail {
  const body = record(value);
  return {
    ...workspace(value),
    modality: oneOf(body['modality'], ['SHARED', 'ISOLATED']),
    status: oneOf(body['status'], ['ACTIVE', 'ARCHIVED']),
    enrollment: enrollmentState(body['enrollment']),
  };
}

function policy(value: unknown): OnboardingPolicy {
  const body = record(value);
  return { mode: oneOf(body['mode'], ['AUTOMATIC', 'MANUAL']), revision: revision(body['revision']) };
}

function clock(value: unknown): SimulationClock {
  const body = record(value);
  return { date: businessDate(body['date']), revision: revision(body['revision']) };
}

const DEFECT_ID = /^d-[0-9a-f]{16}$/;

function defectIds(value: unknown): readonly string[] {
  if (!Array.isArray(value)) {
    throw new TypeError('lista esperada');
  }
  return value.map((id) => {
    if (typeof id !== 'string' || !DEFECT_ID.test(id)) {
      throw new TypeError('identificador de defeito esperado');
    }
    return id;
  });
}

function educationalConfig(value: unknown): EducationalConfig {
  const body = record(value);
  const mode = oneOf(body['mode'], ['STUDENT', 'CONTROLLED']);
  const rawPreset = body['preset'];
  const preset = rawPreset === null ? null : oneOf(record(rawPreset)['kind'], ['NONE', 'ALL', 'LAB']);
  if ((mode === 'STUDENT') !== (preset !== null)) {
    throw new TypeError('preset incoerente com o modo');
  }
  return {
    revision: revision(body['revision']),
    stale: flag(body['stale']),
    mode,
    preset,
    enabledDefectIds: defectIds(body['enabledDefectIds']),
    environment: oneOf(body['environment'], ['ISOLATED', 'SHARED']),
    availableDefectIds: defectIds(body['availableDefectIds']),
  };
}

const ENROLLMENT_CODE = /^[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}$/;

function issuedCode(value: unknown): IssuedEnrollmentCode {
  const code = text(record(value)['code']);
  if (!ENROLLMENT_CODE.test(code)) {
    throw new TypeError('código esperado');
  }
  return { code, enrollment: enrollmentState(value) };
}

function onboardingRequest(value: unknown): OnboardingRequestSummary {
  const body = record(value);
  return {
    requestId: text(body['requestId']),
    status: oneOf(body['status'], ['PENDING', 'APPROVED', 'REJECTED']),
    name: text(body['name']),
    email: text(body['email']),
    businessDate: businessDate(body['businessDate']),
    createdAt: instant(body['createdAt']),
    decidedAt: body['decidedAt'] === null ? null : instant(body['decidedAt']),
  };
}

const STATUS = ['ACTIVE', 'DISABLED'] as const;

function customer(value: unknown): Customer {
  const body = record(value);
  return { customerId: text(body['customerId']), email: text(body['email']), status: oneOf(body['status'], STATUS) };
}

function page<T>(item: (value: unknown) => T) {
  return (value: unknown): Page<T> => {
    const { items, nextOffset } = record(value);
    if (!Array.isArray(items) || !(nextOffset === null || Number.isSafeInteger(nextOffset))) {
      throw new TypeError('página esperada');
    }
    return { items: items.map(item), next: nextOffset as number | null };
  };
}

function instant(value: unknown): string {
  const iso = text(value);
  if (Number.isNaN(Date.parse(iso))) {
    throw new TypeError('data esperada');
  }
  return iso;
}

function pixKey(value: unknown): PixKey {
  const body = record(value);
  const status = oneOf(body['status'], ['ACTIVE', 'DELETED']);
  const deletedAt = body['deletedAt'] === null ? null : instant(body['deletedAt']);
  if ((status === 'DELETED') !== (deletedAt !== null)) {
    throw new TypeError('data de exclusão incoerente com o estado');
  }
  return { id: text(body['id']), type: oneOf(body['type'], PIX_KEY_TYPES), value: text(body['value']), status, createdAt: instant(body['createdAt']), deletedAt };
}

/** Listas de chaves trazem só as ativas. */
function activePixKeys(items: unknown): readonly PixKey[] {
  if (!Array.isArray(items)) {
    throw new TypeError('lista de chaves esperada');
  }
  const keys = items.map(pixKey);
  if (keys.some((key) => key.status !== 'ACTIVE')) {
    throw new TypeError('a lista traz só chaves ativas');
  }
  return keys;
}

function money(value: unknown): string {
  const amount = text(value);
  if (!isMoney(amount)) {
    throw new TypeError('valor monetário esperado');
  }
  return amount;
}

const ONBOARDING_STATUS = ['PENDING', 'APPROVED', 'REJECTED'] as const;
const STATUS_CREDENTIAL = /^[0-9A-HJKMNP-TV-Z]{4}(-[0-9A-HJKMNP-TV-Z]{4}){4}$/;

function onboardingResult(value: unknown): OnboardingResult {
  const body = record(value);
  const requestId = text(body['requestId']);
  const status = oneOf(body['status'], ['APPROVED', 'PENDING']);
  if (status === 'APPROVED') {
    return { status, requestId };
  }
  const statusCredential = text(body['statusCredential']);
  if (!STATUS_CREDENTIAL.test(statusCredential)) {
    throw new TypeError('credencial esperada');
  }
  return { status, requestId, statusCredential, statusCredentialExpiresAt: instant(body['statusCredentialExpiresAt']) };
}

function ownAccount(value: unknown): OwnAccount {
  const body = record(value);
  oneOf(body['currency'], ['BRL']);
  return {
    accountId: text(body['accountId']),
    status: oneOf(body['status'], ['ACTIVE', 'BLOCKED']),
    integrityHold: flag(body['integrityHold']),
    balance: money(body['balance']),
  };
}

function statementItem(value: unknown): StatementItem {
  const body = record(value);
  oneOf(body['status'], ['COMPLETED']);
  return {
    entryId: text(body['entryId']),
    type: oneOf(body['type'], ['EDUCATIONAL_CREDIT', 'TRANSFER', 'REVERSAL']),
    modality: body['modality'] === null ? null : oneOf(body['modality'], ['PIX_KEY', 'PIX_COPY_PASTE', 'PIX_QR_STATIC']),
    direction: oneOf(body['direction'], ['CREDIT', 'DEBIT']),
    amount: money(body['amount']),
    occurredAt: instant(body['occurredAt']),
  };
}

function statusChange(value: unknown): StatusChange {
  const body = record(value);
  return {
    fromStatus: oneOf(body['fromStatus'], ['ACTIVE', 'BLOCKED']),
    toStatus: oneOf(body['toStatus'], ['ACTIVE', 'BLOCKED']),
    justification: text(body['justification']),
    changedAt: instant(body['changedAt']),
  };
}

function customerAccount(value: unknown): CustomerAccount {
  const body = record(value);
  const history = body['history'];
  if (!Array.isArray(history)) {
    throw new TypeError('histórico esperado');
  }
  return {
    accountId: text(body['accountId']),
    status: oneOf(body['status'], ['ACTIVE', 'BLOCKED']),
    integrityHold: flag(body['integrityHold']),
    balance: money(body['balance']),
    history: history.map(statusChange),
  };
}

function educationalCredit(value: unknown): EducationalCredit {
  const body = record(value);
  return { amount: money(body['amount']), replayed: flag(body['replayed']) };
}

function integer(value: unknown): number {
  if (!Number.isSafeInteger(value)) {
    throw new TypeError('inteiro esperado');
  }
  return value as number;
}

function seedSummary(value: unknown): SeedSummary {
  const body = record(value);
  const parameters = record(body['parameters']);
  const customers = record(parameters['customers']);
  const credit = record(parameters['initialCredit']);
  return {
    seedId: text(body['seedId']),
    version: integer(body['version']),
    description: text(body['description']),
    customers: { min: integer(customers['min']), max: integer(customers['max']), default: integer(customers['default']) },
    initialCredit: { min: money(credit['min']), max: money(credit['max']), default: money(credit['default']) },
  };
}

const TEMPORARY_CREDENTIAL = /^[0-9A-HJKMNP-TV-Z]{4}(-[0-9A-HJKMNP-TV-Z]{4}){4}$/;

function preparation(withCredentials: boolean) {
  return (value: unknown): PreparationReport => {
    const body = record(value);
    const customers = body['customers'];
    if (!Array.isArray(customers)) {
      throw new TypeError('clientes esperados');
    }
    return {
      preparationId: text(body['preparationId']),
      workspaceId: text(body['workspaceId']),
      alias: text(body['alias']),
      customers: customers.map((item: unknown) => {
        const customer = record(item);
        const credential = withCredentials ? text(customer['temporaryCredential']) : null;
        if (credential !== null && !TEMPORARY_CREDENTIAL.test(credential)) {
          throw new TypeError('credencial esperada');
        }
        if (!withCredentials && ('temporaryCredential' in customer || 'credentialExpiresAt' in customer)) {
          throw new TypeError('o relatório não traz credenciais');
        }
        return {
          reference: text(customer['reference']),
          customerId: text(customer['customerId']),
          email: text(customer['email']),
          initialBalance: money(customer['initialBalance']),
          temporaryCredential: credential,
          credentialExpiresAt: withCredentials ? instant(customer['credentialExpiresAt']) : null,
        };
      }),
    };
  };
}

/** A primeira resposta traz as credenciais; a repetição, nenhuma. */
function workspaceReset(value: unknown): WorkspaceReset {
  const body = record(value);
  const previous = record(body['previousWorkspace']);
  const nested = record(body['workspace']);
  const customers = Array.isArray(nested['customers']) ? (nested['customers'] as unknown[]) : [];
  const replayed = !customers.some((item) => typeof item === 'object' && item !== null && 'temporaryCredential' in item);
  return {
    resetId: text(body['resetId']),
    previousWorkspace: { workspaceId: text(previous['workspaceId']), archivedAlias: nullableText(previous['archivedAlias']) },
    workspace: preparation(!replayed)(nested),
    replayed,
  };
}

function recipient(value: unknown): Recipient {
  const body = record(value);
  return { name: text(body['name']), document: nullableText(body['document']) };
}

function pixPayment(value: unknown): PixPayment {
  const body = record(value);
  const status = oneOf(body['status'], PIX_PAYMENT_STATUSES);
  const rejectionReason = body['rejectionReason'] === null ? null : oneOf(body['rejectionReason'], REJECTION_REASONS);
  if ((status === 'REJECTED') !== (rejectionReason !== null)) {
    throw new TypeError('motivo incoerente com a situação');
  }
  oneOf(body['currency'], ['BRL']);
  return {
    paymentId: text(body['paymentId']),
    status,
    rejectionReason,
    keyType: oneOf(body['keyType'], PIX_KEY_TYPES),
    modality: oneOf(body['modality'], ['PIX_KEY', 'PIX_COPY_PASTE', 'PIX_QR_STATIC']),
    amount: money(body['amount']),
    recipient: body['recipient'] === null ? null : recipient(body['recipient']),
    createdAt: instant(body['createdAt']),
  };
}

function signedMoney(value: unknown): string {
  const amount = text(value);
  if (!isSignedMoney(amount)) {
    throw new TypeError('valor monetário esperado');
  }
  return amount;
}

const DIVERGENCE_TYPES = ['BALANCE_MISMATCH', 'UNBALANCED_OPERATION', 'WORKSPACE_TOTAL_NONZERO'] as const;

function divergence(value: unknown): Divergence {
  const body = record(value);
  const type = oneOf(body['type'], DIVERGENCE_TYPES);
  switch (type) {
    case 'BALANCE_MISMATCH':
      return {
        type,
        accountId: text(body['accountId']),
        customerId: nullableText(body['customerId']),
        recorded: signedMoney(body['recorded']),
        ledger: signedMoney(body['ledger']),
        difference: signedMoney(body['difference']),
      };
    case 'UNBALANCED_OPERATION': {
      const accounts = body['accounts'];
      if (!Array.isArray(accounts)) {
        throw new TypeError('contas esperadas');
      }
      return {
        type,
        operationId: text(body['operationId']),
        entryCount: integer(body['entryCount']),
        sum: signedMoney(body['sum']),
        accounts: accounts.map((item: unknown) => {
          const account = record(item);
          return { accountId: text(account['accountId']), customerId: nullableText(account['customerId']) };
        }),
      };
    }
    case 'WORKSPACE_TOTAL_NONZERO':
      return { type, total: signedMoney(body['total']) };
  }
}

function reconciliationRun(value: unknown): ReconciliationRun {
  const body = record(value);
  const divergences = body['divergences'];
  if (!Array.isArray(divergences)) {
    throw new TypeError('divergências esperadas');
  }
  const consistent = flag(body['consistent']);
  if (consistent !== (divergences.length === 0)) {
    throw new TypeError('resultado incoerente com as divergências');
  }
  return {
    runId: text(body['runId']),
    purpose: oneOf(body['purpose'], ['CHECK', 'RELEASE']),
    triggeredBy: oneOf(body['triggeredBy'], ['FACILITATOR', 'OPERATOR']),
    consistent,
    accountCount: integer(body['accountCount']),
    operationCount: integer(body['operationCount']),
    divergences: divergences.map(divergence),
    createdAt: instant(body['createdAt']),
  };
}

function integrityHold(value: unknown): IntegrityHold {
  const body = record(value);
  const scope = oneOf(body['scope'], ['ACCOUNT', 'WORKSPACE']);
  const status = oneOf(body['status'], ['ACTIVE', 'RELEASED']);
  const accountId = nullableText(body['accountId']);
  const releasedAt = body['releasedAt'] === null ? null : instant(body['releasedAt']);
  if ((scope === 'ACCOUNT') !== (accountId !== null) || (status === 'RELEASED') !== (releasedAt !== null)) {
    throw new TypeError('bloqueio incoerente');
  }
  return {
    holdId: text(body['holdId']),
    scope,
    accountId,
    customerId: nullableText(body['customerId']),
    reason: oneOf(body['reason'], DIVERGENCE_TYPES),
    originRunId: text(body['originRunId']),
    createdAt: instant(body['createdAt']),
    status,
    releasedAt,
    releaseRunId: nullableText(body['releaseRunId']),
    releaseJustification: nullableText(body['releaseJustification']),
  };
}

/** Página com cursor opaco: só repassado como a API o devolveu. */
function cursorPage<T>(item: (value: unknown) => T): (value: unknown) => Page<T, string> {
  return (value) => {
    const { items, nextCursor } = record(value);
    if (!Array.isArray(items) || !(nextCursor === null || (typeof nextCursor === 'string' && nextCursor !== ''))) {
      throw new TypeError('página esperada');
    }
    return { items: items.map(item), next: nextCursor };
  };
}

const COMPETENCE = /^[0-9]{4}-(0[1-9]|1[0-2])$/;

function competence(value: unknown): string {
  const raw = text(value);
  if (!COMPETENCE.test(raw)) {
    throw new TypeError('competência esperada');
  }
  return raw;
}

function nullableInstant(value: unknown): string | null {
  return value === null ? null : instant(value);
}

function pixAutomaticAuthorization(value: unknown): PixAutomaticAuthorization {
  const body = record(value);
  oneOf(body['currency'], ['BRL']);
  oneOf(body['frequency'], ['MONTHLY']);
  const status = oneOf(body['status'], AUTHORIZATION_STATUSES);
  const approvedLimit = body['approvedLimit'] === null ? null : money(body['approvedLimit']);
  const dueDay = integer(body['dueDay']);
  if (dueDay < 1 || dueDay > 31) {
    throw new TypeError('dia de vencimento esperado');
  }
  return {
    authorizationId: text(body['authorizationId']),
    role: oneOf(body['role'], AUTHORIZATION_ROLES),
    status,
    statusChangedBy: body['statusChangedBy'] === null ? null : oneOf(body['statusChangedBy'], AUTHORIZATION_ACTORS),
    description: text(body['description']),
    defaultAmount: money(body['defaultAmount']),
    suggestedLimit: money(body['suggestedLimit']),
    approvedLimit,
    dueDay,
    startDate: businessDate(body['startDate']),
    endDate: body['endDate'] === null ? null : businessDate(body['endDate']),
    counterpart: recipient(body['counterpart']),
    createdAt: instant(body['createdAt']),
    statusChangedAt: nullableInstant(body['statusChangedAt']),
  };
}

function pixAutomaticOccurrence(value: unknown): PixAutomaticOccurrence {
  const body = record(value);
  oneOf(body['currency'], ['BRL']);
  const status = oneOf(body['status'], OCCURRENCE_STATUSES);
  const operationId = nullableText(body['operationId']);
  const rejectionReason = body['rejectionReason'] === null ? null : oneOf(body['rejectionReason'], EXECUTION_REJECTIONS);
  if ((status === 'COMPLETED') !== (operationId !== null) || (status === 'REJECTED') !== (rejectionReason !== null)) {
    throw new TypeError('resultado incoerente com o estado');
  }
  return {
    occurrenceId: text(body['occurrenceId']),
    authorizationId: text(body['authorizationId']),
    competence: competence(body['competence']),
    dueDate: businessDate(body['dueDate']),
    amount: money(body['amount']),
    status,
    operationId,
    rejectionReason,
  };
}

function occurrenceRecovery(value: unknown): OccurrenceRecovery | null {
  if (value === null) {
    return null;
  }
  const body = record(value);
  const suspended = flag(body['suspended']);
  const suspensionReason = body['suspensionReason'] === null ? null : oneOf(body['suspensionReason'], SUSPENSION_REASONS);
  if (suspended !== (suspensionReason !== null)) {
    throw new TypeError('suspensão incoerente');
  }
  const series = integer(body['series']);
  const attempts = integer(body['attempts']);
  if (series < 1 || attempts < 0) {
    throw new TypeError('série inválida');
  }
  return {
    series,
    attempts,
    lastFailureClass: oneOf(body['lastFailureClass'], FAILURE_CLASSES),
    lastFailureAt: instant(body['lastFailureAt']),
    nextAttemptAt: nullableInstant(body['nextAttemptAt']),
    suspended,
    suspensionReason,
  };
}

function facilitatorOccurrence(value: unknown): FacilitatorOccurrence {
  const body = record(value);
  const parties = record(body['authorization']);
  return {
    ...pixAutomaticOccurrence(value),
    recovery: occurrenceRecovery(body['recovery']),
    description: text(parties['description']),
    payerEmail: text(parties['payerEmail']),
    receiverEmail: text(parties['receiverEmail']),
  };
}

function processingState(value: unknown): ProcessingState {
  const body = record(value);
  return {
    paused: flag(body['paused']),
    changedAt: nullableInstant(body['changedAt']),
    lastCycleAt: nullableInstant(body['lastCycleAt']),
    activeClaims: count(body, 'activeClaims'),
  };
}

function rescanCounts(value: unknown): RescanCounts {
  return { generated: count(value, 'generated'), due: count(value, 'due'), scheduled: count(value, 'scheduled') };
}

/** Tipo desconhecido não quebra a lista: vira `UNKNOWN`, só com as referências que sempre existem. */
function appNotification(value: unknown): AppNotification {
  const body = record(value);
  const known = NOTIFICATION_TYPES.find((type) => type === body['type']);
  const common = {
    notificationId: text(body['notificationId']),
    authorizationId: text(body['authorizationId']),
    createdAt: instant(body['createdAt']),
    readAt: nullableInstant(body['readAt']),
  };
  if (known === undefined) {
    text(body['type']);
    return { ...common, type: 'UNKNOWN', competence: null, dueDate: null, amount: null, rejectionReason: null };
  }
  const occurrence = known.startsWith('OCCURRENCE_');
  const amount = body['amount'] === null ? null : money(body['amount']);
  if (amount !== null) {
    oneOf(body['currency'], ['BRL']);
  }
  const rejectionReason = body['rejectionReason'] === null ? null : oneOf(body['rejectionReason'], EXECUTION_REJECTIONS);
  const result: AppNotification = {
    ...common,
    type: known,
    competence: body['competence'] === null ? null : competence(body['competence']),
    dueDate: body['dueDate'] === null ? null : businessDate(body['dueDate']),
    amount,
    rejectionReason,
  };
  if (occurrence !== (result.competence !== null && result.dueDate !== null && result.amount !== null) || (known === 'OCCURRENCE_REJECTED') !== (rejectionReason !== null)) {
    throw new TypeError('notificação incoerente com o tipo');
  }
  return result;
}

function count(value: unknown, field: string): number {
  const n = integer(record(value)[field]);
  if (n < 0) {
    throw new TypeError('contagem esperada');
  }
  return n;
}

/** Parâmetros de consulta só com o que foi preenchido. */
function query(params: Readonly<Record<string, string>>): string {
  const filled = Object.entries(params).filter(([, value]) => value !== '');
  return filled.length === 0 ? '' : `?${filled.map(([name, value]) => `${name}=${encodeURIComponent(value)}`).join('&')}`;
}

function statement(value: unknown): Page<StatementItem, string> {
  const { items, nextCursor } = record(value);
  if (!Array.isArray(items) || !(nextCursor === null || (typeof nextCursor === 'string' && nextCursor !== ''))) {
    throw new TypeError('extrato esperado');
  }
  return { items: items.map(statementItem), next: nextCursor };
}

const nothing = (): void => undefined;
const segment = encodeURIComponent;

/** Operações da API usadas pela interface. */
export class Api {
  constructor(private readonly http: Http) {}

  me(): Promise<SessionInfo> {
    return this.http.get('/auth/me', session);
  }

  loginCustomer(alias: string, email: string, password: string): Promise<SessionInfo> {
    return this.http.post('/auth/customer/login', { alias, email, password }, openedSession);
  }

  loginFacilitator(email: string, password: string): Promise<SessionInfo> {
    return this.http.post('/auth/facilitator/login', { email, password }, openedSession);
  }

  async logout(): Promise<void> {
    await this.http.post('/auth/logout', undefined, nothing);
    this.http.forgetToken();
  }

  async logoutAll(): Promise<void> {
    await this.http.post('/auth/logout-all', undefined, nothing);
    this.http.forgetToken();
  }

  changePassword(currentPassword: string, newPassword: string): Promise<SessionInfo> {
    return this.http.post('/auth/password/change', { currentPassword, newPassword }, openedSession);
  }

  completeRecovery(newPassword: string): Promise<SessionInfo> {
    return this.http.post('/auth/password/recovery', { newPassword }, openedSession);
  }

  workspaces(offset: number): Promise<Page<Workspace>> {
    return this.http.get(`/facilitator/workspaces?offset=${offset}`, page(workspace));
  }

  workspace(workspaceId: string): Promise<WorkspaceDetail> {
    return this.http.get(`/facilitator/workspaces/${segment(workspaceId)}`, workspaceDetail);
  }

  onboardingPolicy(workspaceId: string): Promise<OnboardingPolicy> {
    return this.http.get(`${workspacePath(workspaceId)}/onboarding-policy`, policy);
  }

  changeOnboardingPolicy(workspaceId: string, baseRevision: number, mode: ApprovalMode): Promise<OnboardingPolicy> {
    return this.http.patch(`${workspacePath(workspaceId)}/onboarding-policy`, { baseRevision, mode }, policy);
  }

  issueEnrollmentCode(workspaceId: string): Promise<IssuedEnrollmentCode> {
    return this.http.post(`${workspacePath(workspaceId)}/enrollment-code`, undefined, issuedCode);
  }

  revokeEnrollmentCode(workspaceId: string): Promise<EnrollmentState> {
    return this.http.delete(`${workspacePath(workspaceId)}/enrollment-code`, enrollmentState);
  }

  clock(workspaceId: string): Promise<SimulationClock> {
    return this.http.get(`${workspacePath(workspaceId)}/clock`, clock);
  }

  changeClock(workspaceId: string, baseRevision: number, date: string): Promise<SimulationClock> {
    return this.http.patch(`${workspacePath(workspaceId)}/clock`, { baseRevision, date }, clock);
  }

  educationalConfig(workspaceId: string): Promise<EducationalConfig> {
    return this.http.get(`${workspacePath(workspaceId)}/flags`, educationalConfig);
  }

  changeEducationalConfig(workspaceId: string, baseRevision: number, configuration: EducationalChoice): Promise<EducationalConfig> {
    return this.http.patch(`${workspacePath(workspaceId)}/flags`, { baseRevision, configuration }, educationalConfig);
  }

  /** `status` null lista todas. */
  onboardingRequests(workspaceId: string, status: OnboardingStatus | null, offset: number): Promise<Page<OnboardingRequestSummary>> {
    const filter = status === null ? '' : `status=${status}&`;
    return this.http.get(`${workspacePath(workspaceId)}/onboarding-requests?${filter}offset=${offset}`, page(onboardingRequest));
  }

  decideOnboarding(workspaceId: string, requestId: string, decision: 'approve' | 'reject'): Promise<OnboardingStatus> {
    return this.http.post(`${workspacePath(workspaceId)}/onboarding-requests/${segment(requestId)}/${decision}`, undefined, (value) =>
      oneOf(record(value)['status'], decision === 'approve' ? ['APPROVED'] : ['REJECTED']),
    );
  }

  customers(workspaceId: string, offset: number): Promise<Page<Customer>> {
    return this.http.get(`/facilitator/workspaces/${segment(workspaceId)}/customers?offset=${offset}`, page(customer));
  }

  setCustomerStatus(workspaceId: string, customerId: string, status: CustomerStatus): Promise<CustomerStatus> {
    const action = status === 'ACTIVE' ? 'enable' : 'disable';
    return this.http.post(`${customerPath(workspaceId, customerId)}/${action}`, undefined, (value) => oneOf(record(value)['status'], STATUS));
  }

  resetCustomerPassword(workspaceId: string, customerId: string): Promise<IssuedCredential> {
    return this.http.post(`${customerPath(workspaceId, customerId)}/password-reset`, undefined, (value) => {
      const body = record(value);
      const expiresAt = text(body['expiresAt']);
      if (Number.isNaN(Date.parse(expiresAt))) {
        throw new TypeError('data esperada');
      }
      return { temporaryCredential: text(body['temporaryCredential']), expiresAt };
    });
  }

  customerAccount(workspaceId: string, customerId: string): Promise<CustomerAccount> {
    return this.http.get(`${customerPath(workspaceId, customerId)}/account`, customerAccount);
  }

  /** O cursor é opaco: só repassado como a API o devolveu. */
  customerStatement(workspaceId: string, customerId: string, cursor: string, period: Period = NO_PERIOD): Promise<Page<StatementItem, string>> {
    const path = `${customerPath(workspaceId, customerId)}/account/statement`;
    return this.http.get(`${path}${query({ cursor, from: period.from, to: period.to })}`, statement);
  }

  setAccountStatus(workspaceId: string, customerId: string, status: AccountStatus, justification: string): Promise<AccountStatus> {
    const action = status === 'BLOCKED' ? 'block' : 'unblock';
    return this.http.post(`${customerPath(workspaceId, customerId)}/account/${action}`, { justification }, (value) => oneOf(record(value)['status'], ['ACTIVE', 'BLOCKED']));
  }

  /** `amount` já normalizado (`150.07`); a chave identifica a intenção e se repete nas novas tentativas dela. */
  creditCustomer(workspaceId: string, customerId: string, amount: string, justification: string, idempotencyKey: string): Promise<EducationalCredit> {
    return this.http.post(`${customerPath(workspaceId, customerId)}/account/educational-credits`, { amount, justification }, educationalCredit, idempotencyKey);
  }

  seedCatalog(): Promise<readonly SeedSummary[]> {
    return this.http.get('/facilitator/seed-catalog', (value) => {
      const items = record(value)['items'];
      if (!Array.isArray(items)) {
        throw new TypeError('catálogo esperado');
      }
      return items.map(seedSummary);
    });
  }

  prepareWorkspace(form: PreparationForm): Promise<PreparationReport> {
    return this.http.post('/facilitator/workspace-preparations', { ...form }, preparation(true));
  }

  /** Reinicia a turma; a chave identifica a intenção e vale para a repetição depois de uma resposta perdida. */
  resetWorkspace(workspaceId: string, form: ResetForm, idempotencyKey: string): Promise<WorkspaceReset> {
    return this.http.post(`${workspacePath(workspaceId)}/reset`, { ...form }, workspaceReset, idempotencyKey);
  }

  /** Relatório consultado depois: sem credenciais. */
  workspacePreparation(preparationId: string): Promise<PreparationReport> {
    return this.http.get(`/facilitator/workspace-preparations/${segment(preparationId)}`, preparation(false));
  }

  /** O código de inscrição só vai quando preenchido; a API decide se é exigido. */
  submitOnboarding(form: OnboardingForm): Promise<OnboardingResult> {
    const { enrollmentCode, ...rest } = form;
    const body = enrollmentCode.trim() === '' ? rest : { ...rest, enrollmentCode };
    return this.http.post('/onboarding/requests', body, onboardingResult);
  }

  onboardingStatus(requestId: string, credential: string): Promise<OnboardingStatus> {
    return this.http.post('/onboarding/requests/status', { requestId, credential }, (value) => {
      const body = record(value);
      text(body['requestId']);
      return oneOf(body['status'], ONBOARDING_STATUS);
    });
  }

  /** Chaves ativas do próprio cliente, em ordem de criação. */
  pixKeys(): Promise<readonly PixKey[]> {
    return this.http.get('/pix/keys', (value) => activePixKeys(record(value)['items']));
  }

  /** Só o tipo vai no corpo: o valor vem do cadastro. A chave identifica a intenção e se repete nas novas tentativas dela. */
  createPixKey(type: PixKeyType, idempotencyKey: string): Promise<CreatedPixKey> {
    return this.http.post('/pix/keys', { type }, (value, status) => {
      if (status !== 200 && status !== 201) {
        throw new TypeError('status de cadastro inesperado');
      }
      const key = pixKey(value);
      if (key.type !== type || (status === 201 && key.status !== 'ACTIVE')) {
        throw new TypeError('chave diferente da pedida');
      }
      return { key, replayed: status === 200 };
    }, idempotencyKey);
  }

  /** Exclusão lógica; repetir devolve a chave já excluída. */
  deletePixKey(keyId: string): Promise<PixKey> {
    return this.http.delete(`/pix/keys/${segment(keyId)}`, (value) => {
      const key = pixKey(value);
      if (key.id !== keyId || key.status !== 'DELETED') {
        throw new TypeError('chave excluída esperada');
      }
      return key;
    });
  }

  /** Chaves ativas de um cliente da turma, somente leitura. */
  customerPixKeys(workspaceId: string, customerId: string): Promise<readonly PixKey[]> {
    return this.http.get(`${customerPath(workspaceId, customerId)}/pix-keys`, (value) => {
      const body = record(value);
      if (text(body['customerId']) !== customerId) {
        throw new TypeError('cliente diferente do pedido');
      }
      return activePixKeys(body['items']);
    });
  }

  ownAccount(): Promise<OwnAccount> {
    return this.http.get('/accounts/me', ownAccount);
  }

  /** O cursor é opaco: só repassado como a API o devolveu. */
  ownStatement(cursor: string, period: Period = NO_PERIOD): Promise<Page<StatementItem, string>> {
    return this.http.get(`/accounts/me/statement${query({ cursor, from: period.from, to: period.to })}`, statement);
  }

  /** Prévia: resolve o destinatário; nada é movimentado nem gravado. */
  previewPixPayment(keyType: PixKeyType, key: string, amount: string): Promise<PixPreview> {
    return this.http.post('/pix/payments/preview', { keyType, key, amount }, (value) => {
      const body = record(value);
      oneOf(body['currency'], ['BRL']);
      return { keyType: oneOf(body['keyType'], PIX_KEY_TYPES), keyRef: text(body['keyRef']), amount: money(body['amount']), recipient: recipient(body['recipient']) };
    });
  }

  /** Confirmação da intenção revisada; a chave de idempotência se repete nas novas tentativas da mesma intenção. */
  confirmPixPayment(keyType: PixKeyType, key: string, amount: string, keyRef: string, idempotencyKey: string): Promise<ConfirmedPixPayment> {
    return this.http.post('/pix/payments', { keyType, key, amount, keyRef }, (value, status) => {
      if (status !== 200 && status !== 201) {
        throw new TypeError('status de confirmação inesperado');
      }
      return { payment: pixPayment(value), replayed: status === 200 };
    }, idempotencyKey);
  }

  /** Sem valor, a chave fica fora do corpo (o pagador informa na hora de pagar). */
  generateBrCode(keyId: string, amount: string | null): Promise<GeneratedBrCode> {
    return this.http.post('/pix/br-codes/generate', amount === null ? { keyId } : { keyId, amount }, (value) => {
      const body = record(value);
      return {
        payload: text(body['payload']),
        keyType: oneOf(body['keyType'], PIX_KEY_TYPES),
        key: text(body['key']),
        amount: body['amount'] === null ? null : money(body['amount']),
        merchantName: text(body['merchantName']),
        merchantCity: text(body['merchantCity']),
      };
    });
  }

  interpretBrCode(payload: string): Promise<InterpretedBrCode> {
    return this.http.post('/pix/br-codes/interpret', { payload }, (value) => {
      const body = record(value);
      oneOf(body['modality'], ['STATIC']);
      oneOf(body['currency'], ['BRL']);
      return {
        keyType: oneOf(body['keyType'], PIX_KEY_TYPES),
        keyRef: text(body['keyRef']),
        amount: body['amount'] === null ? null : money(body['amount']),
        recipient: recipient(body['recipient']),
      };
    });
  }

  /** Confirmação de um código revisado: o payload volta como foi lido e a API o interpreta de novo. */
  confirmCodePayment(modality: CodeModality, payload: string, amount: string, keyRef: string, idempotencyKey: string): Promise<ConfirmedPixPayment> {
    return this.http.post('/pix/payments', { modality, payload, amount, keyRef }, (value, status) => {
      if (status !== 200 && status !== 201) {
        throw new TypeError('status de confirmação inesperado');
      }
      return { payment: pixPayment(value), replayed: status === 200 };
    }, idempotencyKey);
  }

  /** Histórico do próprio pagador; o cursor é opaco e só repassado. */
  pixPayments(cursor: string, filter: PixHistoryFilter): Promise<Page<PixPayment, string>> {
    return this.http.get(`/pix/payments${query({ cursor, status: filter.status, from: filter.from, to: filter.to })}`, (value) => {
      const { items, nextCursor } = record(value);
      if (!Array.isArray(items) || !(nextCursor === null || (typeof nextCursor === 'string' && nextCursor !== ''))) {
        throw new TypeError('histórico esperado');
      }
      return { items: items.map(pixPayment), next: nextCursor };
    });
  }

  pixPayment(paymentId: string): Promise<PixPayment> {
    return this.http.get(`/pix/payments/${segment(paymentId)}`, pixPayment);
  }

  /** Reconcilia a turma; repetir é seguro (não duplica bloqueio). Não há operação de liberação: é do operador. */
  reconcile(workspaceId: string): Promise<ReconciliationOutcome> {
    return this.http.post(`${workspacePath(workspaceId)}/reconciliations`, undefined, (value) => {
      const body = record(value);
      const holds = body['createdHolds'];
      if (!Array.isArray(holds)) {
        throw new TypeError('bloqueios esperados');
      }
      return { run: reconciliationRun(body['run']), createdHolds: holds.map(integrityHold) };
    });
  }

  /** Execuções da turma, da mais recente para a mais antiga. */
  reconciliations(workspaceId: string, cursor: string): Promise<Page<ReconciliationRun, string>> {
    return this.http.get(`${workspacePath(workspaceId)}/reconciliations${query({ cursor })}`, cursorPage(reconciliationRun));
  }

  /** Bloqueios de integridade da turma, somente leitura. */
  integrityHolds(workspaceId: string, status: HoldStatusFilter, cursor: string): Promise<Page<IntegrityHold, string>> {
    return this.http.get(`${workspacePath(workspaceId)}/integrity-holds${query({ status, cursor })}`, cursorPage(integrityHold));
  }
  /** Autorizações em que o cliente é recebedor ou pagador, da mais recente para a mais antiga. */
  pixAutomaticAuthorizations(cursor: string, filter: AuthorizationFilter): Promise<Page<PixAutomaticAuthorization, string>> {
    return this.http.get(`/pix/automatic/authorizations${query({ role: filter.role, status: filter.status, cursor })}`, cursorPage(pixAutomaticAuthorization));
  }

  /** Solicitação pelo recebedor; a chave identifica a intenção e se repete nas novas tentativas dela. */
  requestPixAutomaticAuthorization(form: AuthorizationRequestForm, idempotencyKey: string): Promise<RequestedAuthorization> {
    const { endDate, ...rest } = form;
    const body = endDate === null ? rest : { ...rest, endDate };
    return this.http.post('/pix/automatic/authorizations', body, (value, status) => {
      if (status !== 200 && status !== 201) {
        throw new TypeError('status de solicitação inesperado');
      }
      const authorization = pixAutomaticAuthorization(value);
      if (authorization.role !== 'RECEIVER') {
        throw new TypeError('solicitação sem o papel de recebedor');
      }
      return { authorization, replayed: status === 200 };
    }, idempotencyKey);
  }

  pixAutomaticAuthorization(authorizationId: string): Promise<PixAutomaticAuthorization> {
    return this.http.get(`/pix/automatic/authorizations/${segment(authorizationId)}`, pixAutomaticAuthorization);
  }

  /** Aprovação pelo pagador com o limite escolhido; repetir a mesma decisão devolve o estado atual. */
  approvePixAutomaticAuthorization(authorizationId: string, approvedLimit: string): Promise<PixAutomaticAuthorization> {
    return this.http.post(`/pix/automatic/authorizations/${segment(authorizationId)}/approve`, { approvedLimit }, pixAutomaticAuthorization);
  }

  rejectPixAutomaticAuthorization(authorizationId: string): Promise<PixAutomaticAuthorization> {
    return this.http.post(`/pix/automatic/authorizations/${segment(authorizationId)}/reject`, undefined, pixAutomaticAuthorization);
  }

  cancelPixAutomaticAuthorization(authorizationId: string): Promise<PixAutomaticAuthorization> {
    return this.http.post(`/pix/automatic/authorizations/${segment(authorizationId)}/cancel`, undefined, pixAutomaticAuthorization);
  }

  /** Ocorrências da autorização, do vencimento mais recente para o mais antigo. */
  pixAutomaticOccurrences(authorizationId: string, cursor: string): Promise<Page<PixAutomaticOccurrence, string>> {
    return this.http.get(`/pix/automatic/authorizations/${segment(authorizationId)}/occurrences${query({ cursor })}`, cursorPage(pixAutomaticOccurrence));
  }

  /** Ajuste do valor de uma competência pelo recebedor; o mesmo valor devolve o estado atual. */
  adjustPixAutomaticOccurrence(occurrenceId: string, amount: string): Promise<PixAutomaticOccurrence> {
    return this.http.patch(`/pix/automatic/occurrences/${segment(occurrenceId)}/amount`, { amount }, pixAutomaticOccurrence);
  }

  /** Notificações do próprio cliente, da mais recente para a mais antiga. */
  notifications(cursor: string, unreadOnly: boolean): Promise<Page<AppNotification, string>> {
    return this.http.get(`/notifications${query({ unread: unreadOnly ? 'true' : '', cursor })}`, cursorPage(appNotification));
  }

  unreadNotifications(): Promise<number> {
    return this.http.get('/notifications/unread-count', (value) => count(value, 'unread'));
  }

  /** Já lida: devolve como está, com a primeira leitura. */
  readNotification(notificationId: string): Promise<AppNotification> {
    return this.http.post(`/notifications/${segment(notificationId)}/read`, undefined, appNotification);
  }

  /** Quantas foram marcadas agora; repetir devolve zero. */
  readAllNotifications(): Promise<number> {
    return this.http.post('/notifications/read-all', undefined, (value) => count(value, 'updated'));
  }

  /** Estado do processamento automático da turma (facilitador vinculado). */
  processingState(workspaceId: string): Promise<ProcessingState> {
    return this.http.get(`${workspacePath(workspaceId)}/scheduler`, processingState);
  }

  /** Pausa novas execuções; as já iniciadas terminam. Repetir não muda nada. */
  pauseProcessing(workspaceId: string): Promise<ProcessingState> {
    return this.http.post(`${workspacePath(workspaceId)}/scheduler/pause`, undefined, processingState);
  }

  resumeProcessing(workspaceId: string): Promise<ProcessingState> {
    return this.http.post(`${workspacePath(workspaceId)}/scheduler/resume`, undefined, processingState);
  }

  /** Pede um ciclo que respeita todas as regras; devolve o que a sincronização gerou e promoveu. */
  rescan(workspaceId: string): Promise<RescanCounts> {
    return this.http.post(`${workspacePath(workspaceId)}/scheduler/rescan`, undefined, rescanCounts);
  }

  /** Ocorrências da turma, do vencimento mais recente para o mais antigo. */
  workspaceOccurrences(workspaceId: string, status: OccurrenceStatus | '', cursor: string): Promise<Page<FacilitatorOccurrence, string>> {
    return this.http.get(`${workspacePath(workspaceId)}/pix/automatic/occurrences${query({ status, cursor })}`, cursorPage(facilitatorOccurrence));
  }

  /** Nova série de tentativas para uma ocorrência suspensa; não força pagamento. */
  retryOccurrence(workspaceId: string, occurrenceId: string): Promise<FacilitatorOccurrence> {
    return this.http.post(`${workspacePath(workspaceId)}/pix/automatic/occurrences/${segment(occurrenceId)}/retry`, undefined, facilitatorOccurrence);
  }
}

/** Primeira página do extrato: sem cursor. */
export const FIRST_PAGE = '';

function workspacePath(workspaceId: string): string {
  return `/facilitator/workspaces/${segment(workspaceId)}`;
}

function customerPath(workspaceId: string, customerId: string): string {
  return `${workspacePath(workspaceId)}/customers/${segment(customerId)}`;
}
