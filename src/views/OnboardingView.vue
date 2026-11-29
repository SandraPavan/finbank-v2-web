<script setup lang="ts">
import { nextTick, onUnmounted, reactive, ref, shallowRef } from 'vue';
import type { OnboardingResult } from '../api/api';
import { ApiError } from '../api/http';
import ProblemMessage from '../components/ProblemMessage.vue';
import TextField from '../components/TextField.vue';
import { useSession } from '../session/session';
import { ALIAS } from '../support/alias';
import { when } from '../support/dates';
import { fitsPolicy } from '../support/password';
import { type Problem, problemOf } from '../support/problems';
import { TEXTS } from '../texts';

const props = defineProps<{ alias: string }>();
const session = useSession();

/** Campos da tela, na ordem de foco; a chave é o nome do campo no contrato. */
const FIELDS = ['name', 'cpf', 'birthDate', 'email', 'phone', 'password', 'repeatPassword', 'enrollmentCode'] as const;
type Field = (typeof FIELDS)[number];
/** Mensagem do campo quando a API o recusa (400). */
const REFUSED: Record<Field, string> = {
  name: TEXTS.nameInvalid, cpf: TEXTS.cpfInvalid, birthDate: TEXTS.dateInvalid, email: TEXTS.emailInvalid,
  phone: TEXTS.phoneInvalid, password: TEXTS.passwordPolicy, repeatPassword: TEXTS.passwordsDiffer, enrollmentCode: TEXTS.enrollmentInvalid,
};
const TAKEN: Partial<Record<Field, string>> = { cpf: TEXTS.cpfTaken, email: TEXTS.emailTaken };

const form = reactive<Record<Field, string>>({ name: '', cpf: '', birthDate: '', email: '', phone: '', password: '', repeatPassword: '', enrollmentCode: '' });
const errors = reactive<Partial<Record<Field, string>>>({});
const refs: Partial<Record<Field, InstanceType<typeof TextField> | null>> = {};
const problem = ref<Problem | null>(null);
const busy = ref(false);
/** Única cópia na tela: some ao sair. */
const result = shallowRef<OnboardingResult | null>(null);
const copied = ref(false);
const heading = ref<HTMLElement | null>(null);
let alive = true;

onUnmounted(() => {
  alive = false;
  result.value = null;
});

function bind(field: Field) {
  return (element: unknown) => {
    refs[field] = element as InstanceType<typeof TextField> | null;
  };
}

function clearErrors(): void {
  for (const field of FIELDS) {
    delete errors[field];
  }
}

/** Só o mínimo; dígitos verificadores, idade e unicidade continuam com a API. */
function check(): void {
  for (const field of FIELDS) {
    if (field !== 'enrollmentCode' && form[field].trim() === '') {
      errors[field] = TEXTS.required;
    }
  }
  if (errors.cpf === undefined && !/^[0-9]{11}$/.test(form.cpf.trim().replace(/[.-]/g, ''))) {
    errors.cpf = TEXTS.cpfInvalid;
  }
  if (errors.password === undefined && !fitsPolicy(form.password)) {
    errors.password = TEXTS.passwordPolicy;
  }
  if (errors.password === undefined && errors.repeatPassword === undefined && form.password !== form.repeatPassword) {
    errors.repeatPassword = TEXTS.passwordsDiffer;
  }
}

async function focusFirstError(): Promise<void> {
  await nextTick();
  const first = FIELDS.find((field) => errors[field] !== undefined);
  if (first !== undefined) {
    refs[first]?.focus();
  }
}

function forgetPasswords(): void {
  form.password = '';
  form.repeatPassword = '';
}

async function submit(): Promise<void> {
  if (busy.value) {
    return;
  }
  problem.value = null;
  clearErrors();
  check();
  if (FIELDS.some((field) => errors[field] !== undefined)) {
    forgetPasswords();
    await focusFirstError();
    return;
  }
  busy.value = true;
  const password = form.password;
  forgetPasswords();
  try {
    const answer = await session.api.submitOnboarding({
      alias: props.alias, enrollmentCode: form.enrollmentCode, name: form.name, cpf: form.cpf,
      birthDate: form.birthDate, email: form.email, phone: form.phone, password,
    });
    if (alive) {
      result.value = answer;
      copied.value = false;
      await nextTick();
      heading.value?.focus();
    }
  } catch (error) {
    if (!alive) {
      return;
    }
    const fields = error instanceof ApiError ? error.fields.filter((f): f is Field => (FIELDS as readonly string[]).includes(f)) : [];
    const taken = error instanceof ApiError && error.code === 'ONBOARDING_DUPLICATE';
    for (const field of fields) {
      errors[field] = (taken ? TAKEN[field] : undefined) ?? REFUSED[field];
    }
    if (error instanceof ApiError && error.code === 'ENROLLMENT_CODE_REQUIRED') {
      errors.enrollmentCode = TEXTS.enrollmentRequired;
    } else if (error instanceof ApiError && error.code === 'ENROLLMENT_CODE_INVALID') {
      errors.enrollmentCode = TEXTS.enrollmentInvalid;
    }
    const inField = FIELDS.some((field) => errors[field] !== undefined);
    problem.value = taken && inField ? null : problemOf(error, { RESOURCE_NOT_FOUND: TEXTS.classNotFound });
    if (inField) {
      await focusFirstError();
    }
  } finally {
    busy.value = false;
  }
}

