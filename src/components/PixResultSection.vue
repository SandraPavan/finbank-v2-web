<script setup lang="ts">
import { ref } from 'vue';
import type { ConfirmedPixPayment } from '../api/api';
import { formatBRL } from '../support/money';
import { REJECTION_LABELS } from '../support/pix-payment';
import { TEXTS } from '../texts';

/** Resultado gravado de uma confirmação: concluído com link do comprovante, ou recusado com o motivo. */
defineProps<{ result: ConfirmedPixPayment }>();
const emit = defineEmits<{ reviewAgain: [] }>();
const heading = ref<HTMLElement | null>(null);
defineExpose({ focus: () => heading.value?.focus() });
</script>

<template>
  <section aria-labelledby="result-heading" data-testid="pix-result" role="status">
    <h2 id="result-heading" ref="heading" tabindex="-1">Resultado</h2>
    <p v-if="result.replayed" data-testid="pix-replayed">{{ TEXTS.pixReplayed }}</p>
    <template v-if="result.payment.status === 'COMPLETED'">
      <p data-testid="pix-completed">{{ TEXTS.pixCompleted(formatBRL(result.payment.amount)) }}</p>
      <p><RouterLink :to="{ name: 'pix-receipt', params: { paymentId: result.payment.paymentId } }" data-testid="pix-receipt-link">Ver comprovante</RouterLink></p>
    </template>
    <template v-else-if="result.payment.rejectionReason !== null">
      <p class="problem" data-testid="pix-rejected">{{ TEXTS.pixRejected(REJECTION_LABELS[result.payment.rejectionReason]) }}</p>
      <button v-if="result.payment.rejectionReason === 'RECIPIENT_CHANGED'" type="button" data-testid="pix-review-again" @click="emit('reviewAgain')">Revisar de novo</button>
    </template>
  </section>
</template>
