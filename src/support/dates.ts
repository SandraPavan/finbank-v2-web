/** Data e hora em pt-BR, no fuso do navegador. */
export const when = (iso: string): string => new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' }).format(new Date(iso));
