<script setup lang="ts">
import { computed, onMounted, onUnmounted, provide, ref, shallowRef } from 'vue';
import type { WorkspaceDetail } from '../api/api';
import ProblemMessage from '../components/ProblemMessage.vue';
import { useSession } from '../session/session';
import { type Problem, useProblemHandler } from '../support/problems';
import { useRoute } from 'vue-router';
import { WORKSPACE } from '../support/workspace';

const props = defineProps<{ workspaceId: string }>();
const session = useSession();
const handle = useProblemHandler();
const workspace = shallowRef<WorkspaceDetail | null>(null);
const problem = ref<Problem | null>(null);
let alive = true;

provide(WORKSPACE, {
  workspace,
  setEnrollment(enrollment) {
    if (workspace.value !== null) {
      workspace.value = { ...workspace.value, enrollment };
    }
  },
  archive(archivedAlias) {
    if (workspace.value !== null) {
      workspace.value = { ...workspace.value, status: 'ARCHIVED', alias: null, archivedAlias, enrollment: { ...workspace.value.enrollment, active: false } };
    }
  },
});

const route = useRoute();
/** A conta de um cliente pertence à página de clientes no menu. */
const customersCurrent = computed(() => route.name === 'customers' || route.name === 'customer-account');
const label = computed(() => {
  const current = workspace.value;
  if (current?.alias) {
    return `Turma ${current.alias}`;
  }
  return current?.archivedAlias ? `Turma ${current.archivedAlias} (arquivada)` : 'Turma sem código';
});

onMounted(async () => {
  try {
    const found = await session.api.workspace(props.workspaceId);
    if (alive) {
      workspace.value = found;
    }
  } catch (error) {
    if (alive) {
      problem.value = await handle(error);
    }
  }
});
onUnmounted(() => {
  alive = false;
});
</script>

<template>
  <template v-if="problem === null">
    <nav v-if="workspace !== null" class="workspace-menu" :aria-label="label" data-testid="workspace-menu">
      <p class="brand" data-testid="alias">{{ label }}</p>
      <ul class="links">
        <li><RouterLink :to="{ name: 'customers', params: { workspaceId } }" data-testid="menu-customers" :aria-current="customersCurrent ? 'page' : undefined">Clientes</RouterLink></li>
        <li><RouterLink :to="{ name: 'onboarding-requests', params: { workspaceId } }" data-testid="menu-requests">Solicitações</RouterLink></li>
        <li><RouterLink :to="{ name: 'workspace-settings', params: { workspaceId } }" data-testid="menu-settings">Configurações da turma</RouterLink></li>
        <li><RouterLink :to="{ name: 'workspace-integrity', params: { workspaceId } }" data-testid="menu-integrity">Integridade</RouterLink></li>
        <li><RouterLink :to="{ name: 'workspace-education', params: { workspaceId } }" data-testid="menu-education">Modo educacional</RouterLink></li>
        <li><RouterLink :to="{ name: 'workspace-pix-automatic', params: { workspaceId } }" data-testid="menu-pix-automatic">PIX Automático</RouterLink></li>
      </ul>
    </nav>
    <p v-if="workspace?.status === 'ARCHIVED'" class="notice" role="status" data-testid="workspace-archived">Esta turma está arquivada: só consulta.</p>
    <!-- A página aparece já com o título (foco ao navegar); as ações de escrita esperam a turma. -->
    <RouterView />
  </template>
  <template v-else>
    <h1 tabindex="-1">Turma</h1>
    <ProblemMessage :problem="problem" />
    <p><RouterLink :to="{ name: 'workspaces' }" data-testid="workspaces-link">Voltar para workspaces</RouterLink></p>
  </template>
</template>
