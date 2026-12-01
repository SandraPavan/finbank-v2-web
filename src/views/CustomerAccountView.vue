<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, shallowRef, watch } from 'vue';
import type { AccountStatus, CustomerAccount, Period, PixKey } from '../api/api';
import { ApiError } from '../api/http';
import ModalDialog from '../components/ModalDialog.vue';
import PixKeyList from '../components/PixKeyList.vue';
import ProblemMessage from '../components/ProblemMessage.vue';
import StatementSection from '../components/StatementSection.vue';
import TextField from '../components/TextField.vue';
import { useSession } from '../session/session';
import { customerLabel } from '../support/customer-labels';
import { when } from '../support/dates';
import { newIdempotencyKey } from '../support/idempotency';
import { formatBRL, parseAmount } from '../support/money';
import { type Problem, useProblemHandler } from '../support/problems';
import { useWorkspace } from '../support/workspace';
import { TEXTS } from '../texts';

const props = defineProps<{ workspaceId: string; customerId: string }>();
const session = useSession();
const problemHandler = useProblemHandler();
const { workspace } = useWorkspace();
const writable = computed(() => workspace.value?.status === 'ACTIVE');
const label = customerLabel(props.workspaceId, props.customerId) ?? TEXTS.thisCustomer;
const STATUS: Record<AccountStatus, string> = { ACTIVE: 'Ativa', BLOCKED: 'Bloqueada' };

const account = shallowRef<CustomerAccount | null>(null);
const missing = ref(false);
const accountProblem = ref<Problem | null>(null);
/** Muda a cada movimentação, para o extrato recomeçar com o que a API registrou. */
const statementRound = ref(0);
const statementPage = (cursor: string, period: Period) => session.api.customerStatement(props.workspaceId, props.customerId, cursor, period);
let alive = true;

// Chaves PIX do cliente: somente leitura, carregadas à parte; uma falha fica na própria seção.
const pixKeys = shallowRef<readonly PixKey[] | null>(null);
const pixKeysProblem = ref<Problem | null>(null);

async function loadPixKeys(): Promise<void> {
  try {
    const found = await session.api.customerPixKeys(props.workspaceId, props.customerId);
    if (alive) {
      pixKeys.value = found;
      pixKeysProblem.value = null;
    }
  } catch (error) {
    if (alive) {
      pixKeysProblem.value = await problemHandler(error);
    }
  }
}

// Bloqueio e desbloqueio.
const statusJustification = ref('');
const statusError = ref<string | null>(null);
const statusProblem = ref<Problem | null>(null);
const statusField = ref<InstanceType<typeof TextField> | null>(null);

// Crédito educacional.
const amountText = ref('');
const creditJustification = ref('');
const amountError = ref<string | null>(null);
const creditJustificationError = ref<string | null>(null);
const creditProblem = ref<Problem | null>(null);
const creditNotice = ref<string | null>(null);
const amountField = ref<InstanceType<typeof TextField> | null>(null);
const creditJustificationField = ref<InstanceType<typeof TextField> | null>(null);
/**
 * Chave da intenção de crédito em curso: repetida em novas tentativas da mesma intenção (falha de rede,
 * indisponibilidade), trocada quando o valor ou a justificativa mudam, depois do sucesso e depois de conflito.
 */
let creditKey: string | null = null;
watch([amountText, creditJustification], () => {
  creditKey = null;
});

type Pending =
  | { readonly kind: 'status'; readonly to: AccountStatus; readonly justification: string }
  | { readonly kind: 'credit'; readonly amount: string; readonly justification: string };
const pending = shallowRef<Pending | null>(null);
const working = ref(false);

async function loadAccount(): Promise<void> {
  try {
    const found = await session.api.customerAccount(props.workspaceId, props.customerId);
    if (alive) {
      account.value = found;
      accountProblem.value = null;
    }
  } catch (error) {
    if (!alive) {
      return;
    }
    if (error instanceof ApiError && error.code === 'RESOURCE_NOT_FOUND' && account.value === null) {
      missing.value = true;
      return;
    }
    accountProblem.value = await problemHandler(error);
  }
}

onMounted(async () => {
  await loadAccount();
  if (alive && account.value !== null) {
    await loadPixKeys();
  }
});
onUnmounted(() => {
  alive = false;
});

/** Mesma contagem da API: pontos de código do texto aparado. A API é quem decide. */
const justificationFits = (value: string): boolean => {
  const length = [...value.trim()].length;
  return length >= 10 && length <= 200;
};

