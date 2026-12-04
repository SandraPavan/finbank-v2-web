<script setup lang="ts">
import { nextTick, onUnmounted, ref } from 'vue';
import NotificationList from '../components/NotificationList.vue';
import ProblemMessage from '../components/ProblemMessage.vue';
import { useSession } from '../session/session';
import { useNotificationCounter } from '../support/notifications';
import { type Problem, useProblemHandler } from '../support/problems';
import { TEXTS } from '../texts';

/** Notificações do próprio cliente (P5, P6): lista da API, filtro de não lidas e "marcar todas" explícito. */
const session = useSession();
const counter = useNotificationCounter();
const handle = useProblemHandler();
const unreadOnly = ref(false);
const round = ref(0);
const working = ref(false);
const done = ref<string | null>(null);
const problem = ref<Problem | null>(null);
const status = ref<HTMLElement | null>(null);
let alive = true;
onUnmounted(() => {
  alive = false;
});

function reload(): void {
  round.value += 1;
}

async function readAll(): Promise<void> {
  if (working.value) {
    return;
  }
  working.value = true;
  done.value = null;
  problem.value = null;
  try {
    const updated = await session.api.readAllNotifications();
    if (!alive) {
      return;
    }
    done.value = TEXTS.notificationsAllRead(updated);
    reload();
    void counter.refresh();
    await nextTick();
    status.value?.focus();
  } catch (error) {
    if (alive) {
      problem.value = await handle(error);
    }
  } finally {
    working.value = false;
  }
}
</script>

<template>
  <h1 tabindex="-1">Notificações</h1>
  <p>
    <RouterLink :to="{ name: 'customer-area' }" data-testid="back-to-account">Voltar para sua conta</RouterLink>
    · <RouterLink :to="{ name: 'pix-automatic' }" data-testid="pix-automatic-link">PIX Automático</RouterLink>
  </p>
  <div class="actions">
    <label class="option">
      <input v-model="unreadOnly" type="checkbox" data-testid="field-unread-only" @change="reload" />
      Só não lidas
    </label>
    <button type="button" class="secondary" data-testid="read-all" :aria-disabled="working" @click="readAll">Marcar todas como lidas</button>
  </div>
  <p v-if="done !== null" ref="status" class="notice" role="status" tabindex="-1" data-testid="read-all-result">{{ done }}</p>
  <ProblemMessage :problem="problem" />
  <NotificationList :key="`${round}-${unreadOnly}`" :unread-only="unreadOnly" />
</template>
