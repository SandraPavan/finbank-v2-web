<script setup lang="ts">
import { computed, nextTick, onUnmounted, ref, shallowRef } from 'vue';
import type { HoldStatusFilter, ReconciliationOutcome } from '../api/api';
import { ApiError, UNAVAILABLE } from '../api/http';
import DivergenceList from '../components/DivergenceList.vue';
import IntegrityHoldList from '../components/IntegrityHoldList.vue';
import ModalDialog from '../components/ModalDialog.vue';
import ProblemMessage from '../components/ProblemMessage.vue';
import ReconciliationRunList from '../components/ReconciliationRunList.vue';
import { useSession } from '../session/session';
import { HOLD_FILTERS } from '../support/integrity';
import { type Problem, useProblemHandler } from '../support/problems';
import { useWorkspace } from '../support/workspace';
import { TEXTS } from '../texts';

/**
 * Integridade da turma (DEV-045): reconciliar e investigar, somente leitura. Nenhuma ação de liberação existe aqui:
 * liberar é do operador, pela linha de comando. A API é quem autoriza e decide os bloqueios.
 */
const props = defineProps<{ workspaceId: string }>();
const session = useSession();
const problemHandler = useProblemHandler();
/** Turma arquivada: só investigação, sem reconciliar. */
const { workspace } = useWorkspace();
const writable = computed(() => workspace.value?.status === 'ACTIVE');
let alive = true;

const asking = ref(false);
const working = ref(false);
const outcome = shallowRef<ReconciliationOutcome | null>(null);
const unknown = ref(false);
const problem = ref<Problem | null>(null);
const resultBox = ref<HTMLElement | null>(null);

const holdStatus = ref<HoldStatusFilter>('ACTIVE');
/** Mudam depois de cada reconciliação ou filtro, para as listas recomeçarem pela API. */
const holdsRound = ref(0);
const runsRound = ref(0);
const holdsPage = (cursor: string) => session.api.integrityHolds(props.workspaceId, holdStatus.value, cursor);
const runsPage = (cursor: string) => session.api.reconciliations(props.workspaceId, cursor);

function filterHolds(value: HoldStatusFilter): void {
  holdStatus.value = value;
  holdsRound.value += 1;
}

function close(): void {
  if (!working.value) {
    asking.value = false;
  }
}

async function reconcile(): Promise<void> {
  if (working.value) {
    return;
  }
  working.value = true;
  problem.value = null;
  try {
    const result = await session.api.reconcile(props.workspaceId);
    if (!alive) {
      return;
    }
    outcome.value = result;
    unknown.value = false;
  } catch (error) {
    if (!alive) {
      return;
    }
    outcome.value = null;
    // Sem resposta: a reconciliação pode ter rodado; repetir é seguro.
    unknown.value = error instanceof ApiError && error.code === UNAVAILABLE;
    problem.value = unknown.value ? null : await problemHandler(error, { WORKSPACE_ARCHIVED: TEXTS.workspaceArchived });
  } finally {
    working.value = false;
    asking.value = false;
  }
  holdsRound.value += 1;
  runsRound.value += 1;
  await nextTick();
  resultBox.value?.focus();
}

onUnmounted(() => {
  alive = false;
});
</script>

<template>
  <h1 tabindex="-1">Integridade da turma</h1>
  <p data-testid="integrity-intro">{{ TEXTS.integrityIntro }}</p>

  <section aria-labelledby="reconcile-heading">
    <h2 id="reconcile-heading">Reconciliar</h2>
    <button v-if="writable" type="button" data-testid="reconcile" :aria-disabled="working" @click="asking = true">Reconciliar a turma</button>
    <div ref="resultBox" tabindex="-1" role="status" data-testid="reconcile-result">
      <ProblemMessage :problem="problem" />
      <p v-if="unknown" class="problem" data-testid="reconcile-unknown">{{ TEXTS.integrityUnknown }}</p>
      <template v-if="outcome !== null">
        <p v-if="outcome.run.consistent" class="notice" data-testid="reconcile-consistent">{{ TEXTS.integrityConsistent }}</p>
        <template v-else>
          <p class="problem" data-testid="reconcile-divergent">{{ TEXTS.integrityDivergent(outcome.run.divergences.length, outcome.createdHolds.length) }}</p>
          <p v-if="outcome.createdHolds.length === 0" data-testid="reconcile-no-new-holds">{{ TEXTS.integrityNoNewHolds }}</p>
          <DivergenceList :workspace-id="workspaceId" :divergences="outcome.run.divergences" />
        </template>
      </template>
    </div>
  </section>

  <section aria-labelledby="holds-heading">
    <h2 id="holds-heading">Bloqueios de integridade</h2>
    <p data-testid="release-note">{{ TEXTS.integrityReleaseNote }}</p>
    <fieldset class="filters">
      <legend>Situação</legend>
      <label v-for="option in HOLD_FILTERS" :key="option.value" class="option">
        <input type="radio" name="hold-status" :value="option.value" :checked="holdStatus === option.value" :data-testid="`holds-filter-${option.value || 'ALL'}`" @change="filterHolds(option.value)" />
        {{ option.label }}
      </label>
    </fieldset>
    <IntegrityHoldList :key="holdsRound" :workspace-id="workspaceId" :fetch-page="holdsPage" />
  </section>

  <section aria-labelledby="runs-heading">
    <h2 id="runs-heading">Execuções</h2>
    <ReconciliationRunList :key="runsRound" :workspace-id="workspaceId" :fetch-page="runsPage" />
  </section>

  <p><RouterLink :to="{ name: 'customers', params: { workspaceId } }" data-testid="customers-link">Voltar para clientes</RouterLink></p>

  <ModalDialog v-if="asking" title="Confirmar" :busy="working" @close="close">
    <p data-testid="confirm-question">{{ TEXTS.integrityQuestion }}</p>
    <div class="actions">
      <button type="button" data-testid="confirm" :aria-disabled="working" @click="reconcile">Reconciliar</button>
      <button type="button" class="secondary" data-testid="cancel" :aria-disabled="working" @click="close">Cancelar</button>
    </div>
  </ModalDialog>
</template>
