<script setup lang="ts">
import { ref, shallowRef } from 'vue';
import { AUTHORIZATION_STATUSES, type AuthorizationFilter, type AuthorizationRole, type AuthorizationStatus } from '../api/api';
import AuthorizationList from '../components/AuthorizationList.vue';
import { AUTHORIZATION_STATUS_LABELS } from '../support/pix-automatic';
import { TEXTS } from '../texts';

/** Autorizações do cliente (P1): filtros enviados à API; cada filtro recomeça a lista. */
const role = ref<AuthorizationRole | ''>('');
const status = ref<AuthorizationStatus | ''>('');
const filter = shallowRef<AuthorizationFilter>({ role: '', status: '' });
const round = ref(0);

function apply(): void {
  filter.value = { role: role.value, status: status.value };
  round.value += 1;
}
</script>

<template>
  <h1 tabindex="-1">PIX Automático</h1>
  <p>
    <RouterLink :to="{ name: 'customer-area' }" data-testid="back-to-account">Voltar para sua conta</RouterLink>
    · <RouterLink :to="{ name: 'notifications' }" data-testid="notifications-link">Notificações</RouterLink>
  </p>
  <p>{{ TEXTS.autoIntro }}</p>
  <p><RouterLink :to="{ name: 'pix-automatic-new' }" data-testid="pix-automatic-new-link">Pedir autorização a um pagador</RouterLink></p>
  <form class="period-filter" data-testid="authorization-filter" novalidate @submit.prevent="apply">
    <div class="field">
      <label for="auto-role">Papel</label>
      <select id="auto-role" v-model="role" data-testid="field-auto-role">
        <option value="">Todos</option>
        <option value="RECEIVER">Você recebe</option>
        <option value="PAYER">Você paga</option>
      </select>
    </div>
    <div class="field">
      <label for="auto-status">Situação</label>
      <select id="auto-status" v-model="status" data-testid="field-auto-status">
        <option value="">Todas</option>
        <option v-for="option in AUTHORIZATION_STATUSES" :key="option" :value="option">{{ AUTHORIZATION_STATUS_LABELS[option] }}</option>
      </select>
    </div>
    <div class="actions"><button type="submit" class="secondary" data-testid="authorization-filter-apply">Filtrar</button></div>
  </form>
  <AuthorizationList :key="round" :filter="filter" />
</template>
