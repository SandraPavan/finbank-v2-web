<script setup lang="ts">
// Clientes criados com as credenciais temporárias: única cópia na tela (preparação e reinício de turma).
import { computed, ref } from 'vue';
import type { PreparationReport } from '../api/api';
import { when } from '../support/dates';
import { formatBRL } from '../support/money';

const props = defineProps<{ report: PreparationReport }>();
const copied = ref(false);

const expiry = computed(() => {
  const dates = props.report.customers.map((c) => c.credentialExpiresAt ?? '').filter((d) => d !== '').sort();
  return dates[0] === undefined ? '' : when(dates[0]);
});
const name = (reference: string): string => reference.replace(/^customer:/, '');

async function copyAll(): Promise<void> {
  const lines = props.report.customers.map((c) => `${c.email}\t${c.temporaryCredential ?? ''}`);
  try {
    await navigator.clipboard.writeText([`Turma: ${props.report.alias}`, ...lines].join('\n'));
    copied.value = true;
  } catch {
    copied.value = false;
  }
}
</script>

<template>
  <p role="status" data-testid="credentials-notice">
    Copie agora as credenciais temporárias: elas não serão mostradas de novo. Cada uma vale até {{ expiry }}, serve uma vez e obriga a trocar a senha.
  </p>
  <table data-testid="prepared-customers">
    <caption class="sr-only">Clientes criados e credenciais temporárias</caption>
    <thead>
      <tr><th scope="col">Cliente</th><th scope="col">E-mail</th><th scope="col">Credencial temporária</th><th scope="col" class="amount">Saldo inicial</th></tr>
    </thead>
    <tbody>
      <tr v-for="customer in report.customers" :key="customer.customerId" data-testid="prepared-customer">
        <th scope="row">{{ name(customer.reference) }}</th>
        <td data-testid="prepared-email">{{ customer.email }}</td>
        <td class="credential" data-testid="prepared-credential">{{ customer.temporaryCredential }}</td>
        <td class="amount">{{ formatBRL(customer.initialBalance) }}</td>
      </tr>
    </tbody>
  </table>
  <div class="actions">
    <button type="button" data-testid="copy-all" @click="copyAll">{{ copied ? 'Copiado' : 'Copiar tudo' }}</button>
    <slot />
  </div>
</template>
