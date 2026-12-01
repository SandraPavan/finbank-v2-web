<script setup lang="ts">
import { ref } from 'vue';
import { FIRST_PAGE, type Page, type ReconciliationRun } from '../api/api';
import { when } from '../support/dates';
import { PURPOSE_LABELS, TRIGGER_LABELS } from '../support/integrity';
import { usePages } from '../support/pages';
import { TEXTS } from '../texts';
import DivergenceList from './DivergenceList.vue';
import ProblemMessage from './ProblemMessage.vue';

/** Execuções de reconciliação, da mais recente para trás; as divergências abrem na própria lista. Recomeça com outro `key`. */
const props = defineProps<{ workspaceId: string; fetchPage: (cursor: string) => Promise<Page<ReconciliationRun, string>> }>();
const { items, more, loaded, problem, busy, loadMore } = usePages((cursor: string) => props.fetchPage(cursor), FIRST_PAGE);
const open = ref<ReadonlySet<string>>(new Set());

function toggle(runId: string): void {
  const next = new Set(open.value);
  if (!next.delete(runId)) {
    next.add(runId);
  }
  open.value = next;
}
</script>

<template>
  <div>
    <ProblemMessage :problem="problem" />
    <p v-if="loaded && items.length === 0" data-testid="runs-empty">{{ TEXTS.integrityRunsEmpty }}</p>
    <ul v-if="items.length > 0" class="runs" data-testid="runs">
      <li v-for="run in items" :key="run.runId" data-testid="run">
        <p>
          <strong data-testid="run-purpose">{{ PURPOSE_LABELS[run.purpose] }}</strong> em {{ when(run.createdAt) }} ·
          <span data-testid="run-trigger">{{ TRIGGER_LABELS[run.triggeredBy] }}</span> ·
          <span data-testid="run-result">{{ run.consistent ? 'Consistente' : 'Divergente' }}</span> ·
          {{ run.accountCount }} conta(s), {{ run.operationCount }} operação(ões)
        </p>
        <template v-if="!run.consistent">
          <button
            type="button"
            class="secondary"
            data-testid="run-toggle"
            :aria-expanded="open.has(run.runId) ? 'true' : 'false'"
            :aria-controls="`run-${run.runId}`"
            @click="toggle(run.runId)"
          >{{ open.has(run.runId) ? 'Ocultar divergências' : 'Ver divergências' }}</button>
          <div v-if="open.has(run.runId)" :id="`run-${run.runId}`">
            <DivergenceList :workspace-id="workspaceId" :divergences="run.divergences" />
          </div>
        </template>
      </li>
    </ul>
    <button v-if="more" type="button" class="secondary" data-testid="runs-more" :aria-disabled="busy" @click="loadMore">Carregar mais</button>
  </div>
</template>