async function askStatus(): Promise<void> {
  const current = account.value;
  if (current === null) {
    return;
  }
  statusProblem.value = null;
  statusError.value = justificationFits(statusJustification.value) ? null : TEXTS.justificationInvalid;
  if (statusError.value !== null) {
    await nextTick();
    statusField.value?.focus();
    return;
  }
  pending.value = { kind: 'status', to: current.status === 'ACTIVE' ? 'BLOCKED' : 'ACTIVE', justification: statusJustification.value.trim() };
}

async function askCredit(): Promise<void> {
  creditProblem.value = null;
  creditNotice.value = null;
  const amount = parseAmount(amountText.value);
  amountError.value = amount === null ? TEXTS.amountInvalid : null;
  creditJustificationError.value = justificationFits(creditJustification.value) ? null : TEXTS.justificationInvalid;
  if (amount === null || creditJustificationError.value !== null) {
    await nextTick();
    (amount === null ? amountField : creditJustificationField).value?.focus();
    return;
  }
  pending.value = { kind: 'credit', amount, justification: creditJustification.value.trim() };
}

const fieldsOf = (error: unknown): readonly string[] => (error instanceof ApiError ? error.fields : []);
const codeOf = (error: unknown): string | null => (error instanceof ApiError ? error.code : null);

async function changeStatus(request: Extract<Pending, { kind: 'status' }>): Promise<void> {
  try {
    await session.api.setAccountStatus(props.workspaceId, props.customerId, request.to, request.justification);
    if (alive) {
      statusJustification.value = '';
      pending.value = null;
      await loadAccount();
    }
  } catch (error) {
    pending.value = null;
    if (!alive) {
      return;
    }
    if (fieldsOf(error).includes('justification')) {
      statusError.value = TEXTS.justificationInvalid;
      await nextTick();
      statusField.value?.focus();
      return;
    }
    statusProblem.value = await problemHandler(error, { WORKSPACE_ARCHIVED: TEXTS.workspaceArchived });
  }
}

async function credit(request: Extract<Pending, { kind: 'credit' }>): Promise<void> {
  creditKey ??= newIdempotencyKey();
  try {
    const result = await session.api.creditCustomer(props.workspaceId, props.customerId, request.amount, request.justification, creditKey);
    if (!alive) {
      return;
    }
    pending.value = null;
    creditNotice.value = result.replayed ? TEXTS.creditReplayed : `Crédito de ${formatBRL(result.amount)} concedido.`;
    amountText.value = '';
    creditJustification.value = '';
    creditKey = null;
    statementRound.value += 1;
    // O saldo vem sempre da API, nunca somado aqui.
    await loadAccount();
  } catch (error) {
    pending.value = null;
    if (!alive) {
      return;
    }
    const code = codeOf(error);
    if (code === 'IDEMPOTENCY_CONFLICT') {
      creditKey = null;
    }
    const fields = fieldsOf(error);
    if (fields.includes('amount') || fields.includes('justification')) {
      amountError.value = fields.includes('amount') ? TEXTS.amountInvalid : null;
      creditJustificationError.value = fields.includes('justification') ? TEXTS.justificationInvalid : null;
      await nextTick();
      (fields.includes('amount') ? amountField : creditJustificationField).value?.focus();
      return;
    }
    creditProblem.value = await problemHandler(error, {
      WORKSPACE_ARCHIVED: TEXTS.workspaceArchived,
      CREDIT_LIMIT_EXCEEDED: TEXTS.creditLimit,
      ACCOUNT_BLOCKED: TEXTS.creditBlocked,
      INTEGRITY_HOLD: TEXTS.creditIntegrityHold,
      IDEMPOTENCY_CONFLICT: TEXTS.creditConflict,
    });
    if (code === 'ACCOUNT_BLOCKED' || code === 'INTEGRITY_HOLD') {
      await loadAccount();
    }
  }
}

async function confirm(): Promise<void> {
  const request = pending.value;
  if (working.value || request === null) {
    return;
  }
  working.value = true;
  try {
    await (request.kind === 'status' ? changeStatus(request) : credit(request));
  } finally {
    working.value = false;
  }
}

function close(): void {
  if (!working.value) {
    pending.value = null;
  }
}

const question = computed(() => {
  const request = pending.value;
  if (request === null) {
    return '';
  }
  if (request.kind === 'credit') {
    return `Conceder ${formatBRL(request.amount)} a ${label}? O crédito não pode ser desfeito.`;
  }
  return request.to === 'BLOCKED'
    ? `Bloquear a conta de ${label}? Ela não poderá enviar nem receber movimentações.`
    : `Desbloquear a conta de ${label}?`;
});
</script>

