<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, shallowRef } from 'vue';
import type { ApprovalMode, OnboardingPolicy, SimulationClock } from '../api/api';
import { ApiError } from '../api/http';
import ModalDialog from '../components/ModalDialog.vue';
import ProblemMessage from '../components/ProblemMessage.vue';
import TextField from '../components/TextField.vue';
import WorkspaceResetSection from '../components/WorkspaceResetSection.vue';
import { useSession } from '../session/session';
import { formatBusinessDate, inBusinessRange } from '../support/business-date';
import { type Problem, useProblemHandler } from '../support/problems';
import { useWorkspace } from '../support/workspace';
import { TEXTS } from '../texts';

const props = defineProps<{ workspaceId: string }>();
const session = useSession();
const problemHandler = useProblemHandler();
/** Na área do facilitador, turma arquivada é só consulta. */
const handle = (error: unknown) => problemHandler(error, { WORKSPACE_ARCHIVED: TEXTS.workspaceArchived });
const { workspace, setEnrollment } = useWorkspace();
const writable = computed(() => workspace.value?.status === 'ACTIVE');
let alive = true;

// Política de aprovação.
const policy = shallowRef<OnboardingPolicy | null>(null);
const mode = ref<ApprovalMode>('AUTOMATIC');
const policyProblem = ref<Problem | null>(null);
const policySaved = ref(false);
const policyBusy = ref(false);
const policyProblemBox = ref<HTMLElement | null>(null);

// Relógio simulado.
const clock = shallowRef<SimulationClock | null>(null);
const newDate = ref('');
const dateError = ref<string | null>(null);
const clockProblem = ref<Problem | null>(null);
const clockSaved = ref(false);
const dateField = ref<InstanceType<typeof TextField> | null>(null);

// Código de inscrição e confirmações.
type Pending = { kind: 'issue' } | { kind: 'revoke' } | { kind: 'clock'; date: string };
const pending = shallowRef<Pending | null>(null);
const working = ref(false);
const enrollmentProblem = ref<Problem | null>(null);
/** Única cópia na tela: some ao fechar, navegar ou sair. */
const issuedCode = ref<string | null>(null);
const copied = ref(false);
const copyButton = ref<HTMLButtonElement | null>(null);

async function loadPolicy(): Promise<void> {
  const found = await session.api.onboardingPolicy(props.workspaceId);
  if (alive) {
    policy.value = found;
    mode.value = found.mode;
  }
}

async function loadClock(): Promise<void> {
  const found = await session.api.clock(props.workspaceId);
  if (alive) {
    clock.value = found;
  }
}

onMounted(async () => {
  await Promise.all([
    loadPolicy().catch(async (error: unknown) => {
      policyProblem.value = await handle(error);
    }),
    loadClock().catch(async (error: unknown) => {
      clockProblem.value = await handle(error);
    }),
  ]);
});
onUnmounted(() => {
  alive = false;
  issuedCode.value = null;
});

const isConflict = (error: unknown, code: string): boolean => error instanceof ApiError && error.code === code;

async function savePolicy(): Promise<void> {
  const current = policy.value;
  if (policyBusy.value || current === null) {
    return;
  }
  policySaved.value = false;
  policyProblem.value = null;
  if (mode.value === current.mode) {
    return;
  }
  policyBusy.value = true;
  try {
    const saved = await session.api.changeOnboardingPolicy(props.workspaceId, current.revision, mode.value);
    if (alive) {
      policy.value = saved;
      mode.value = saved.mode;
      policySaved.value = true;
    }
  } catch (error) {
    if (!alive) {
      return;
    }
    policyProblem.value = await handle(error);
    if (isConflict(error, 'ONBOARDING_POLICY_CONFLICT')) {
      // Sem reenvio: mostra o valor atual para a pessoa decidir de novo.
      await loadPolicy().catch(() => undefined);
    }
    await nextTick();
    policyProblemBox.value?.focus();
  } finally {
    policyBusy.value = false;
  }
}

