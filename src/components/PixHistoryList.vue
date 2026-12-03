<script setup lang="ts">
import { FIRST_PAGE, type PixHistoryFilter, type PixPayment } from '../api/api';
import { useSession } from '../session/session';
import { when } from '../support/dates';
import { formatBRL } from '../support/money';
import { usePages } from '../support/pages';
import { PIX_KEY_LABELS } from '../support/pix-key';
import { MODALITY_LABELS, REJECTION_LABELS, STATUS_LABELS } from '../support/pix-payment';
import { TEXTS } from '../texts';
import ProblemMessage from './ProblemMessage.vue';

/** Tentativas do próprio cliente para um filtro; recomeça com outro `key`. O cursor só vem da API. */
const props = defineProps<{ filter: PixHistoryFilter }>();
const session = useSession();
const { items, more, loaded, problem, busy, loadMore } = usePages<PixPayment, string>((cursor) => session.api.pixPayments(cursor, props.filter), FIRST_PAGE);
const filtered = props.filter.status !== '' || props.filter.from !== '' || props.filter.to !== '';
const situation = (payment: PixPayment): string =>
  payment.rejectionReason === null ? STATUS_LABELS[payment.status] : `${STATUS_LABELS[payment.status]}: ${REJECTION_LABELS[payment.rejectionReason]}`;
</script>

<template>
  <div>
    <ProblemMessage :problem="problem" />
    <p v-if="loaded && items.length === 0" data-testid="pix-history-empty">{{ filtered ? TEXTS.pixHistoryFiltered : TEXTS.pixHistoryEmpty }}</p>
    <table v-if="items.length > 0" data-testid="pix-history">
      <caption class="sr-only">PIX enviados, do mais recente para o mais antigo</caption>
      <thead>
        <tr><th scope="col">Data e hora</th><th scope="col">Destinatário</th><th scope="col">Situação</th><th scope="col" class="amount">Valor</th><th scope="col"><span class="sr-only">Ações</span></th></tr>
      </thead>
      <tbody>
        <tr v-for="payment in items" :key="payment.paymentId" data-testid="pix-history-item" :class="{ rejected: payment.status === 'REJECTED' }">
          <td data-testid="pix-history-date">{{ when(payment.createdAt) }}</td>
          <td>{{ payment.recipient?.name ?? '—' }} <span class="hint" data-testid="pix-history-modality">({{ MODALITY_LABELS[payment.modality] }}, {{ PIX_KEY_LABELS[payment.keyType] }})</span></td>
          <th scope="row" data-testid="pix-history-status">{{ situation(payment) }}</th>
          <td class="amount" data-testid="pix-history-amount">{{ formatBRL(payment.amount) }}</td>
          <td><RouterLink :to="{ name: 'pix-receipt', params: { paymentId: payment.paymentId } }" data-testid="pix-history-details" :aria-label="`Detalhes do PIX de ${when(payment.createdAt)}`">Detalhes</RouterLink></td>
        </tr>
      </tbody>
    </table>
    <button v-if="more" type="button" class="secondary" data-testid="load-more" :aria-disabled="busy" @click="loadMore">Carregar mais</button>
  </div>
</template>
