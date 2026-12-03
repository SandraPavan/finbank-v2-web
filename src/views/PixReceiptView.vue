<script setup lang="ts">
import { onMounted, onUnmounted, ref, shallowRef } from 'vue';
import type { PixPayment } from '../api/api';
import { ApiError } from '../api/http';
import ProblemMessage from '../components/ProblemMessage.vue';
import { useSession } from '../session/session';
import { when } from '../support/dates';
import { formatBRL } from '../support/money';
import { PIX_KEY_LABELS } from '../support/pix-key';
import { MODALITY_LABELS, REJECTION_LABELS, STATUS_LABELS } from '../support/pix-payment';
import { type Problem, useProblemHandler } from '../support/problems';
import { TEXTS } from '../texts';

/** Detalhes de um pagamento do próprio cliente; comprovante imprimível só quando concluído (HIST-003, D12). */
const props = defineProps<{ paymentId: string }>();
const session = useSession();
const problemHandler = useProblemHandler();
const payment = shallowRef<PixPayment | null>(null);
const missing = ref(false);
const problem = ref<Problem | null>(null);
let alive = true;

onMounted(async () => {
  try {
    const found = await session.api.pixPayment(props.paymentId);
    if (alive) {
      payment.value = found;
    }
  } catch (error) {
    if (!alive) {
      return;
    }
    if (error instanceof ApiError && error.code === 'RESOURCE_NOT_FOUND') {
      missing.value = true;
      return;
    }
    problem.value = await problemHandler(error);
  }
});
onUnmounted(() => {
  alive = false;
});

function print(): void {
  window.print();
}
</script>

<template>
  <h1 tabindex="-1">Comprovante de PIX</h1>
  <p data-print="hide"><RouterLink :to="{ name: 'pix-history' }" data-testid="pix-history-link">Voltar para o histórico</RouterLink></p>
  <ProblemMessage :problem="problem" />
  <p v-if="missing" data-testid="pix-receipt-missing">{{ TEXTS.notFound }}</p>
  <section v-if="payment !== null" aria-labelledby="receipt-heading" class="receipt" data-testid="pix-receipt">
    <h2 id="receipt-heading" class="sr-only">Dados do pagamento</h2>
    <p v-if="payment.rejectionReason !== null" class="problem" data-testid="pix-receipt-attempt">{{ TEXTS.pixAttempt(REJECTION_LABELS[payment.rejectionReason]) }}</p>
    <dl class="credential-data">
      <dt>Identificador</dt>
      <dd data-testid="pix-receipt-id">{{ payment.paymentId }}</dd>
      <dt>Data e hora</dt>
      <dd>{{ when(payment.createdAt) }}</dd>
      <dt>Valor</dt>
      <dd data-testid="pix-receipt-amount">{{ formatBRL(payment.amount) }}</dd>
      <dt>Modalidade</dt>
      <dd data-testid="pix-receipt-modality">{{ MODALITY_LABELS[payment.modality] }}</dd>
      <dt>Tipo de chave</dt>
      <dd>{{ PIX_KEY_LABELS[payment.keyType] }}</dd>
      <dt>Destinatário</dt>
      <dd data-testid="pix-receipt-recipient">{{ payment.recipient === null ? '—' : payment.recipient.name }}<template v-if="payment.recipient?.document"> ({{ payment.recipient.document }})</template></dd>
      <dt>Situação</dt>
      <dd data-testid="pix-receipt-status">{{ STATUS_LABELS[payment.status] }}</dd>
    </dl>
    <button v-if="payment.status === 'COMPLETED'" type="button" data-testid="pix-print" data-print="hide" @click="print">Imprimir comprovante</button>
  </section>
</template>
