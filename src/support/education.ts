import type { EducationalConfig, EducationalMode, EducationalPreset } from '../api/api';

export const MODE_LABELS: Readonly<Record<EducationalMode, string>> = { STUDENT: 'Estudante', CONTROLLED: 'Controlado' };

export const ENVIRONMENT_LABELS: Readonly<Record<EducationalConfig['environment'], string>> = {
  ISOLATED: 'Isolado (instância de uma pessoa)',
  SHARED: 'Compartilhado',
};

export const PRESET_LABELS: Readonly<Record<EducationalPreset, string>> = {
  NONE: 'Padrão, sem defeitos',
  ALL: 'Todos os permitidos neste ambiente',
  LAB: 'Laboratório por código',
};

/** Opções do formulário: o modo e o preset que cada uma envia. */
export type EducationOption = 'NONE' | 'LAB' | 'ALL' | 'CONTROLLED';

export function optionOf(config: EducationalConfig): EducationOption {
  return config.mode === 'CONTROLLED' ? 'CONTROLLED' : (config.preset ?? 'NONE');
}

const LAB_CODE = /^[A-Z0-9-]{8,32}$/;

/** Sem espaços nas pontas e em maiúsculas; null se o formato não serve. Nunca registra o valor. */
export function normalizeLabCode(raw: string): string | null {
  const code = raw.trim().toUpperCase();
  return LAB_CODE.test(code) ? code : null;
}
