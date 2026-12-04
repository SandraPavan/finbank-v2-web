<script setup lang="ts">
import { useRouter } from 'vue-router';
import { type AppNotification, FIRST_PAGE } from '../api/api';
import { useSession } from '../session/session';
import { when } from '../support/dates';
import { useNotificationCounter } from '../support/notifications';
import { usePages } from '../support/pages';
import { notificationText } from '../support/pix-automatic';
import { TEXTS } from '../texts';
import ProblemMessage from './ProblemMessage.vue';

/** Uma página por vez, do cursor da API; recomeça com outro `key`. */
const props = defineProps<{ unreadOnly: boolean }>();
const session = useSession();
const router = useRouter();
const counter = useNotificationCounter();
const { items, more, loaded, problem, busy, loadMore } = usePages<AppNotification, string>((cursor) => session.api.notifications(cursor, props.unreadOnly), FIRST_PAGE);

/** Abrir marca como lida e leva à autorização; sem a marcação, navega mesmo assim. */
async function open(notification: AppNotification): Promise<void> {
  if (notification.readAt === null) {
    try {
      await session.api.readNotification(notification.notificationId);
      void counter.refresh();
    } catch {
      // A leitura é só um aviso: a navegação segue.
    }
  }
  await router.push({ name: 'pix-automatic-detail', params: { authorizationId: notification.authorizationId } });
}
</script>

<template>
  <div>
    <ProblemMessage :problem="problem" />
    <p v-if="loaded && items.length === 0" data-testid="notifications-empty">{{ unreadOnly ? TEXTS.notificationsUnreadEmpty : TEXTS.notificationsEmpty }}</p>
    <ul v-if="items.length > 0" class="plain-list" data-testid="notifications">
      <li v-for="item in items" :key="item.notificationId" data-testid="notification" :class="{ unread: item.readAt === null }">
        <span data-testid="notification-text">{{ notificationText(item) }}</span>
        <span class="hint"> {{ when(item.createdAt) }}<template v-if="item.readAt === null"> · <span data-testid="notification-unread">não lida</span></template></span>
        <button type="button" class="secondary" data-testid="notification-open" @click="open(item)">Ver autorização</button>
      </li>
    </ul>
    <button v-if="more" type="button" class="secondary" data-testid="load-more" :aria-disabled="busy" @click="loadMore">Carregar mais</button>
  </div>
</template>
