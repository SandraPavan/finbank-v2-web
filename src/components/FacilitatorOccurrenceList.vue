<script setup lang="ts">
import { FIRST_PAGE, type FacilitatorOccurrence, type Page } from '../api/api';
import { formatBusinessDate } from '../support/business-date';
import { when } from '../support/dates';
import { formatBRL } from '../support/money';
import { usePages } from '../support/pages';
import { EXECUTION_REJECTION_LABELS, FAILURE_CLASS_LABELS, formatCompetence, OCCURRENCE_STATUS_LABELS, SUSPENSION_REASON_LABELS } from '../support/pix-automatic';
import { TEXTS } from '../texts';
import ProblemMessage from './ProblemMessage.vue';

/**
 * Competências da turma para o facilitador (P3, P5): resultado, partes por e-mail e a série técnica. Nova série só para
 * suspensa (P4); quem decide é a API. Recomeça com outro `key`.
 */
const props = defineProps<{ fetchPage: (cursor: string) => Promise<Page<FacilitatorOccurrence, string>>; filtered: boolean }>();
const emit = defineEmits<{ retry: [occurrence: FacilitatorOccurrence] }>();
const { items, more, loaded, problem, busy, loadMore } = usePages((cursor: string) => props.fetchPage(cursor), FIRST_PAGE);

function situation(o: FacilitatorOccurrence): string {
  return o.rejectionReason === null ? OCCURRENCE_STATUS_LABELS[o.status] : `${OCCURRENCE_STATUS_LABELS[o.status]}: ${EXECUTION_REJECTION_LABELS[o.rejectionReason]}`;
}
</script>

<template>
  <div>
    <ProblemMessage :problem="problem" />
    <p v-if="loaded && items.length === 0" data-testid="fac-occurrences-empty">{{ filtered ? TEXTS.autoFacOccurrencesFiltered : TEXTS.autoFacOccurrencesEmpty }}</p>
    <table v-if="items.length > 0" data-testid="fac-occurrences">
      <caption class="sr-only">Competências da turma, do vencimento mais recente para o mais antigo</caption>
      <thead>
        <tr>
          <th scope="col">Competência</th><th scope="col">Cobrança</th><th scope="col">Vencimento</th><th scope="col" class="amount">Valor</th>
          <th scope="col">Situação</th><th scope="col">Tentativas técnicas</th><th scope="col"><span class="sr-only">Ações</span></th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="item in items" :key="item.occurrenceId" data-testid="fac-occurrence" :class="{ rejected: item.status === 'REJECTED' }">
          <th scope="row" data-testid="fac-occurrence-competence">{{ formatCompetence(item.competence) }}</th>
          <td data-testid="fac-occurrence-parties">
            {{ item.description }}<br /><span class="hint">De {{ item.payerEmail }} para {{ item.receiverEmail }}</span>
          </td>
          <td>{{ formatBusinessDate(item.dueDate) }}</td>
          <td class="amount" data-testid="fac-occurrence-amount">{{ formatBRL(item.amount) }}</td>
          <td data-testid="fac-occurrence-status">
            {{ situation(item) }}<span v-if="item.operationId !== null" class="hint" data-testid="fac-occurrence-operation"> (operação {{ item.operationId }})</span>
          </td>
          <td data-testid="fac-occurrence-recovery">
            <template v-if="item.recovery === null">Nenhuma falha</template>
            <template v-else>
              Série {{ item.recovery.series }}, {{ item.recovery.attempts }} falha(s); última: {{ FAILURE_CLASS_LABELS[item.recovery.lastFailureClass] }} em {{ when(item.recovery.lastFailureAt) }}.
              <strong v-if="item.recovery.suspended && item.recovery.suspensionReason !== null" data-testid="fac-occurrence-suspended">
                Suspensa: {{ SUSPENSION_REASON_LABELS[item.recovery.suspensionReason] }}.
              </strong>
              <template v-else-if="item.recovery.nextAttemptAt !== null"> Próxima tentativa em {{ when(item.recovery.nextAttemptAt) }}.</template>
            </template>
          </td>
          <td>
            <button
              v-if="item.recovery?.suspended === true"
              type="button"
              class="secondary"
              data-testid="fac-occurrence-retry"
              :aria-label="`Pedir nova série para a competência ${formatCompetence(item.competence)}`"
              @click="emit('retry', item)"
            >Nova série</button>
          </td>
        </tr>
      </tbody>
    </table>
    <button v-if="more" type="button" class="secondary" data-testid="load-more" :aria-disabled="busy" @click="loadMore">Carregar mais</button>
  </div>
</template>
