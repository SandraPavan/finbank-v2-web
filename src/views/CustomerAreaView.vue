<script setup lang="ts">
import { onMounted, onUnmounted, ref, shallowRef } from 'vue';
import { type EntryType, FIRST_PAGE, type Modality, type OwnAccount } from '../api/api';
import { ApiError } from '../api/http';
import ProblemMessage from '../components/ProblemMessage.vue';
import { useSession } from '../session/session';
import { when } from '../support/dates';
import { formatBRL } from '../support/money';
import { usePages } from '../support/pages';
import { type Problem, useProblemHandler } from '../support/problems';
import { TEXTS } from '../texts';

const TYPES: Record<EntryType, string> = { EDUCATIONAL_CREDIT: 'Crédito educacional', TRANSFER: 'Transferência', REVERSAL: 'Estorno' };
const MODALITIES: Record<Modality, string> = { PIX_KEY: 'PIX por chave', PIX_COPY_PASTE: 'PIX Copia e Cola', PIX_QR_STATIC: 'PIX por QR Code' };

const session = useSession();
const handle = useProblemHandler();
const account = shallowRef<OwnAccount | null>(null);
const missing = ref(false);
const accountProblem = ref<Problem | null>(null);
const { items, more, loaded, problem, busy, loadMore } = usePages((cursor: string) => session.api.ownStatement(cursor), FIRST_PAGE, false);
let alive = true;

onMounted(async () => {
  try {
    const found = await session.api.ownAccount();
    if (alive) {
      account.value = found;
      await loadMore();
    }
  } catch (error) {
    if (!alive) {
      return;
    }
    if (error instanceof ApiError && error.code === 'RESOURCE_NOT_FOUND') {
      missing.value = true;
      return;
    }
    accountProblem.value = await handle(error);
  }
});
onUnmounted(() => {
  alive = false;
});
</script>

<template>
  <h1 tabindex="-1">Sua conta</h1>
  <section data-testid="customer-area" aria-labelledby="account-heading">
    <h2 id="account-heading" class="sr-only">Situação e saldo</h2>
    <ProblemMessage :problem="accountProblem" />
    <p v-if="missing" data-testid="no-account">{{ TEXTS.noAccount }}</p>
    <template v-if="account !== null">
      <p v-if="account.status === 'BLOCKED'" class="problem" role="status" data-testid="account-blocked">{{ TEXTS.accountBlocked }}</p>
      <dl class="credential-data">
        <dt>Saldo disponível</dt>
        <dd class="balance" data-testid="balance">{{ formatBRL(account.balance) }}</dd>
        <dt>Situação</dt>
        <dd data-testid="account-status">{{ account.status === 'ACTIVE' ? 'Ativa' : 'Bloqueada' }}</dd>
      </dl>
    </template>
  </section>
  <section v-if="account !== null" aria-labelledby="statement-heading">
    <h2 id="statement-heading">Extrato</h2>
    <ProblemMessage :problem="problem" />
    <p v-if="loaded && items.length === 0" data-testid="statement-empty">Nenhuma movimentação ainda.</p>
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
  </section>
</template>
