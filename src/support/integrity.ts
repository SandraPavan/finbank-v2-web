import type { DivergenceType, HoldStatusFilter, IntegrityHold, ReconciliationRun } from '../api/api';

/** Rótulos da reconciliação e do bloqueio de integridade (DEV-045). Só texto: nunca HTML. */
export const DIVERGENCE_LABELS: Readonly<Record<DivergenceType, string>> = {
  BALANCE_MISMATCH: 'Saldo diferente dos lançamentos',
  UNBALANCED_OPERATION: 'Operação desequilibrada',
  WORKSPACE_TOTAL_NONZERO: 'Total da turma diferente de zero: a turma está congelada',
};

export const PURPOSE_LABELS: Readonly<Record<ReconciliationRun['purpose'], string>> = { CHECK: 'Verificação', RELEASE: 'Liberação' };

export const TRIGGER_LABELS: Readonly<Record<ReconciliationRun['triggeredBy'], string>> = {
  FACILITATOR: 'Disparada pelo facilitador',
  OPERATOR: 'Disparada pelo operador',
};

export const HOLD_FILTERS: readonly { readonly value: HoldStatusFilter; readonly label: string }[] = [
  { value: 'ACTIVE', label: 'Ativos' },
  { value: 'RELEASED', label: 'Encerrados' },
  { value: '', label: 'Todos' },
];

/** Escopo do bloqueio: a turma inteira, a conta de um cliente ou uma conta técnica (sem cliente). */
export function scopeLabel(hold: Pick<IntegrityHold, 'scope' | 'customerId'>): string {
  if (hold.scope === 'WORKSPACE') {
    return 'Turma inteira';
  }
  return hold.customerId === null ? 'Conta técnica' : 'Conta do cliente';
}