<template>
  <h1 tabindex="-1">Conta do cliente</h1>
  <p data-testid="customer-label">Cliente: {{ label }}</p>
  <ProblemMessage :problem="accountProblem" />
  <p v-if="missing" data-testid="no-account">{{ TEXTS.customerWithoutAccount }}</p>

  <template v-if="account !== null">
    <section aria-labelledby="account-heading">
      <h2 id="account-heading" class="sr-only">Situação e saldo</h2>
      <dl class="credential-data">
        <dt>Saldo</dt>
        <dd class="balance" data-testid="balance">{{ formatBRL(account.balance) }}</dd>
        <dt>Situação</dt>
        <dd data-testid="account-status">{{ STATUS[account.status] }}</dd>
      </dl>
      <p v-if="account.integrityHold" class="problem" role="status" data-testid="integrity-hold">
        {{ TEXTS.integrityHoldAccount }}
        <RouterLink :to="{ name: 'workspace-integrity', params: { workspaceId } }" data-testid="integrity-link">Ver integridade da turma</RouterLink>
      </p>
    </section>

    <section aria-labelledby="history-heading">
      <h2 id="history-heading">Histórico de bloqueios</h2>
      <p v-if="account.history.length === 0" data-testid="history-empty">Nenhum bloqueio registrado.</p>
      <ul v-else class="history" data-testid="history">
        <li v-for="(change, index) in account.history" :key="index" data-testid="history-item">
          {{ STATUS[change.fromStatus] }} → {{ STATUS[change.toStatus] }} em {{ when(change.changedAt) }}: {{ change.justification }}
        </li>
      </ul>
    </section>

    <section v-if="writable" aria-labelledby="status-heading">
      <h2 id="status-heading">Bloqueio</h2>
      <ProblemMessage :problem="statusProblem" />
      <form novalidate data-testid="status-form" @submit.prevent="askStatus">
        <TextField
          id="status-justification"
          ref="statusField"
          v-model="statusJustification"
          label="Justificativa"
          autocomplete="off"
          hint="De 10 a 200 caracteres. Fica no histórico da conta."
          :error="statusError"
        />
        <button type="submit" data-testid="change-status">{{ account.status === 'ACTIVE' ? 'Bloquear conta' : 'Desbloquear conta' }}</button>
      </form>
    </section>

    <section v-if="writable && account.status === 'ACTIVE' && !account.integrityHold" aria-labelledby="credit-heading">
      <h2 id="credit-heading">Crédito educacional</h2>
      <ProblemMessage :problem="creditProblem" />
      <p v-if="creditNotice !== null" class="notice" role="status" data-testid="credit-notice">{{ creditNotice }}</p>
      <form novalidate data-testid="credit-form" @submit.prevent="askCredit">
        <TextField
          id="credit-amount"
          ref="amountField"
          v-model="amountText"
          label="Valor (R$)"
          inputmode="decimal"
          autocomplete="off"
          hint="Maior que zero, com até duas casas. Há limite por crédito e por conta."
          :error="amountError"
        />
        <TextField
          id="credit-justification"
          ref="creditJustificationField"
          v-model="creditJustification"
          label="Justificativa"
          autocomplete="off"
          hint="De 10 a 200 caracteres."
          :error="creditJustificationError"
        />
        <button type="submit" data-testid="credit">Conceder crédito</button>
      </form>
    </section>
    <!-- Bloqueada (pelo facilitador ou por integridade): o crédito some da tela, mas a recusa da API continua tratada. -->
    <div v-else-if="writable && creditProblem !== null" data-testid="credit-refused"><ProblemMessage :problem="creditProblem" /></div>

    <section aria-labelledby="customer-pix-keys-heading" data-testid="customer-pix-keys">
      <h2 id="customer-pix-keys-heading">Chaves PIX</h2>
      <ProblemMessage :problem="pixKeysProblem" />
      <template v-if="pixKeys !== null">
        <p v-if="pixKeys.length === 0" data-testid="customer-pix-keys-empty">{{ TEXTS.customerPixKeysEmpty }}</p>
        <PixKeyList v-else :keys="pixKeys" />
      </template>
    </section>
    <StatementSection :key="statementRound" :fetch-page="statementPage" filterable />
  </template>

  <p><RouterLink :to="{ name: 'customers', params: { workspaceId } }" data-testid="customers-link">Voltar para clientes</RouterLink></p>

  <ModalDialog v-if="pending !== null" title="Confirmar" :busy="working" @close="close">
    <p data-testid="confirm-question">{{ question }}</p>
    <div class="actions">
      <button type="button" data-testid="confirm" :aria-disabled="working" @click="confirm">Confirmar</button>
      <button type="button" class="secondary" data-testid="cancel" :aria-disabled="working" @click="close">Cancelar</button>
    </div>
  </ModalDialog>
</template>
