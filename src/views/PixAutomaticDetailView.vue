<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, shallowRef } from 'vue';
import type { PixAutomaticAuthorization } from '../api/api';
import { ApiError } from '../api/http';
import ModalDialog from '../components/ModalDialog.vue';
import OccurrenceList from '../components/OccurrenceList.vue';
import ProblemMessage from '../components/ProblemMessage.vue';
import TextField from '../components/TextField.vue';
import { useSession } from '../session/session';
import { formatBusinessDate } from '../support/business-date';
import { when } from '../support/dates';
import { compareMoney, formatBRL, parseAmount } from '../support/money';
import { useNotificationCounter } from '../support/notifications';
import { AUTHORIZATION_STATUS_LABELS, authorizationActions, ROLE_LABELS } from '../support/pix-automatic';
import { type Problem, useProblemHandler } from '../support/problems';
import { TEXTS } from '../texts';

/**
 * Detalhe da autorização (P2 a P4, P7): termos, outra parte mascarada, ações pelo papel e pelo estado vindos da API, com
 * confirmação explícita, e as competências. A recusa da API é sempre mostrada; estado que mudou recarrega o detalhe.
 */
type Action = 'approve' | 'reject' | 'cancel';

const props = defineProps<{ authorizationId: string }>();
const session = useSession();
const counter = useNotificationCounter();
const handle = useProblemHandler();
const authorization = shallowRef<PixAutomaticAuthorization | null>(null);
const missing = ref(false);
const loadProblem = ref<Problem | null>(null);
const problem = ref<Problem | null>(null);
const done = ref<string | null>(null);
const pending = ref<Action | null>(null);
const working = ref(false);
const limitText = ref('');
const limitError = ref<string | null>(null);
const limitField = ref<InstanceType<typeof TextField> | null>(null);
const status = ref<HTMLElement | null>(null);
const occurrencesRound = ref(0);
let approvedLimit: string | null = null;
let alive = true;
onUnmounted(() => {
  alive = false;
});

const actions = computed(() => (authorization.value === null ? { decide: false, cancel: false } : authorizationActions(authorization.value)));

async function load(): Promise<void> {
  try {
    const found = await session.api.pixAutomaticAuthorization(props.authorizationId);
    if (!alive) {
      return;
    }
    authorization.value = found;
    limitText.value = found.suggestedLimit.replace('.', ',');
    occurrencesRound.value += 1;
  } catch (error) {
    if (!alive) {
      return;
    }
    if (error instanceof ApiError && error.code === 'RESOURCE_NOT_FOUND') {
      missing.value = true;
      return;
    }
    loadProblem.value = await handle(error);
  }
}
onMounted(load);

async function announce(message: string): Promise<void> {
  done.value = message;
  await nextTick();
  status.value?.focus();
}

/** Aprovação: confere forma e faixa antes de pedir confirmação; a API decide (P3). */
async function askApprove(): Promise<void> {
  const current = authorization.value;
  if (current === null) {
    return;
  }
  const limit = parseAmount(limitText.value);
  limitError.value =
    limit === null ? TEXTS.amountInvalid
      : compareMoney(limit, current.defaultAmount) < 0 || compareMoney(limit, current.suggestedLimit) > 0 ? TEXTS.autoLimitOutOfRange
        : null;
  if (limit === null || limitError.value !== null) {
    limitField.value?.focus();
    return;
  }
  approvedLimit = limit;
  ask('approve');
}

function ask(action: Action): void {
  problem.value = null;
  done.value = null;
  pending.value = action;
}

function close(): void {
  if (!working.value) {
    pending.value = null;
  }
}

async function run(): Promise<void> {
  const current = authorization.value;
  const action = pending.value;
  if (working.value || current === null || action === null) {
    return;
  }
  working.value = true;
  try {
    const id = current.authorizationId;
    const updated =
      action === 'approve' ? await session.api.approvePixAutomaticAuthorization(id, approvedLimit ?? current.suggestedLimit)
        : action === 'reject' ? await session.api.rejectPixAutomaticAuthorization(id)
          : await session.api.cancelPixAutomaticAuthorization(id);
    if (!alive) {
      return;
    }
    authorization.value = updated;
    working.value = false;
    pending.value = null;
    occurrencesRound.value += 1;
    void counter.refresh();
    await announce(action === 'approve' ? TEXTS.autoApproved : action === 'reject' ? TEXTS.autoRejected : TEXTS.autoCancelled);
  } catch (error) {
    if (!alive) {
      return;
    }
    working.value = false;
    pending.value = null;
    if (error instanceof ApiError && error.code === 'INVALID_STATE_TRANSITION') {
      await stateChanged();
      return;
    }
    if (error instanceof ApiError && error.code === 'PIX_AUTOMATIC_LIMIT_OUT_OF_RANGE') {
      limitError.value = TEXTS.autoLimitOutOfRange;
      limitField.value?.focus();
      return;
    }
    problem.value = await handle(error, {
      ACCOUNT_BLOCKED: TEXTS.autoPayerBlocked,
      WORKSPACE_ARCHIVED: TEXTS.workspaceArchived,
      RESOURCE_NOT_FOUND: TEXTS.autoNotFound,
    });
  } finally {
    working.value = false;
  }
}

