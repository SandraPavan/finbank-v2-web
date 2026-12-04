import { type InjectionKey, inject, readonly, ref, watch } from 'vue';
import type { Session } from '../session/session';

/** Referência inicial do PRD v0.9.3 §22.3 (P6). */
export const NOTIFICATION_POLL_MS = 30_000;

/**
 * Contagem de não lidas do cliente, consultada por polling (P6). Um único agendador por aplicação: começa quando a
 * sessão fica ativa como cliente e para em qualquer saída (logout, sessão expirada, outra identidade). Com a aba oculta,
 * não consulta; ao voltar, consulta na hora. Falha mantém o último valor, sem mensagem: a contagem é só um aviso, nunca
 * fonte de verdade.
 */
export class NotificationCounter {
  private readonly writable = ref<number | null>(null);
  readonly unread = readonly(this.writable);
  private timer: ReturnType<typeof setInterval> | null = null;
  private inFlight = false;
  /** Muda a cada início e parada: resposta de uma sessão anterior é descartada. */
  private generation = 0;
  private readonly onVisibility = (): void => {
    if (document.visibilityState === 'visible') {
      void this.refresh();
    }
  };

  constructor(private readonly session: Session) {
    watch(
      () => session.state.status === 'active' && session.state.profile === 'CUSTOMER',
      (customer) => (customer ? this.start() : this.stop()),
      { immediate: true },
    );
  }

  /** Consulta agora (também depois de marcar como lida). */
  async refresh(): Promise<void> {
    if (this.timer === null || this.inFlight || document.visibilityState === 'hidden') {
      return;
    }
    this.inFlight = true;
    const generation = this.generation;
    try {
      const unread = await this.session.api.unreadNotifications();
      if (generation === this.generation) {
        this.writable.value = unread;
      }
    } catch {
      // Mantém o último valor; erros de sessão são tratados pelas telas.
    } finally {
      this.inFlight = false;
    }
  }

  private start(): void {
    if (this.timer !== null) {
      return;
    }
    this.generation += 1;
    this.timer = setInterval(() => void this.refresh(), NOTIFICATION_POLL_MS);
    document.addEventListener('visibilitychange', this.onVisibility);
    void this.refresh();
  }

  private stop(): void {
    this.generation += 1;
    if (this.timer !== null) {
      clearInterval(this.timer);
      this.timer = null;
    }
    document.removeEventListener('visibilitychange', this.onVisibility);
    this.writable.value = null;
  }
}

export const NOTIFICATIONS: InjectionKey<NotificationCounter> = Symbol('notifications');

export function useNotificationCounter(): NotificationCounter {
  const counter = inject(NOTIFICATIONS);
  if (counter === undefined) {
    throw new Error('contador de notificações não fornecido');
  }
  return counter;
}
