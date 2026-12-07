<script setup lang="ts">
// Reiniciar turma: turma nova com o mesmo código e a massa do seed; a atual fica arquivada, só para consulta. Confirma
// digitando o código; a chave de idempotência acompanha a intenção até o resultado, inclusive depois de resposta perdida.
import { nextTick, onMounted, onUnmounted, ref, shallowRef } from 'vue';
import type { SeedSummary, WorkspaceReset } from '../api/api';
import { ApiError } from '../api/http';
import { useSession } from '../session/session';
import { newIdempotencyKey } from '../support/idempotency';
import { formatBRL } from '../support/money';
import { type Problem, useProblemHandler } from '../support/problems';
import { checkSeedParameters, refusedSeedParameters, type SeedParameterErrors, seedDefaults } from '../support/seed-parameters';
import { useWorkspace } from '../support/workspace';
import { TEXTS } from '../texts';
import ModalDialog from './ModalDialog.vue';
import PreparedCustomers from './PreparedCustomers.vue';
import ProblemMessage from './ProblemMessage.vue';
import TextField from './TextField.vue';

const props = defineProps<{ workspaceId: string }>();
const session = useSession();
const handle = useProblemHandler();
const { workspace, archive } = useWorkspace();

const seed = shallowRef<SeedSummary | null>(null);
const customers = ref('');
const initialCredit = ref('');
const errors = ref<SeedParameterErrors>({});
const problem = ref<Problem | null>(null);
const pending = shallowRef<{ customers: number; initialCredit: string } | null>(null);
const confirmation = ref('');
const confirmationError = ref<string | null>(null);
const working = ref(false);
/** Única cópia das credenciais na tela: some ao sair. */
const result = shallowRef<WorkspaceReset | null>(null);
const refused = ref<string | null>(null);
const heading = ref<HTMLElement | null>(null);
const customersField = ref<InstanceType<typeof TextField> | null>(null);
const creditField = ref<InstanceType<typeof TextField> | null>(null);
const confirmationField = ref<InstanceType<typeof TextField> | null>(null);
let intentionKey: string | null = null;
/** Parâmetros da intenção corrente: sobrevivem ao fechamento da confirmação depois de uma resposta perdida. */
let intention: { customers: number; initialCredit: string } | null = null;
let alive = true;

onMounted(async () => {
  // Turma arquivada não é reiniciada: nada a carregar.
  if (workspace.value?.status !== 'ACTIVE') {
    return;
  }
  try {
    const [first] = await session.api.seedCatalog();
    if (alive && first !== undefined) {
      seed.value = first;
      ({ customers: customers.value, initialCredit: initialCredit.value } = seedDefaults(first));
    }
  } catch (error) {
    if (alive) {
      problem.value = await handle(error);
    }
  }
});
onUnmounted(() => {
  alive = false;
  result.value = null;
});

async function focusFirstError(): Promise<void> {
  await nextTick();
  (errors.value.customers !== undefined ? customersField : creditField).value?.focus();
}

async function ask(): Promise<void> {
  const current = seed.value;
  if (current === null) {
    return;
  }
  problem.value = null;
  refused.value = null;
  const parameters = checkSeedParameters(current, customers.value, initialCredit.value);
  errors.value = parameters.ok ? {} : parameters.errors;
  if (!parameters.ok) {
    await focusFirstError();
    return;
  }
  // Mesmos parâmetros: mesma intenção (a chave só muda quando o pedido muda ou depois de um resultado).
  if (intentionKey === null || intention === null || intention.customers !== parameters.customers || intention.initialCredit !== parameters.initialCredit) {
    intentionKey = newIdempotencyKey();
  }
  intention = { customers: parameters.customers, initialCredit: parameters.initialCredit };
  pending.value = intention;
  confirmation.value = '';
  confirmationError.value = null;
}

