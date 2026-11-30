<script setup lang="ts">
import { ref, shallowRef } from 'vue';
import { type Period, type PixHistoryFilter, type PixPaymentStatus } from '../api/api';
import PeriodFilter from '../components/PeriodFilter.vue';
import PixHistoryList from '../components/PixHistoryList.vue';

/** Histórico PIX (HIST-002, 004, 006): filtros enviados à API; cada filtro recomeça a lista. */
const status = ref<PixPaymentStatus | ''>('');
const filter = shallowRef<PixHistoryFilter>({ status: '', from: '', to: '' });
const round = ref(0);

function apply(period: Period): void {
  filter.value = { status: status.value, ...period };
  round.value += 1;
}
</script>

<template>
  <h1 tabindex="-1">Histórico PIX</h1>
  <p data-print="hide">
    <RouterLink :to="{ name: 'customer-area' }" data-testid="back-to-account">Voltar para sua conta</RouterLink>
    · <RouterLink :to="{ name: 'pix-payment' }" data-testid="pix-payment-link">Fazer PIX</RouterLink>
  </p>
  <PeriodFilter id-prefix="pix-history" @apply="apply">
    <div class="field">
      <label for="pix-history-status">Status</label>
      <select id="pix-history-status" v-model="status" data-testid="field-pix-history-status">
        <option value="">Todos</option>
        <option value="COMPLETED">Concluídos</option>
        <option value="REJECTED">Recusados</option>
      </select>
    </div>
  </PeriodFilter>
  <PixHistoryList :key="round" :filter="filter" />
</template>
