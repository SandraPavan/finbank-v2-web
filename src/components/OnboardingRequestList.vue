<script setup lang="ts">
import { onUnmounted, ref, shallowRef } from 'vue';
import type { OnboardingRequestSummary, OnboardingStatus } from '../api/api';
import { ApiError } from '../api/http';
import { useSession } from '../session/session';
import { formatBusinessDate } from '../support/business-date';
import { when } from '../support/dates';
import { usePages } from '../support/pages';
import { type Problem, useProblemHandler } from '../support/problems';
import { TEXTS } from '../texts';
import ModalDialog from './ModalDialog.vue';
import ProblemMessage from './ProblemMessage.vue';

const props = defineProps<{ workspaceId: string; status: OnboardingStatus | null; writable: boolean }>();
/** A lista mudou fora desta tela: recomeçar do início. */
const emit = defineEmits<{ restart: [problem: Problem | null] }>();

const STATES: Record<OnboardingStatus, string> = { PENDING: 'Pendente', APPROVED: 'Aprovada', REJECTED: 'Rejeitada' };

const session = useSession();
const handle = useProblemHandler();
const { items, more, loaded, problem, busy, loadMore } = usePages((offset) => session.api.onboardingRequests(props.workspaceId, props.status, offset));
/** Estados decididos nesta tela, por solicitação. */
const decided = ref<Record<string, OnboardingStatus>>({});
const pending = shallowRef<{ decision: 'approve' | 'reject'; request: OnboardingRequestSummary } | null>(null);
const working = ref(false);
const actionProblem = ref<Problem | null>(null);
let alive = true;

onUnmounted(() => {
  alive = false;
});

const statusOf = (request: OnboardingRequestSummary): OnboardingStatus => decided.value[request.requestId] ?? request.status;

function ask(decision: 'approve' | 'reject', request: OnboardingRequestSummary): void {
  actionProblem.value = null;
  pending.value = { decision, request };
}

async function confirm(): Promise<void> {
  const request = pending.value;
  if (working.value || request === null) {
    return;
  }
  working.value = true;
  try {
    const status = await session.api.decideOnboarding(props.workspaceId, request.request.requestId, request.decision);
    if (alive) {
      decided.value = { ...decided.value, [request.request.requestId]: status };
      pending.value = null;
    }
  } catch (error) {
    pending.value = null;
    if (!alive) {
      return;
    }
    const shown = await handle(error, { WORKSPACE_ARCHIVED: TEXTS.workspaceArchived, ONBOARDING_DUPLICATE: TEXTS.takenOnApproval });
    if (error instanceof ApiError && error.code === 'ONBOARDING_ALREADY_DECIDED') {
      emit('restart', shown);
      return;
    }
    actionProblem.value = shown;
  } finally {
    working.value = false;
  }
}

function close(): void {
  if (!working.value) {
    pending.value = null;
  }
}
</script>

<template>
  <ProblemMessage :problem="problem" />
  <ProblemMessage :problem="actionProblem" />
  <p v-if="loaded && items.length === 0" data-testid="requests-empty">Nenhuma solicitação.</p>
  <table v-if="items.length > 0" data-testid="requests">
    <caption class="sr-only">Solicitações de abertura de conta, por ordem de recebimento</caption>
    <thead>
      <tr>
        <th scope="col">Nome</th><th scope="col">E-mail</th><th scope="col">Estado</th><th scope="col">Data do ambiente</th>
        <th scope="col">Recebida em</th><th scope="col">Decidida em</th><th v-if="writable" scope="col">Ações</th>
      </tr>
    </thead>
    <tbody>
      <tr v-for="request in items" :key="request.requestId" data-testid="request">
        <th scope="row" data-testid="request-name">{{ request.name }}</th>
        <td data-testid="request-email">{{ request.email }}</td>
        <td data-testid="request-status">{{ STATES[statusOf(request)] }}</td>
        <td>{{ formatBusinessDate(request.businessDate) }}</td>
        <td>{{ when(request.createdAt) }}</td>
        <td>{{ request.decidedAt === null ? '—' : when(request.decidedAt) }}</td>
        <td v-if="writable">
          <div v-if="statusOf(request) === 'PENDING'" class="actions">
            <button type="button" data-testid="approve" @click="ask('approve', request)">Aprovar<span class="sr-only"> {{ request.name }}</span></button>
            <button type="button" class="secondary" data-testid="reject" @click="ask('reject', request)">Rejeitar<span class="sr-only"> {{ request.name }}</span></button>
          </div>
        </td>
      </tr>
    </tbody>
  </table>
  <button v-if="more" type="button" class="secondary" data-testid="load-more" :aria-disabled="busy" @click="loadMore">Carregar mais</button>

  <ModalDialog v-if="pending !== null" title="Confirmar" :busy="working" @close="close">
    <p v-if="pending.decision === 'approve'" data-testid="confirm-question">Aprovar {{ pending.request.name }} ({{ pending.request.email }})? A conta é aberta agora.</p>
    <p v-else data-testid="confirm-question">Rejeitar {{ pending.request.name }} ({{ pending.request.email }})? O CPF e o e-mail ficam livres para outro pedido.</p>
    <div class="actions">
      <button type="button" data-testid="confirm" :aria-disabled="working" @click="confirm">Confirmar</button>
      <button type="button" class="secondary" data-testid="cancel" :aria-disabled="working" @click="close">Cancelar</button>
    </div>
  </ModalDialog>
</template>
