<script setup lang="ts">
import { computed, ref } from 'vue';
import type { OnboardingStatus } from '../api/api';
import OnboardingRequestList from '../components/OnboardingRequestList.vue';
import ProblemMessage from '../components/ProblemMessage.vue';
import type { Problem } from '../support/problems';
import { useWorkspace } from '../support/workspace';

defineProps<{ workspaceId: string }>();
const { workspace } = useWorkspace();
const writable = computed(() => workspace.value?.status === 'ACTIVE');

const filter = ref<OnboardingStatus | 'ALL'>('PENDING');
/** Muda a cada recomeço, para a lista carregar de novo do início. */
const round = ref(0);
const notice = ref<Problem | null>(null);

function changeFilter(): void {
  notice.value = null;
  round.value += 1;
}

function restart(problem: Problem | null): void {
  notice.value = problem;
  round.value += 1;
}
</script>

<template>
  <h1 tabindex="-1">Solicitações</h1>
  <div class="field filter">
    <label for="request-filter">Mostrar</label>
    <select id="request-filter" v-model="filter" name="request-filter" data-testid="request-filter" @change="changeFilter">
      <option value="PENDING">Pendentes</option>
      <option value="APPROVED">Aprovadas</option>
      <option value="REJECTED">Rejeitadas</option>
      <option value="ALL">Todas</option>
    </select>
  </div>
  <ProblemMessage :problem="notice" />
  <OnboardingRequestList
    :key="`${filter}-${round}`"
    :workspace-id="workspaceId"
    :status="filter === 'ALL' ? null : filter"
    :writable="writable"
    @restart="restart"
  />
</template>
