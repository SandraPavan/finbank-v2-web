<script setup lang="ts">
import { computed } from 'vue';
import { useNotificationCounter } from '../support/notifications';
import { TEXTS } from '../texts';

/** Indicador de não lidas (P6): só aviso, anunciado sem interromper; a lista vem sempre da API. */
const counter = useNotificationCounter();
const unread = computed(() => counter.unread.value ?? 0);
const label = computed(() => TEXTS.unreadBadge(unread.value));
</script>

<template>
  <!-- Nome acessível vindo do texto (visível e complemento só para leitor de tela), sem aria-label: contém o rótulo visível. -->
  <RouterLink :to="{ name: 'notifications' }" data-testid="nav-notifications">
    Notificações<template v-if="unread > 0">{{ ' ' }}<span class="badge" data-testid="unread-count">{{ unread }}</span><span class="sr-only">{{ unread === 1 ? ' não lida' : ' não lidas' }}</span></template>
  </RouterLink>
  <span class="sr-only" aria-live="polite" data-testid="unread-announcement">{{ counter.unread.value === null ? '' : label }}</span>
</template>