/** A outra parte agiu enquanto a tela estava aberta: mostra o estado atual. */
async function stateChanged(): Promise<void> {
  await load();
  await announce(TEXTS.autoStateChanged);
}

async function adjusted(): Promise<void> {
  occurrencesRound.value += 1;
  await announce(TEXTS.autoAdjusted);
}

const dialogTitle = computed(() => (pending.value === 'approve' ? TEXTS.autoApproveTitle : pending.value === 'reject' ? TEXTS.autoRejectTitle : TEXTS.autoCancelTitle));
const dialogQuestion = computed(() =>
  pending.value === 'approve' ? TEXTS.autoApproveQuestion(formatBRL(approvedLimit ?? '0.00'))
    : pending.value === 'reject' ? TEXTS.autoRejectQuestion
      : TEXTS.autoCancelQuestion,
);
</script>

<template>
  <h1 tabindex="-1">Autorização de PIX Automático</h1>
  <p>
    <RouterLink :to="{ name: 'pix-automatic' }" data-testid="back-to-list">Voltar para o PIX Automático</RouterLink>
    · <RouterLink :to="{ name: 'notifications' }" data-testid="notifications-link">Notificações</RouterLink>
  </p>
  <ProblemMessage :problem="loadProblem" />
  <p v-if="missing" data-testid="auto-missing">{{ TEXTS.autoNotFound }}</p>
  <template v-if="authorization !== null">
    <p v-if="done !== null" ref="status" class="notice" role="status" tabindex="-1" data-testid="auto-action-result">{{ done }}</p>
    <ProblemMessage :problem="problem" />
    <dl class="credential-data" data-testid="auto-terms">
      <dt>Descrição</dt>
      <dd data-testid="auto-description">{{ authorization.description }}</dd>
      <dt>Seu papel</dt>
      <dd data-testid="auto-role">{{ ROLE_LABELS[authorization.role] }}</dd>
      <dt>{{ authorization.role === 'RECEIVER' ? 'Pagador' : 'Recebedor' }}</dt>
      <dd data-testid="auto-counterpart">{{ authorization.counterpart.name }}<template v-if="authorization.counterpart.document !== null"> · {{ authorization.counterpart.document }}</template></dd>
      <dt>Situação</dt>
      <dd data-testid="auto-status">{{ AUTHORIZATION_STATUS_LABELS[authorization.status] }}</dd>
      <dt>Periodicidade</dt>
      <dd>Mensal, todo dia {{ authorization.dueDay }}</dd>
      <dt>Valor padrão</dt>
      <dd data-testid="auto-default-amount">{{ formatBRL(authorization.defaultAmount) }}</dd>
      <dt>{{ authorization.approvedLimit === null ? 'Limite sugerido' : 'Limite aprovado' }}</dt>
      <dd data-testid="auto-limit">{{ formatBRL(authorization.approvedLimit ?? authorization.suggestedLimit) }}</dd>
      <dt>Início</dt>
      <dd data-testid="auto-start">{{ formatBusinessDate(authorization.startDate) }}</dd>
      <dt>Fim</dt>
      <dd data-testid="auto-end">{{ authorization.endDate === null ? 'Sem data final' : formatBusinessDate(authorization.endDate) }}</dd>
      <dt>Pedida em</dt>
      <dd>{{ when(authorization.createdAt) }}</dd>
    </dl>

    <section v-if="actions.decide" aria-labelledby="decide-heading" data-testid="auto-decide">
      <h2 id="decide-heading">Sua decisão</h2>
      <form novalidate data-testid="approve-form" @submit.prevent="askApprove">
        <TextField
          id="auto-approved-limit"
          ref="limitField"
          v-model="limitText"
          label="Limite que você autoriza (R$)"
          inputmode="decimal"
          autocomplete="off"
          :hint="TEXTS.autoLimitHint(formatBRL(authorization.defaultAmount), formatBRL(authorization.suggestedLimit))"
          :error="limitError"
        />
        <div class="actions">
          <button type="submit" data-testid="auto-approve">Aprovar</button>
          <button type="button" class="secondary" data-testid="auto-reject" @click="ask('reject')">Rejeitar</button>
        </div>
      </form>
    </section>
    <p v-if="actions.cancel"><button type="button" class="secondary" data-testid="auto-cancel" @click="ask('cancel')">Cancelar autorização</button></p>

    <section aria-labelledby="occurrences-heading">
      <h2 id="occurrences-heading">Competências</h2>
      <OccurrenceList :key="occurrencesRound" :authorization="authorization" @changed="adjusted" @state-changed="stateChanged" />
    </section>

    <ModalDialog v-if="pending !== null" :title="dialogTitle" :busy="working" @close="close">
      <p data-testid="dialog-question">{{ dialogQuestion }}</p>
      <div class="actions">
        <button type="button" data-testid="dialog-confirm" :aria-disabled="working" @click="run">Confirmar</button>
        <button type="button" class="secondary" data-testid="dialog-cancel" :aria-disabled="working" @click="close">Voltar</button>
      </div>
    </ModalDialog>
  </template>
</template>
