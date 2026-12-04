<script setup lang="ts">
import { nextTick, onUnmounted, ref, shallowRef } from 'vue';
import { FIRST_PAGE, type PixAutomaticAuthorization, type PixAutomaticOccurrence } from '../api/api';
import { ApiError } from '../api/http';
import { useSession } from '../session/session';
import { formatBusinessDate } from '../support/business-date';
import { formatBRL, parseAmount } from '../support/money';
import { usePages } from '../support/pages';
import { canAdjust, EXECUTION_REJECTION_LABELS, formatCompetence, OCCURRENCE_STATUS_LABELS } from '../support/pix-automatic';
import { type Problem, useProblemHandler } from '../support/problems';
import { TEXTS } from '../texts';
import ModalDialog from './ModalDialog.vue';
import ProblemMessage from './ProblemMessage.vue';
import TextField from './TextField.vue';

/** Competências da autorização (P7), uma página por vez; ajuste de valor só pelo recebedor e só antes do processamento. */
const props = defineProps<{ authorization: PixAutomaticAuthorization }>();
const emit = defineEmits<{ changed: []; stateChanged: [] }>();
const session = useSession();
const handle = useProblemHandler();
const { items, more, loaded, problem, busy, loadMore } = usePages<PixAutomaticOccurrence, string>(
  (cursor) => session.api.pixAutomaticOccurrences(props.authorization.authorizationId, cursor),
  FIRST_PAGE,
);
const editing = shallowRef<PixAutomaticOccurrence | null>(null);
const amountText = ref('');
const amountError = ref<string | null>(null);
const adjustProblem = ref<Problem | null>(null);
const working = ref(false);
const amountField = ref<InstanceType<typeof TextField> | null>(null);
let alive = true;
onUnmounted(() => {
  alive = false;
});

function situation(o: PixAutomaticOccurrence): string {
  return o.rejectionReason === null ? OCCURRENCE_STATUS_LABELS[o.status] : `${OCCURRENCE_STATUS_LABELS[o.status]}: ${EXECUTION_REJECTION_LABELS[o.rejectionReason]}`;
}

async function edit(o: PixAutomaticOccurrence): Promise<void> {
  editing.value = o;
  amountText.value = o.amount.replace('.', ',');
  amountError.value = null;
  adjustProblem.value = null;
  await nextTick();
  amountField.value?.focus();
}

function close(): void {
  if (!working.value) {
    editing.value = null;
  }
}

async function adjust(): Promise<void> {
  const target = editing.value;
  if (working.value || target === null) {
    return;
  }
  const amount = parseAmount(amountText.value);
  amountError.value = amount === null ? TEXTS.amountInvalid : null;
  if (amount === null) {
    amountField.value?.focus();
    return;
  }
  working.value = true;
  adjustProblem.value = null;
  try {
    await session.api.adjustPixAutomaticOccurrence(target.occurrenceId, amount);
    if (alive) {
      working.value = false;
      editing.value = null;
      emit('changed');
    }
  } catch (error) {
    if (!alive) {
      return;
    }
    if (error instanceof ApiError && error.code === 'INVALID_STATE_TRANSITION') {
      working.value = false;
      editing.value = null;
      emit('stateChanged');
      return;
    }
    if (error instanceof ApiError && (error.code === 'PIX_AUTOMATIC_AMOUNT_ABOVE_LIMIT' || error.fields.includes('amount'))) {
      amountError.value = error.code === 'PIX_AUTOMATIC_AMOUNT_ABOVE_LIMIT' ? TEXTS.autoAmountAboveLimit : TEXTS.amountInvalid;
      amountField.value?.focus();
      return;
    }
    adjustProblem.value = await handle(error, { WORKSPACE_ARCHIVED: TEXTS.workspaceArchived });
  } finally {
    working.value = false;
  }
}
</script>

<template>
  <div>
    <ProblemMessage :problem="problem" />
    <p v-if="loaded && items.length === 0" data-testid="occurrences-empty">{{ TEXTS.autoOccurrencesEmpty }}</p>
    <table v-if="items.length > 0" data-testid="occurrences">
      <caption class="sr-only">Competências, do vencimento mais recente para o mais antigo</caption>
      <thead>
        <tr><th scope="col">Competência</th><th scope="col">Vencimento</th><th scope="col">Situação</th><th scope="col" class="amount">Valor</th><th scope="col"><span class="sr-only">Ações</span></th></tr>
      </thead>
      <tbody>
        <tr v-for="item in items" :key="item.occurrenceId" data-testid="occurrence" :class="{ rejected: item.status === 'REJECTED' }">
          <th scope="row" data-testid="occurrence-competence">{{ formatCompetence(item.competence) }}</th>
          <td data-testid="occurrence-due">{{ formatBusinessDate(item.dueDate) }}</td>
          <td data-testid="occurrence-status">
            {{ situation(item) }}<span v-if="item.operationId !== null" class="hint" data-testid="occurrence-operation"> (operação {{ item.operationId }})</span>
          </td>
          <td class="amount" data-testid="occurrence-amount">{{ formatBRL(item.amount) }}</td>
          <td>
            <button
              v-if="canAdjust(authorization, item)"
              type="button"
              class="secondary"
              data-testid="occurrence-adjust"
              :aria-label="`Ajustar valor da competência ${formatCompetence(item.competence)}`"
              @click="edit(item)"
            >Ajustar valor</button>
          </td>
        </tr>
      </tbody>
    </table>
    <button v-if="more" type="button" class="secondary" data-testid="load-more" :aria-disabled="busy" @click="loadMore">Carregar mais</button>
    <ModalDialog v-if="editing !== null" :title="`Ajustar valor da competência ${formatCompetence(editing.competence)}`" :busy="working" @close="close">
      <form novalidate data-testid="adjust-form" @submit.prevent="adjust">
        <TextField
          id="occurrence-amount"
          ref="amountField"
          v-model="amountText"
          label="Novo valor (R$)"
          inputmode="decimal"
          autocomplete="off"
          :hint="authorization.approvedLimit === null ? undefined : `Até ${formatBRL(authorization.approvedLimit)}, o limite aprovado pelo pagador.`"
          :error="amountError"
        />
        <ProblemMessage :problem="adjustProblem" />
        <div class="actions">
          <button type="submit" data-testid="adjust-confirm" :aria-disabled="working">Salvar valor</button>
          <button type="button" class="secondary" data-testid="adjust-cancel" :aria-disabled="working" @click="close">Voltar</button>
        </div>
      </form>
    </ModalDialog>
  </div>
</template>
