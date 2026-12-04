<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, shallowRef } from 'vue';
import { type FacilitatorOccurrence, OCCURRENCE_STATUSES, type OccurrenceStatus, type ProcessingState } from '../api/api';
import { ApiError } from '../api/http';
import FacilitatorOccurrenceList from '../components/FacilitatorOccurrenceList.vue';
import ModalDialog from '../components/ModalDialog.vue';
import ProblemMessage from '../components/ProblemMessage.vue';
import { useSession } from '../session/session';
import { when } from '../support/dates';
import { formatCompetence, OCCURRENCE_STATUS_LABELS } from '../support/pix-automatic';
import { type Problem, useProblemHandler } from '../support/problems';
import { TEXTS } from '../texts';

/**
 * PIX Automático da turma (DEV-061, P1 a P4, P7): estado do processamento, pausa e retomada confirmadas, varredura e
 * competências com a série técnica. Sem polling: relê ao abrir, depois de cada ação e por "Atualizar". O facilitador não
 * age pelo cliente nem força pagamento; a API decide e a recusa dela é sempre mostrada.
 */
type Action = { readonly kind: 'pause' } | { readonly kind: 'resume' } | { readonly kind: 'retry'; readonly occurrence: FacilitatorOccurrence };

const props = defineProps<{ workspaceId: string }>();
const session = useSession();
const handle = useProblemHandler();
const state = shallowRef<ProcessingState | null>(null);
const loadProblem = ref<Problem | null>(null);
const problem = ref<Problem | null>(null);
const done = ref<string | null>(null);
const note = ref<string | null>(null);
const pending = shallowRef<Action | null>(null);
const working = ref(false);
const status = ref<HTMLElement | null>(null);
const statusFilter = ref<OccurrenceStatus | ''>('');
const applied = ref<OccurrenceStatus | ''>('');
const round = ref(0);
let alive = true;
onUnmounted(() => {
  alive = false;
});

const occurrencesPage = (cursor: string) => session.api.workspaceOccurrences(props.workspaceId, applied.value, cursor);

async function loadState(): Promise<void> {
  try {
    const found = await session.api.processingState(props.workspaceId);
    if (alive) {
      state.value = found;
      loadProblem.value = null;
    }
  } catch (error) {
    if (alive) {
      loadProblem.value = await handle(error);
    }
  }
}
onMounted(loadState);

async function refresh(): Promise<void> {
  round.value += 1;
  await loadState();
}

function applyFilter(): void {
  applied.value = statusFilter.value;
  round.value += 1;
}

async function announce(message: string, extra: string | null = null): Promise<void> {
  done.value = message;
  note.value = extra;
  await nextTick();
  status.value?.focus();
}

function ask(action: Action): void {
  problem.value = null;
  done.value = null;
  note.value = null;
  pending.value = action;
}

function close(): void {
  if (!working.value) {
    pending.value = null;
  }
}

async function rescan(): Promise<void> {
  if (working.value) {
    return;
  }
  working.value = true;
  problem.value = null;
  done.value = null;
  try {
    const counts = await session.api.rescan(props.workspaceId);
    if (!alive) {
      return;
    }
    working.value = false;
    await refresh();
    await announce(TEXTS.autoRescanDone(counts.generated, counts.due, counts.scheduled), state.value?.paused === true ? TEXTS.autoRescanPausedNote : null);
  } catch (error) {
    if (alive) {
      problem.value = await handle(error, { WORKSPACE_ARCHIVED: TEXTS.workspaceArchived });
    }
  } finally {
    working.value = false;
  }
}

async function run(): Promise<void> {
  const action = pending.value;
  if (working.value || action === null) {
    return;
  }
  working.value = true;
  try {
    if (action.kind === 'retry') {
      await session.api.retryOccurrence(props.workspaceId, action.occurrence.occurrenceId);
    } else {
      state.value = action.kind === 'pause' ? await session.api.pauseProcessing(props.workspaceId) : await session.api.resumeProcessing(props.workspaceId);
    }
    if (!alive) {
      return;
    }
    working.value = false;
    pending.value = null;
    await refresh();
    await announce(action.kind === 'pause' ? TEXTS.autoFacPausedDone : action.kind === 'resume' ? TEXTS.autoFacResumedDone : TEXTS.autoRetried);
  } catch (error) {
    if (!alive) {
      return;
    }
    working.value = false;
    pending.value = null;
    if (action.kind === 'retry' && error instanceof ApiError && error.code === 'INVALID_STATE_TRANSITION') {
      await refresh();
      await announce(TEXTS.autoRetryStale);
      return;
    }
    problem.value = await handle(error, { WORKSPACE_ARCHIVED: TEXTS.workspaceArchived, RESOURCE_NOT_FOUND: TEXTS.notFound });
  } finally {
    working.value = false;
  }
}