async function askClock(): Promise<void> {
  clockSaved.value = false;
  clockProblem.value = null;
  const date = newDate.value.trim();
  dateError.value = date === '' ? TEXTS.required : inBusinessRange(date) ? null : TEXTS.dateRange;
  if (dateError.value !== null) {
    await nextTick();
    dateField.value?.focus();
    return;
  }
  if (clock.value === null || date === clock.value.date) {
    return;
  }
  pending.value = { kind: 'clock', date };
}

function ask(kind: 'issue' | 'revoke'): void {
  enrollmentProblem.value = null;
  pending.value = { kind };
}

async function confirm(): Promise<void> {
  const request = pending.value;
  if (working.value || request === null) {
    return;
  }
  working.value = true;
  try {
    if (request.kind === 'issue') {
      const issued = await session.api.issueEnrollmentCode(props.workspaceId);
      if (alive) {
        setEnrollment(issued.enrollment);
        issuedCode.value = issued.code;
        copied.value = false;
        await nextTick();
        copyButton.value?.focus();
      }
    } else if (request.kind === 'revoke') {
      const state = await session.api.revokeEnrollmentCode(props.workspaceId);
      if (alive) {
        setEnrollment(state);
        pending.value = null;
      }
    } else {
      const base = clock.value?.revision ?? 0;
      const saved = await session.api.changeClock(props.workspaceId, base, request.date);
      if (alive) {
        clock.value = saved;
        newDate.value = '';
        clockSaved.value = true;
        pending.value = null;
      }
    }
  } catch (error) {
    pending.value = null;
    if (!alive) {
      return;
    }
    const shown = await handle(error);
    if (request.kind !== 'clock') {
      enrollmentProblem.value = shown;
    } else if (isConflict(error, 'CLOCK_DATE_INVALID') || isConflict(error, 'CLOCK_STEP_TOO_LARGE')) {
      dateError.value = isConflict(error, 'CLOCK_STEP_TOO_LARGE') ? TEXTS.clockStepTooLarge : TEXTS.dateRange;
      await nextTick();
      dateField.value?.focus();
    } else {
      clockProblem.value = shown;
      if (isConflict(error, 'CLOCK_CONFLICT')) {
        await loadClock().catch(() => undefined);
      }
    }
  } finally {
    working.value = false;
  }
}

function close(): void {
  if (!working.value) {
    pending.value = null;
    issuedCode.value = null;
  }
}

async function copy(): Promise<void> {
  if (issuedCode.value !== null) {
    try {
      await navigator.clipboard.writeText(issuedCode.value);
      copied.value = true;
    } catch {
      copied.value = false;
    }
  }
}

const dialogTitle = computed(() => (issuedCode.value !== null ? 'Código de inscrição' : 'Confirmar'));
const question = computed(() => {
  const request = pending.value;
  if (request === null) {
    return '';
  }
  if (request.kind === 'clock') {
    return `Alterar a data do ambiente para ${formatBusinessDate(request.date)}?`;
  }
  if (request.kind === 'revoke') {
    return 'Revogar o código atual? Novas solicitações não poderão usá-lo.';
  }
  return workspace.value?.enrollment.active ? 'Gerar um novo código? O atual deixa de valer agora.' : 'Gerar um código de inscrição?';
});
</script>

