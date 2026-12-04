<script setup lang="ts">
import { type AuthorizationFilter, FIRST_PAGE, type PixAutomaticAuthorization } from '../api/api';
import { useSession } from '../session/session';
import { formatBRL } from '../support/money';
import { usePages } from '../support/pages';
import { AUTHORIZATION_STATUS_LABELS, ROLE_LABELS } from '../support/pix-automatic';
import { TEXTS } from '../texts';
import ProblemMessage from './ProblemMessage.vue';

/** Autorizações do cliente para um filtro; recomeça com outro `key`. Papel e estado vêm sempre da API. */
const props = defineProps<{ filter: AuthorizationFilter }>();
const session = useSession();
const { items, more, loaded, problem, busy, loadMore } = usePages<PixAutomaticAuthorization, string>(
  (cursor) => session.api.pixAutomaticAuthorizations(cursor, props.filter),
  FIRST_PAGE,
);
const filtered = props.filter.role !== '' || props.filter.status !== '';
const limitOf = (a: PixAutomaticAuthorization): string => formatBRL(a.approvedLimit ?? a.suggestedLimit);
</script>

<template>
  <div>
    <ProblemMessage :problem="problem" />
    <p v-if="loaded && items.length === 0" data-testid="authorizations-empty">{{ filtered ? TEXTS.autoFiltered : TEXTS.autoEmpty }}</p>
    <table v-if="items.length > 0" data-testid="authorizations">
      <caption class="sr-only">Autorizações de PIX Automático, da mais recente para a mais antiga</caption>
      <thead>
        <tr>
          <th scope="col">Descrição</th><th scope="col">Papel</th><th scope="col">Outra parte</th><th scope="col">Situação</th>
          <th scope="col" class="amount">Valor padrão</th><th scope="col" class="amount">Limite</th><th scope="col"><span class="sr-only">Ações</span></th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="item in items" :key="item.authorizationId" data-testid="authorization">
          <th scope="row" data-testid="authorization-description">{{ item.description }}</th>
          <td data-testid="authorization-role">{{ ROLE_LABELS[item.role] }}</td>
          <td data-testid="authorization-counterpart">{{ item.counterpart.name }}</td>
          <td data-testid="authorization-status">{{ AUTHORIZATION_STATUS_LABELS[item.status] }}</td>
          <td class="amount">{{ formatBRL(item.defaultAmount) }}</td>
          <td class="amount" data-testid="authorization-limit">{{ limitOf(item) }}<span v-if="item.approvedLimit === null" class="hint"> (sugerido)</span></td>
          <td>
            <RouterLink
              :to="{ name: 'pix-automatic-detail', params: { authorizationId: item.authorizationId } }"
              data-testid="authorization-details"
              :aria-label="`Detalhes da autorização ${item.description}`"
            >Detalhes</RouterLink>
          </td>
        </tr>
      </tbody>
    </table>
    <button v-if="more" type="button" class="secondary" data-testid="load-more" :aria-disabled="busy" @click="loadMore">Carregar mais</button>
  </div>
</template>
