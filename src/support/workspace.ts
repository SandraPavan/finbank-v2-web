import { type InjectionKey, inject, type Ref } from 'vue';
import type { EnrollmentState, WorkspaceDetail } from '../api/api';

/** Turma carregada pelo layout e compartilhada com as páginas filhas. */
export interface WorkspaceContext {
  readonly workspace: Readonly<Ref<WorkspaceDetail | null>>;
  /** Atualiza a situação da inscrição com a resposta de uma escrita. */
  setEnrollment(enrollment: EnrollmentState): void;
  /** A turma acabou de ser reiniciada: fica arquivada, com o código guardado, e só para consulta. */
  archive(archivedAlias: string | null): void;
}

export const WORKSPACE: InjectionKey<WorkspaceContext> = Symbol('workspace');

export function useWorkspace(): WorkspaceContext {
  const context = inject(WORKSPACE);
  if (context === undefined) {
    throw new Error('turma não fornecida');
  }
  return context;
}