<template>
  <h1 tabindex="-1">Configurações da turma</h1>

  <section aria-labelledby="policy-heading" data-testid="policy-section">
    <h2 id="policy-heading">Aprovação de novas contas</h2>
    <div ref="policyProblemBox" tabindex="-1"><ProblemMessage :problem="policyProblem" /></div>
    <p v-if="policySaved" class="notice" role="status" data-testid="policy-saved">Política salva.</p>
    <form v-if="policy !== null" novalidate data-testid="policy-form" @submit.prevent="savePolicy">
      <fieldset :disabled="!writable">
        <legend class="sr-only">Política de aprovação</legend>
        <label class="choice"><input v-model="mode" type="radio" name="mode" value="AUTOMATIC" data-testid="mode-automatic" /> Automática: a conta abre na hora</label>
        <label class="choice"><input v-model="mode" type="radio" name="mode" value="MANUAL" data-testid="mode-manual" /> Manual: você aprova ou rejeita cada pedido</label>
      </fieldset>
      <button v-if="writable" type="submit" data-testid="save-policy" :aria-disabled="policyBusy">Salvar</button>
    </form>
  </section>

  <section v-if="workspace !== null" aria-labelledby="enrollment-heading" data-testid="enrollment-section">
    <h2 id="enrollment-heading">Código de inscrição</h2>
    <ProblemMessage :problem="enrollmentProblem" />
    <p data-testid="modality">
      {{ workspace.modality === 'SHARED' ? 'Turma compartilhada: o código é obrigatório.' : 'Turma individual: o código é opcional.' }}
    </p>
    <p data-testid="enrollment-status">{{ workspace.enrollment.active ? 'Há um código vigente.' : 'Nenhum código vigente.' }}</p>
    <div v-if="writable" class="actions">
      <button type="button" data-testid="issue-code" @click="ask('issue')">{{ workspace.enrollment.active ? 'Gerar novo código' : 'Gerar código' }}</button>
      <button v-if="workspace.enrollment.active" type="button" class="secondary" data-testid="revoke-code" @click="ask('revoke')">Revogar código</button>
    </div>
  </section>

  <section aria-labelledby="clock-heading" data-testid="clock-section">
    <h2 id="clock-heading">Data do ambiente</h2>
    <ProblemMessage :problem="clockProblem" />
    <p v-if="clockSaved" class="notice" role="status" data-testid="clock-saved">Data alterada.</p>
    <p v-if="clock !== null" data-testid="clock-date">Data atual: {{ formatBusinessDate(clock.date) }}</p>
    <form v-if="clock !== null && writable" novalidate data-testid="clock-form" @submit.prevent="askClock">
      <TextField
        id="new-date"
        ref="dateField"
        v-model="newDate"
        label="Nova data"
        type="date"
        autocomplete="off"
        hint="De 01/01/2000 a 31/12/2099. A data vale para idade e prazos simulados."
        :error="dateError"
      />
      <button type="submit" data-testid="change-clock">Alterar data</button>
    </form>
  </section>

  <section v-if="workspace?.previousWorkspaceId" aria-labelledby="origin-heading" data-testid="origin-section">
    <h2 id="origin-heading">Origem da turma</h2>
    <p>
      Reiniciada a partir de uma turma anterior.
      <RouterLink :to="{ name: 'customers', params: { workspaceId: workspace.previousWorkspaceId } }" data-testid="previous-workspace-link">Ver a turma anterior (arquivada)</RouterLink>
    </p>
  </section>

  <WorkspaceResetSection v-if="workspace !== null" :workspace-id="workspaceId" />

  <ModalDialog v-if="pending !== null" :title="dialogTitle" :busy="working" @close="close">
    <template v-if="issuedCode === null">
      <p data-testid="confirm-question">{{ question }}</p>
      <div class="actions">
        <button type="button" data-testid="confirm" :aria-disabled="working" @click="confirm">Confirmar</button>
        <button type="button" class="secondary" data-testid="cancel" :aria-disabled="working" @click="close">Cancelar</button>
      </div>
    </template>
    <template v-else>
      <p class="credential" data-testid="enrollment-code">{{ issuedCode }}</p>
      <p role="status">Copie agora: ele não será mostrado de novo.</p>
      <div class="actions">
        <button ref="copyButton" type="button" data-testid="copy" @click="copy">{{ copied ? 'Copiado' : 'Copiar' }}</button>
        <button type="button" class="secondary" data-testid="close" @click="close">Fechar</button>
      </div>
    </template>
  </ModalDialog>
</template>
