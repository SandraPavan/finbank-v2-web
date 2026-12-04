import { createRouter, type Router, type RouteLocationNormalized, type RouteRecordRaw, type RouterHistory } from 'vue-router';
import type { Profile } from './api/api';
import { homeOf } from './support/home';
import type { Session } from './session/session';
import { TEXTS } from './texts';
import ChangePasswordView from './views/ChangePasswordView.vue';
import CustomerAccountView from './views/CustomerAccountView.vue';
import CustomerAreaView from './views/CustomerAreaView.vue';
import CustomerLoginView from './views/CustomerLoginView.vue';
import CustomersView from './views/CustomersView.vue';
import FacilitatorLoginView from './views/FacilitatorLoginView.vue';
import HomeView from './views/HomeView.vue';
import MessageView from './views/MessageView.vue';
import OnboardingRequestsView from './views/OnboardingRequestsView.vue';
import OnboardingStatusView from './views/OnboardingStatusView.vue';
import NotificationsView from './views/NotificationsView.vue';
import OnboardingView from './views/OnboardingView.vue';
import PixAutomaticDetailView from './views/PixAutomaticDetailView.vue';
import PixAutomaticListView from './views/PixAutomaticListView.vue';
import PixAutomaticRequestView from './views/PixAutomaticRequestView.vue';
import PixHistoryView from './views/PixHistoryView.vue';
import PixKeysView from './views/PixKeysView.vue';
import PixPaymentView from './views/PixPaymentView.vue';
import PixReceiveView from './views/PixReceiveView.vue';
import PixCodePaymentView from './views/PixCodePaymentView.vue';
import PixReceiptView from './views/PixReceiptView.vue';
import RecoveryView from './views/RecoveryView.vue';
import WorkspaceLayout from './views/WorkspaceLayout.vue';
import WorkspacePreparationView from './views/WorkspacePreparationView.vue';
import WorkspaceEducationView from './views/WorkspaceEducationView.vue';
import WorkspacePixAutomaticView from './views/WorkspacePixAutomaticView.vue';
import WorkspaceIntegrityView from './views/WorkspaceIntegrityView.vue';
import WorkspaceSettingsView from './views/WorkspaceSettingsView.vue';
import WorkspacesView from './views/WorkspacesView.vue';

declare module 'vue-router' {
  interface RouteMeta {
    title: string;
    /** Perfil exigido; 'ANY' para qualquer sessão normal; ausente para pública. */
    access?: Profile | 'ANY' | 'RESTRICTED';
  }
}

