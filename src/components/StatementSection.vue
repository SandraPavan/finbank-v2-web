<script setup lang="ts">
import { ref } from 'vue';
import { NO_PERIOD, type Page, type Period, type StatementItem } from '../api/api';
import PeriodFilter from './PeriodFilter.vue';
import StatementList from './StatementList.vue';

/** Extrato de uma conta, com filtro de período opcional (D11): cada filtro recomeça a lista pela API. */
const props = defineProps<{ fetchPage: (cursor: string, period: Period) => Promise<Page<StatementItem, string>>; filterable?: boolean }>();
const period = ref<Period>(NO_PERIOD);
const round = ref(0);

function apply(next: Period): void {
  period.value = next;
  round.value += 1;
}

const page = (cursor: string) => props.fetchPage(cursor, period.value);
</script>

<template>
  <section aria-labelledby="statement-heading">
    <h2 id="statement-heading">Extrato</h2>
    <PeriodFilter v-if="filterable" id-prefix="statement" @apply="apply" />
    <StatementList :key="round" :fetch-page="page" :filtered="period.from !== '' || period.to !== ''" />
  </section>
</template>
