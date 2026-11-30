<script setup lang="ts">
import { FIRST_PAGE, type EntryType, type Modality, type Page, type StatementItem } from '../api/api';
import { when } from '../support/dates';
import { formatBRL } from '../support/money';
import { usePages } from '../support/pages';
import ProblemMessage from './ProblemMessage.vue';
import { TEXTS } from '../texts';

/** Lançamentos de uma conta, da página mais recente para trás; o cursor só vem da API. Recomeça com outro `key`. */
const props = defineProps<{ fetchPage: (cursor: string) => Promise<Page<StatementItem, string>>; filtered?: boolean }>();

const TYPES: Record<EntryType, string> = { EDUCATIONAL_CREDIT: 'Crédito educacional', TRANSFER: 'Transferência', REVERSAL: 'Estorno' };
const MODALITIES: Record<Modality, string> = { PIX_KEY: 'PIX por chave', PIX_COPY_PASTE: 'PIX Copia e Cola', PIX_QR_STATIC: 'PIX por QR Code' };

const { items, more, loaded, problem, busy, loadMore } = usePages((cursor: string) => props.fetchPage(cursor), FIRST_PAGE);
</script>

<template>
  <div>
    <ProblemMessage :problem="problem" />
    <p v-if="loaded && items.length === 0" data-testid="statement-empty">{{ filtered ? TEXTS.statementPeriodEmpty : 'Nenhuma movimentação ainda.' }}</p>
    <table v-if="items.length > 0" data-testid="statement">
      <caption class="sr-only">Movimentações da conta, da mais recente para a mais antiga</caption>
      <thead>
        <tr><th scope="col">Data e hora</th><th scope="col">Movimentação</th><th scope="col">Entrada ou saída</th><th scope="col" class="amount">Valor</th></tr>
      </thead>
      <tbody>
        <tr v-for="item in items" :key="item.entryId" data-testid="statement-item">
          <td data-testid="entry-date">{{ when(item.occurredAt) }}</td>
          <th scope="row" data-testid="entry-type">{{ TYPES[item.type] }}<template v-if="item.modality !== null"> ({{ MODALITIES[item.modality] }})</template></th>
          <td data-testid="entry-direction">{{ item.direction === 'CREDIT' ? 'Entrada' : 'Saída' }}</td>
          <td class="amount" data-testid="entry-amount">{{ item.direction === 'CREDIT' ? '+' : '−' }} {{ formatBRL(item.amount) }}</td>
        </tr>
      </tbody>
    </table>
    <button v-if="more" type="button" class="secondary" data-testid="load-more" :aria-disabled="busy" @click="loadMore">Carregar mais</button>
  </div>
</template>
