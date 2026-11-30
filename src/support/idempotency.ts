/** Chave de uma intenção de escrita: 16 bytes aleatórios em base64url (22 caracteres), no formato do contrato. */
export function newIdempotencyKey(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