async function copy(): Promise<void> {
  const shown = result.value;
  if (shown?.status !== 'PENDING') {
    return;
  }
  try {
    await navigator.clipboard.writeText(`Número da solicitação: ${shown.requestId}\nCredencial de consulta: ${shown.statusCredential}`);
    copied.value = true;
  } catch {
    copied.value = false;
  }
}
</script>

<template>
  <template v-if="result === null">
    <h1 tabindex="-1">Abrir conta</h1>
    <template v-if="ALIAS.test(alias)">
      <p data-testid="alias">Turma: {{ alias }}</p>
      <p class="hint">{{ TEXTS.fictitious }}</p>
      <ProblemMessage :problem="problem" />
      <form novalidate data-testid="onboarding-form" @submit.prevent="submit">
        <TextField id="name" :ref="bind('name')" v-model="form.name" label="Nome completo" autocomplete="name" :error="errors.name" />
        <TextField id="cpf" :ref="bind('cpf')" v-model="form.cpf" label="CPF" autocomplete="off" inputmode="numeric" hint="11 dígitos, com ou sem pontos e hífen." :error="errors.cpf" />
        <TextField id="birth-date" :ref="bind('birthDate')" v-model="form.birthDate" label="Data de nascimento" type="date" autocomplete="bday" :error="errors.birthDate" />
        <TextField id="email" :ref="bind('email')" v-model="form.email" label="E-mail" type="email" autocomplete="email" :error="errors.email" />
        <TextField id="phone" :ref="bind('phone')" v-model="form.phone" label="Telefone com DDD" type="tel" inputmode="tel" autocomplete="tel" :error="errors.phone" />
        <TextField id="password" :ref="bind('password')" v-model="form.password" label="Senha" type="password" autocomplete="new-password" :hint="TEXTS.passwordHint" :error="errors.password" />
        <TextField id="repeat-password" :ref="bind('repeatPassword')" v-model="form.repeatPassword" label="Repita a senha" type="password" autocomplete="new-password" :error="errors.repeatPassword" />
        <TextField id="enrollment-code" :ref="bind('enrollmentCode')" v-model="form.enrollmentCode" label="Código de inscrição (se o facilitador informou)" autocomplete="off" :error="errors.enrollmentCode" />
        <button type="submit" data-testid="submit" :aria-disabled="busy">Solicitar abertura</button>
      </form>
    </template>
    <p v-else class="problem" role="alert" data-testid="problem">{{ TEXTS.aliasInvalid }}</p>
    <p v-if="ALIAS.test(alias)"><RouterLink :to="{ name: 'customer-login', params: { alias } }" data-testid="login-link">Voltar para entrar</RouterLink></p>
    <p v-else><RouterLink :to="{ name: 'home' }" data-testid="home-link">Ir para o início</RouterLink></p>
  </template>
  <template v-else-if="result.status === 'APPROVED'">
    <h1 ref="heading" tabindex="-1">Conta aberta</h1>
    <p role="status" data-testid="onboarding-approved">Entre com seu e-mail e a senha que você escolheu.</p>
    <p><RouterLink :to="{ name: 'customer-login', params: { alias } }" data-testid="login-link">Entrar</RouterLink></p>
  </template>
  <template v-else>
    <h1 ref="heading" tabindex="-1">Solicitação recebida</h1>
    <p role="status" data-testid="onboarding-pending">
      O facilitador vai analisar seu pedido. Guarde os dados abaixo para acompanhar: eles não serão mostrados de novo.
    </p>
    <dl class="credential-data">
      <dt>Número da solicitação</dt>
      <dd class="credential" data-testid="request-id">{{ result.requestId }}</dd>
      <dt>Credencial de consulta</dt>
      <dd class="credential" data-testid="status-credential">{{ result.statusCredential }}</dd>
    </dl>
    <p data-testid="credential-expiry">Vale até {{ when(result.statusCredentialExpiresAt) }}.</p>
    <div class="actions">
      <button type="button" data-testid="copy" @click="copy">{{ copied ? 'Copiado' : 'Copiar' }}</button>
      <RouterLink :to="{ name: 'onboarding-status', params: { alias } }" data-testid="status-link">Acompanhar solicitação</RouterLink>
    </div>
  </template>
</template>