export const ROUTES: RouteRecordRaw[] = [
  { path: '/', name: 'home', component: HomeView, meta: { title: 'Entrar no FinBank V2' } },
  { path: '/t/:alias', name: 'customer-login', component: CustomerLoginView, props: true, meta: { title: 'Entrar' } },
  { path: '/t/:alias/abrir-conta', name: 'customer-onboarding', component: OnboardingView, props: true, meta: { title: 'Abrir conta' } },
  { path: '/t/:alias/solicitacao', name: 'onboarding-status', component: OnboardingStatusView, props: true, meta: { title: 'Acompanhar solicitação' } },
  { path: '/facilitador', name: 'facilitator-login', component: FacilitatorLoginView, meta: { title: 'Entrar como facilitador' } },
  { path: '/inicio', name: 'customer-area', component: CustomerAreaView, meta: { title: 'Sua conta', access: 'CUSTOMER' } },
  { path: '/inicio/chaves', name: 'pix-keys', component: PixKeysView, meta: { title: 'Chaves PIX', access: 'CUSTOMER' } },
  { path: '/inicio/pix', name: 'pix-payment', component: PixPaymentView, meta: { title: 'Fazer PIX', access: 'CUSTOMER' } },
  { path: '/inicio/pix/receber', name: 'pix-receive', component: PixReceiveView, meta: { title: 'Receber com código', access: 'CUSTOMER' } },
  { path: '/inicio/pix/codigo', name: 'pix-code-payment', component: PixCodePaymentView, meta: { title: 'Pagar com código', access: 'CUSTOMER' } },
  { path: '/inicio/pix/historico', name: 'pix-history', component: PixHistoryView, meta: { title: 'Histórico PIX', access: 'CUSTOMER' } },
  { path: '/inicio/pix/automatico', name: 'pix-automatic', component: PixAutomaticListView, meta: { title: 'PIX Automático', access: 'CUSTOMER' } },
  { path: '/inicio/pix/automatico/nova', name: 'pix-automatic-new', component: PixAutomaticRequestView, meta: { title: 'Pedir autorização de PIX Automático', access: 'CUSTOMER' } },
  { path: '/inicio/pix/automatico/:authorizationId', name: 'pix-automatic-detail', component: PixAutomaticDetailView, props: true, meta: { title: 'Autorização de PIX Automático', access: 'CUSTOMER' } },
  { path: '/inicio/notificacoes', name: 'notifications', component: NotificationsView, meta: { title: 'Notificações', access: 'CUSTOMER' } },
  { path: '/inicio/pix/:paymentId', name: 'pix-receipt', component: PixReceiptView, props: true, meta: { title: 'Comprovante de PIX', access: 'CUSTOMER' } },
  { path: '/facilitador/workspaces/nova', name: 'workspace-preparation', component: WorkspacePreparationView, meta: { title: 'Preparar nova turma', access: 'FACILITATOR' } },
  { path: '/facilitador/workspaces', name: 'workspaces', component: WorkspacesView, meta: { title: 'Workspaces', access: 'FACILITATOR' } },
  {
    path: '/facilitador/workspaces/:workspaceId', component: WorkspaceLayout, props: true,
    meta: { title: 'Turma', access: 'FACILITATOR' },
    children: [
      { path: '', name: 'customers', component: CustomersView, props: true, meta: { title: 'Clientes' } },
      { path: 'clientes/:customerId', name: 'customer-account', component: CustomerAccountView, props: true, meta: { title: 'Conta do cliente' } },
      { path: 'solicitacoes', name: 'onboarding-requests', component: OnboardingRequestsView, props: true, meta: { title: 'Solicitações' } },
      { path: 'configuracoes', name: 'workspace-settings', component: WorkspaceSettingsView, props: true, meta: { title: 'Configurações da turma' } },
      { path: 'integridade', name: 'workspace-integrity', component: WorkspaceIntegrityView, props: true, meta: { title: 'Integridade da turma' } },
      { path: 'modo-educacional', name: 'workspace-education', component: WorkspaceEducationView, props: true, meta: { title: 'Modo educacional' } },
      { path: 'pix-automatico', name: 'workspace-pix-automatic', component: WorkspacePixAutomaticView, props: true, meta: { title: 'PIX Automático da turma' } },
    ],
  },
  { path: '/senha', name: 'change-password', component: ChangePasswordView, meta: { title: 'Trocar senha', access: 'ANY' } },
  { path: '/recuperar', name: 'recovery', component: RecoveryView, meta: { title: 'Defina uma nova senha', access: 'RESTRICTED' } },
  { path: '/:rest(.*)*', name: 'not-found', component: MessageView, props: { title: 'Não encontrado', message: TEXTS.notFound }, meta: { title: 'Não encontrado' } },
];

export function createAppRouter(history: RouterHistory, session: Session): { router: Router; takeReturn: (profile: Profile) => { path: string } | { name: string } } {
  const router = createRouter({ history, routes: ROUTES });
  // Só em memória e só rotas próprias: nada vindo da URL vira destino.
  let wanted: RouteLocationNormalized | null = null;

  router.beforeEach(async (to) => {
    const { access } = to.meta;
    try {
      await session.load();
    } catch {
      // Sem resposta da API: a tela protegida mostra a indisponibilidade.
      return true;
    }
    const { status, profile } = session.state;
    if (status === 'restricted') {
      return to.name === 'recovery' ? true : { name: 'recovery', replace: true };
    }
    if (access === undefined) {
      return true;
    }
    if (status !== 'active') {
      wanted = access === 'RESTRICTED' ? null : to;
      if (session.state.notice === null) {
        session.note(TEXTS.sessionRequired);
      }
      return { name: access === 'FACILITATOR' ? 'facilitator-login' : 'home', replace: true };
    }
    if (access === 'RESTRICTED' && profile !== null) {
      return { ...homeOf(profile), replace: true };
    }
    return true;
  });

  router.afterEach((to) => {
    document.title = `${to.meta.title} — ${TEXTS.product}`;
  });

  return {
    router,
    takeReturn(profile) {
      const target = wanted;
      wanted = null;
      const access = target?.meta.access;
      return target !== null && (access === profile || access === 'ANY') ? { path: target.path } : homeOf(profile);
    },
  };
}
