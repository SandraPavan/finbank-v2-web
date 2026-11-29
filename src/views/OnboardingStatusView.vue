<script setup lang="ts">
import { nextTick, onUnmounted, ref } from 'vue';
import type { OnboardingStatus } from '../api/api';
import ProblemMessage from '../components/ProblemMessage.vue';
import TextField from '../components/TextField.vue';
import { useSession } from '../session/session';
import { ALIAS } from '../support/alias';
import { type Problem, problemOf } from '../support/problems';
import { TEXTS } from '../texts';

defineProps<{ alias: string }>();
const session = useSession();

const STATES: Record<OnboardingStatus, string> = {
  PENDING: TEXTS.onboardingPending,
  APPROVED: TEXTS.onboardingApproved,
  REJECTED: TEXTS.onboardingRejected,
};

const requestId = ref('');
const credential = ref('');
const requestError = ref<string | null>(null);
const credentialError = ref<string | null>(null);
const problem = ref<Problem | null>(null);
const status = ref<OnboardingStatus | null>(null);
const busy = ref(false);
const requestField = ref<InstanceType<typeof TextField> | null>(null);
const credentialField = ref<InstanceType<typeof TextField> | null>(null);
let alive = true;

onUnmounted(() => {
  alive = false;
  credential.value = '';
});

async function submit(): Promise<void> {
  if (busy.value) {
    return;
  }
  problem.value = null;
  status.value = null;
  requestError.value = requestId.value.trim() === '' ? TEXTS.required : null;
  credentialError.value = credential.value.trim() === '' ? TEXTS.required : null;
  if (requestError.value !== null || credentialError.value !== null) {
    await nextTick();
    (requestError.value !== null ? requestField : credentialField).value?.focus();
    return;
  }
  busy.value = true;
  const typed = credential.value.trim();
  credential.value = '';
  try {
    const found = await session.api.onboardingStatus(requestId.value.trim(), typed);
    if (alive) {
      status.value = found;
    }
  } catch (error) {
    if (alive) {
      // Credencial errada, vencida ou de outra solicitação: a mesma recusa.
      problem.value = problemOf(error, { RESOURCE_NOT_FOUND: TEXTS.onboardingNotFound, VALIDATION_ERROR: TEXTS.onboardingNotFound });
      await nextTick();
      credentialField.value?.focus();
    }
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <h1 tabindex="-1">Acompanhar solicitação</h1>
  <template v-if="ALIAS.test(alias)">
    <p data-testid="alias">Turma: {{ alias }}</p>
    <ProblemMessage :problem="problem" />
    <p v-if="status !== null" class="notice" role="status" data-testid="onboarding-status">{{ STATES[status] }}</p>
    <p v-if="status === 'APPROVED'">
      <RouterLink :to="{ name: 'customer-login', params: { alias } }" data-testid="enter-link">Entrar</RouterLink>
    </p>
    <form novalidate data-testid="status-form" @submit.prevent="submit">
      <TextField id="request-id" ref="requestField" v-model="requestId" label="Número da solicitação" autocomplete="off" :error="requestError" />
      <TextField id="status-credential" ref="credentialField" v-model="credential" label="Credencial de consulta" type="password" autocomplete="off" :error="credentialError" />
      <button type="submit" data-testid="submit" :aria-disabled="busy">Consultar</button>
    </form>
    <p><RouterLink :to="{ name: 'customer-login', params: { alias } }" data-testid="login-link">Voltar para entrar</RouterLink></p>
  </template>
  <template v-else>
    <p class="problem" role="alert" data-testid="problem">{{ TEXTS.aliasInvalid }}</p>
    <p><RouterLink :to="{ name: 'home' }" data-testid="home-link">Ir para o início</RouterLink></p>
  </template>
</template>
