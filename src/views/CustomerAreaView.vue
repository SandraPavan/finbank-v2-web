<script setup lang="ts">
import { onMounted, onUnmounted, ref, shallowRef } from 'vue';
import type { OwnAccount, Period } from '../api/api';
import { ApiError } from '../api/http';
import ProblemMessage from '../components/ProblemMessage.vue';
import StatementSection from '../components/StatementSection.vue';
import { useSession } from '../session/session';
import { formatBRL } from '../support/money';
import { type Problem, useProblemHandler } from '../support/problems';
import { TEXTS } from '../texts';

const session = useSession();
const handle = useProblemHandler();
const account = shallowRef<OwnAccount | null>(null);
const missing = ref(false);
const accountProblem = ref<Problem | null>(null);
const statementPage = (cursor: string, period: Period) => session.api.ownStatement(cursor, period);
let alive = true;

// O extrato só é pedido depois da conta (o componente monta quando ela existe).
onMounted(async () => {
  try {
    const found = await session.api.ownAccount();
    if (alive) {
      account.value = found;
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
      <p v-if="account.integrityHold" class="problem" role="status" data-testid="integrity-hold">{{ TEXTS.integrityHoldCustomer }}</p>
      <dl class="credential-data">
        <dt>Saldo disponível</dt>
        <dd class="balance" data-testid="balance">{{ formatBRL(account.balance) }}</dd>
        <dt>Situação</dt>
        <dd data-testid="account-status">{{ account.status === 'ACTIVE' ? 'Ativa' : 'Bloqueada' }}</dd>
      </dl>
      <p class="actions">
        <RouterLink :to="{ name: 'pix-payment' }" data-testid="pix-payment-link">Fazer PIX</RouterLink>
        <RouterLink :to="{ name: 'pix-code-payment' }" data-testid="pix-code-link">Pagar com código</RouterLink>
        <RouterLink :to="{ name: 'pix-receive' }" data-testid="pix-receive-link">Receber com código</RouterLink>
        <RouterLink :to="{ name: 'pix-history' }" data-testid="pix-history-link">Histórico PIX</RouterLink>
        <RouterLink :to="{ name: 'pix-keys' }" data-testid="pix-keys-link">Minhas chaves PIX</RouterLink>
        <RouterLink :to="{ name: 'pix-automatic' }" data-testid="pix-automatic-link">PIX Automático</RouterLink>
        <RouterLink :to="{ name: 'notifications' }" data-testid="notifications-link">Notificações</RouterLink>
      </p>
    </template>
  </section>
  <StatementSection v-if="account !== null" :fetch-page="statementPage" filterable />
</template>