const dialogTitle = computed(() => {
  const action = pending.value;
  return action === null ? '' : action.kind === 'pause' ? TEXTS.autoPauseTitle : action.kind === 'resume' ? TEXTS.autoResumeTitle : TEXTS.autoRetryTitle(formatCompetence(action.occurrence.competence));
});
const dialogQuestion = computed(() => {
  const action = pending.value;
  return action === null ? '' : action.kind === 'pause' ? TEXTS.autoPauseQuestion(state.value?.activeClaims ?? 0) : action.kind === 'resume' ? TEXTS.autoResumeQuestion : TEXTS.autoRetryQuestion;
});
</script>

<template>
  <h1 tabindex="-1">PIX Automático da turma</h1>
  <p>{{ TEXTS.autoFacIntro }}</p>
  <ProblemMessage :problem="loadProblem" />
  <p v-if="done !== null" ref="status" class="notice" role="status" tabindex="-1" data-testid="fac-action-result">
    {{ done }}<template v-if="note !== null"> <span data-testid="fac-action-note">{{ note }}</span></template>
  </p>
  <ProblemMessage :problem="problem" />

  <section aria-labelledby="processing-heading">
    <h2 id="processing-heading">Processamento</h2>
    <dl v-if="state !== null" class="credential-data" data-testid="processing-state">
      <dt>Situação</dt>
      <dd data-testid="processing-status">{{ state.paused ? TEXTS.autoFacPaused : TEXTS.autoFacActive }}</dd>
      <dt>Última mudança</dt>
      <dd>{{ state.changedAt === null ? 'Nunca pausado' : when(state.changedAt) }}</dd>
      <dt>Último ciclo</dt>
      <dd data-testid="processing-last-cycle">{{ state.lastCycleAt === null ? TEXTS.autoFacNoCycle : when(state.lastCycleAt) }}</dd>
      <dt>Execuções em curso</dt>
      <dd data-testid="processing-claims">{{ state.activeClaims }}</dd>
    </dl>
    <div class="actions">
      <button v-if="state !== null && !state.paused" type="button" class="secondary" data-testid="processing-pause" @click="ask({ kind: 'pause' })">Pausar</button>
      <button v-if="state !== null && state.paused" type="button" data-testid="processing-resume" @click="ask({ kind: 'resume' })">Retomar</button>
      <button type="button" data-testid="processing-rescan" :aria-disabled="working" @click="rescan">Pedir varredura</button>
      <button type="button" class="secondary" data-testid="processing-refresh" @click="refresh">Atualizar</button>
    </div>
  </section>

  <section aria-labelledby="fac-occurrences-heading">
    <h2 id="fac-occurrences-heading">Competências</h2>
    <form class="filters" data-testid="fac-occurrence-filter" @submit.prevent="applyFilter">
      <label for="fac-occurrence-status">Situação</label>
      <select id="fac-occurrence-status" v-model="statusFilter" data-testid="field-fac-occurrence-status">
        <option value="">Todas</option>
        <option v-for="option in OCCURRENCE_STATUSES" :key="option" :value="option">{{ OCCURRENCE_STATUS_LABELS[option] }}</option>
      </select>
      <button type="submit" class="secondary" data-testid="fac-occurrence-filter-apply">Filtrar</button>
    </form>
    <FacilitatorOccurrenceList :key="round" :fetch-page="occurrencesPage" :filtered="applied !== ''" @retry="(occurrence) => ask({ kind: 'retry', occurrence })" />
  </section>

  <ModalDialog v-if="pending !== null" :title="dialogTitle" :busy="working" @close="close">
    <p data-testid="dialog-question">{{ dialogQuestion }}</p>
    <div class="actions">
      <button type="button" data-testid="dialog-confirm" :aria-disabled="working" @click="run">Confirmar</button>
      <button type="button" class="secondary" data-testid="dialog-cancel" :aria-disabled="working" @click="close">Voltar</button>
    </div>
  </ModalDialog>
</template>
