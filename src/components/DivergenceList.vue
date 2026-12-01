<script setup lang="ts">
import type { Divergence } from '../api/api';
import { customerLabel } from '../support/customer-labels';
import { DIVERGENCE_LABELS } from '../support/integrity';
import { formatSignedBRL } from '../support/money';

/** Divergências de uma reconciliação, com valores em reais a partir do texto da API e link para a conta do cliente. */
const props = defineProps<{ workspaceId: string; divergences: readonly Divergence[] }>();
const who = (customerId: string): string => customerLabel(props.workspaceId, customerId) ?? 'Conta do cliente';
</script>

<template>
  <ul class="divergences" data-testid="divergences">
    <li v-for="(divergence, index) in divergences" :key="index" data-testid="divergence">
      <strong data-testid="divergence-type">{{ DIVERGENCE_LABELS[divergence.type] }}</strong>
      <template v-if="divergence.type === 'BALANCE_MISMATCH'">
        <span>
          —
          <RouterLink
            v-if="divergence.customerId !== null"
            :to="{ name: 'customer-account', params: { workspaceId, customerId: divergence.customerId } }"
            data-testid="divergence-customer"
          >{{ who(divergence.customerId) }}</RouterLink>
          <template v-else>Conta técnica</template>:
          saldo gravado <span data-testid="divergence-recorded">{{ formatSignedBRL(divergence.recorded) }}</span>,
          lançamentos <span data-testid="divergence-ledger">{{ formatSignedBRL(divergence.ledger) }}</span>,
          diferença <span data-testid="divergence-difference">{{ formatSignedBRL(divergence.difference) }}</span>
        </span>
      </template>
      <template v-else-if="divergence.type === 'UNBALANCED_OPERATION'">
        <span>
          — {{ divergence.entryCount }} lançamento(s), soma <span data-testid="divergence-sum">{{ formatSignedBRL(divergence.sum) }}</span>; contas:
          <template v-for="(account, position) in divergence.accounts" :key="account.accountId">
            <template v-if="position > 0">, </template>
            <RouterLink
              v-if="account.customerId !== null"
              :to="{ name: 'customer-account', params: { workspaceId, customerId: account.customerId } }"
              data-testid="divergence-customer"
            >{{ who(account.customerId) }}</RouterLink>
            <template v-else>conta técnica</template>
          </template>
        </span>
      </template>
      <template v-else>
        <span> — total <span data-testid="divergence-total">{{ formatSignedBRL(divergence.total) }}</span></span>
      </template>
    </li>
  </ul>
</template>
