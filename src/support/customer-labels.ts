/**
 * E-mails dos clientes vistos na lista da turma, só em memória: a resposta da conta não traz o e-mail.
 * Some ao recarregar a página; nunca vai para URL, histórico ou armazenamento.
 */
const labels = new Map<string, string>();

const key = (workspaceId: string, customerId: string): string => `${workspaceId}/${customerId}`;

export function rememberCustomer(workspaceId: string, customerId: string, email: string): void {
  labels.set(key(workspaceId, customerId), email);
}

export function customerLabel(workspaceId: string, customerId: string): string | null {
  return labels.get(key(workspaceId, customerId)) ?? null;
}

/** Ao sair, nada de outra sessão fica na memória da aba. */
export function forgetCustomers(): void {
  labels.clear();
}
