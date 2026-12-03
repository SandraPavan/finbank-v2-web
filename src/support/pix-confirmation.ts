import { ref, shallowRef } from 'vue';
import type { ConfirmedPixPayment } from '../api/api';
import { ApiError } from '../api/http';
import { TEXTS } from '../texts';
import { newIdempotencyKey } from './idempotency';
import { type Problem, useProblemHandler } from './problems';

/**
 * Confirmação de uma intenção revisada (PIX por chave ou por código). A chave de idempotência se repete quando a
 * resposta não chegou (resultado desconhecido) e é trocada depois de qualquer resultado gravado, de conflito ou de
 * nova revisão (`reset`).
 */
export function usePixConfirmation(isAlive: () => boolean) {
  const problemHandler = useProblemHandler();
  const result = shallowRef<ConfirmedPixPayment | null>(null);
  const problem = ref<Problem | null>(null);
  const unknown = ref(false);
  const working = ref(false);
  let intentionKey: string | null = null;

  function reset(): void {
    intentionKey = null;
    unknown.value = false;
  }

  /** true quando há resultado gravado (concluído ou recusado). */
  async function confirm(send: (idempotencyKey: string) => Promise<ConfirmedPixPayment>, overrides: Readonly<Record<string, string>> = {}): Promise<boolean> {
    if (working.value) {
      return false;
    }
    working.value = true;
    problem.value = null;
    intentionKey ??= newIdempotencyKey();
    try {
      const confirmed = await send(intentionKey);
      if (!isAlive()) {
        return false;
      }
      // Resultado gravado: a próxima tentativa é outra intenção.
      reset();
      result.value = confirmed;
      return true;
    } catch (error) {
      if (!isAlive()) {
        return false;
      }
      if (error instanceof ApiError && error.code === 'TEMPORARY_UNAVAILABLE') {
        // Sem resposta: o PIX pode ter sido feito. A mesma chave busca o resultado gravado.
        unknown.value = true;
        return false;
      }
      intentionKey = null;
      problem.value = await problemHandler(error, { IDEMPOTENCY_CONFLICT: TEXTS.creditConflict, WORKSPACE_ARCHIVED: TEXTS.workspaceArchived, ...overrides });
      return false;
    } finally {
      working.value = false;
    }
  }

  return { result, problem, unknown, working, reset, confirm, problemHandler };
}