async function confirm(): Promise<void> {
  const request = pending.value;
  const current = seed.value;
  const alias = workspace.value?.alias ?? null;
  if (working.value || request === null || current === null || alias === null || intentionKey === null) {
    return;
  }
  if (confirmation.value.trim() !== alias) {
    confirmationError.value = TEXTS.resetConfirmMismatch;
    await nextTick();
    confirmationField.value?.focus();
    return;
  }
  working.value = true;
  try {
    const reset = await session.api.resetWorkspace(props.workspaceId, { confirmAlias: alias, ...request }, intentionKey);
    if (!alive) {
      return;
    }
    pending.value = null;
    intentionKey = null;
    result.value = reset;
    archive(reset.previousWorkspace.archivedAlias);
    await nextTick();
    heading.value?.focus();
  } catch (error) {
    if (!alive) {
      return;
    }
    const code = error instanceof ApiError ? error.code : null;
    const fields = error instanceof ApiError ? error.fields : [];
    if (code === 'CONFIRMATION_MISMATCH') {
      confirmationError.value = TEXTS.resetConfirmMismatch;
      await nextTick();
      confirmationField.value?.focus();
      return;
    }
    pending.value = null;
    if (code === 'CREDIT_LIMIT_EXCEEDED') {
      errors.value = { initialCredit: TEXTS.initialCreditLimit };
      await focusFirstError();
    } else if (code === 'VALIDATION_ERROR' && fields.some((f) => f === 'customers' || f === 'initialCredit')) {
      errors.value = refusedSeedParameters(current, fields);
      await focusFirstError();
    } else if (code === 'WORKSPACE_ARCHIVED') {
      intentionKey = null;
      refused.value = TEXTS.resetAlreadyDone;
      archive(alias);
    } else {
      // Falha técnica ou resposta perdida: a mesma intenção pode ser repetida com a mesma chave.
      problem.value = await handle(error);
    }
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
  <section v-if="result !== null" aria-labelledby="reset-result-heading" data-testid="reset-result">
    <h2 id="reset-result-heading" ref="heading" tabindex="-1">Turma reiniciada</h2>
    <p data-testid="reset-summary">
      A turma {{ result.workspace.alias }} recomeçou com {{ result.workspace.customers.length }} clientes. Esta turma ficou arquivada, só para consulta.
    </p>
    <p v-if="result.replayed" class="notice" role="status" data-testid="reset-replayed">{{ TEXTS.resetReplayed }}</p>
    <PreparedCustomers v-if="!result.replayed" :report="result.workspace">
      <RouterLink :to="{ name: 'customers', params: { workspaceId: result.workspace.workspaceId } }" data-testid="reset-workspace-link">Ir para a turma nova</RouterLink>
    </PreparedCustomers>
    <p v-else>
      <RouterLink :to="{ name: 'customers', params: { workspaceId: result.workspace.workspaceId } }" data-testid="reset-workspace-link">Ir para a turma nova</RouterLink>
    </p>
  </section>

  <section v-else-if="refused !== null" aria-labelledby="reset-heading" data-testid="reset-section">
    <h2 id="reset-heading">Reiniciar turma</h2>
    <p class="notice" role="status" data-testid="reset-refused">{{ refused }}</p>
    <p><RouterLink :to="{ name: 'workspaces' }" data-testid="reset-workspaces-link">Voltar para workspaces</RouterLink></p>
  </section>

  <section v-else-if="workspace?.status === 'ACTIVE' && workspace.alias !== null" aria-labelledby="reset-heading" data-testid="reset-section">
    <h2 id="reset-heading">Reiniciar turma</h2>
    <p>
      Cria uma turma nova com o mesmo código e clientes novos do seed. Esta turma fica arquivada, só para consulta: nada é apagado, os
      clientes dela perdem o acesso e o PIX Automático dela para.
    </p>
    <ProblemMessage :problem="problem" />
    <form v-if="seed !== null" novalidate data-testid="reset-form" @submit.prevent="ask">
      <TextField
        id="reset-customers"
        ref="customersField"
        v-model="customers"
        label="Número de clientes da turma nova"
        inputmode="numeric"
        autocomplete="off"
        :hint="`De ${seed.customers.min} a ${seed.customers.max}.`"
        :error="errors.customers"
      />
      <TextField
        id="reset-initial-credit"
        ref="creditField"
        v-model="initialCredit"
        label="Crédito inicial por cliente (R$)"
        inputmode="decimal"
        autocomplete="off"
        hint="R$ 0,00 para nenhum crédito. Há limite por crédito."
        :error="errors.initialCredit"
      />
      <button type="submit" class="danger" data-testid="reset">Reiniciar turma</button>
    </form>
  </section>

  <ModalDialog v-if="pending !== null" title="Reiniciar turma" :busy="working" @close="close">
    <p data-testid="reset-question">
      Reiniciar a turma {{ workspace?.alias }} com {{ pending.customers }} clientes novos e {{ formatBRL(pending.initialCredit) }} de crédito inicial para cada um?
    </p>
    <ul data-testid="reset-consequences">
      <li>A turma nova recebe o mesmo código.</li>
      <li>Esta turma fica arquivada, só para consulta. Nada é apagado.</li>
      <li>Os clientes desta turma perdem o acesso; as credenciais novas aparecem uma única vez.</li>
      <li>O PIX Automático desta turma para.</li>
    </ul>
    <form novalidate data-testid="reset-confirm-form" @submit.prevent="confirm">
      <TextField
        id="reset-confirmation"
        ref="confirmationField"
        v-model="confirmation"
        label="Digite o código da turma para confirmar"
        autocomplete="off"
        :error="confirmationError"
      />
      <div class="actions">
        <button type="submit" class="danger" data-testid="confirm-reset" :aria-disabled="working">Reiniciar</button>
        <button type="button" class="secondary" data-testid="cancel" :aria-disabled="working" @click="close">Cancelar</button>
      </div>
    </form>
  </ModalDialog>
</template>
