import { onMounted, onUnmounted, type Ref, ref, shallowRef } from 'vue';
import type { Page } from '../api/api';
import { type Problem, useProblemHandler } from './problems';

export interface PagedList<T> {
  readonly items: Ref<readonly T[]>;
  readonly more: Ref<boolean>;
  readonly loaded: Ref<boolean>;
  readonly problem: Ref<Problem | null>;
  readonly busy: Ref<boolean>;
  loadMore(): Promise<void>;
}

/**
 * Lista paginada da API; respostas que chegam depois de a tela sair são descartadas. A continuação
 * (deslocamento ou cursor opaco) vem sempre da página anterior; a primeira página é pedida com `first`,
 * ao montar a tela ou, com `immediate` falso, na primeira chamada de `loadMore`.
 */
export function usePages<T, C = number>(fetchPage: (next: C) => Promise<Page<T, C>>, first: C = 0 as C, immediate = true): PagedList<T> {
  const items = shallowRef<readonly T[]>([]);
  let next: C | null = first;
  const more = ref(false);
  const loaded = ref(false);
  const busy = ref(false);
  const problem = ref<Problem | null>(null);
  const handle = useProblemHandler();
  let alive = true;

  async function loadMore(): Promise<void> {
    if (busy.value || next === null) {
      return;
    }
    busy.value = true;
    problem.value = null;
    try {
      const page = await fetchPage(next);
      if (alive) {
        items.value = [...items.value, ...page.items];
        next = page.next;
        more.value = page.next !== null;
        loaded.value = true;
      }
    } catch (error) {
      if (alive) {
        const shown = await handle(error);
        problem.value = shown;
        more.value = shown !== null;
      }
    } finally {
      busy.value = false;
    }
  }

  if (immediate) {
    onMounted(loadMore);
  }
  onUnmounted(() => {
    alive = false;
  });
  return { items, more, loaded, problem, busy, loadMore };
}
