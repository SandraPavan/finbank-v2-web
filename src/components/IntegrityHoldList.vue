<script setup lang="ts">
import { FIRST_PAGE, type IntegrityHold, type Page } from '../api/api';
import { customerLabel } from '../support/customer-labels';
import { when } from '../support/dates';
import { DIVERGENCE_LABELS, scopeLabel } from '../support/integrity';
import { usePages } from '../support/pages';
import { TEXTS } from '../texts';
import ProblemMessage from './ProblemMessage.vue';

/** Bloqueios de integridade, do mais recente para trás; somente leitura. Recomeça com outro `key`. */
const props = defineProps<{ workspaceId: string; fetchPage: (cursor: string) => Promise<Page<IntegrityHold, string>> }>();
const { items, more, loaded, problem, busy, loadMore } = usePages((cursor: string) => props.fetchPage(cursor), FIRST_PAGE);
const who = (customerId: string): string => customerLabel(props.workspaceId, customerId) ?? 'Conta do cliente';
</script>

<template>
  <div>
    <ProblemMessage :problem="problem" />
    <p v-if="loaded && items.length === 0" data-testid="holds-empty">{{ TEXTS.integrityHoldsEmpty }}</p>
    <table v-if="items.length > 0" data-testid="holds">
      <caption class="sr-only">Bloqueios de integridade, do mais recente para o mais antigo</caption>
      <thead>
        <tr><th scope="col">Escopo</th><th scope="col">Motivo</th><th scope="col">Criado em</th><th scope="col">Situação</th></tr>
      </thead>
      <tbody>
        <tr v-for="hold in items" :key="hold.holdId" data-testid="hold" :data-status="hold.status">
          <th scope="row" data-testid="hold-scope">
            {{ scopeLabel(hold) }}<template v-if="hold.customerId !== null">:
              <RouterLink :to="{ name: 'customer-account', params: { workspaceId, customerId: hold.customerId } }" data-testid="hold-customer">{{ who(hold.customerId) }}</RouterLink>
            </template>
          </th>
          <td data-testid="hold-reason">{{ DIVERGENCE_LABELS[hold.reason] }}</td>
          <td>{{ when(hold.createdAt) }}</td>
          <td data-testid="hold-status">
            <template v-if="hold.status === 'ACTIVE'">Ativo</template>
            <template v-else>Liberado em {{ when(hold.releasedAt ?? hold.createdAt) }} pelo operador: <span data-testid="hold-justification">{{ hold.releaseJustification }}</span></template>
          </td>
        </tr>
      </tbody>
    </table>
    <button v-if="more" type="button" class="secondary" data-testid="holds-more" :aria-disabled="busy" @click="loadMore">Carregar mais</button>
  </div>
</template>
