<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, shallowRef } from 'vue';
import type { EducationalChoice, EducationalConfig } from '../api/api';
import { ApiError } from '../api/http';
import ModalDialog from '../components/ModalDialog.vue';
import ProblemMessage from '../components/ProblemMessage.vue';
import TextField from '../components/TextField.vue';
import { useSession } from '../session/session';
import { ENVIRONMENT_LABELS, type EducationOption, MODE_LABELS, normalizeLabCode, optionOf, PRESET_LABELS } from '../support/education';
import { type Problem, useProblemHandler } from '../support/problems';
import { useWorkspace } from '../support/workspace';
import { TEXTS } from '../texts';

const props = defineProps<{ workspaceId: string }>();
const session = useSession();
const problemHandler = useProblemHandler();
/** Na área do facilitador, turma arquivada é só consulta. */
const handle = (error: unknown) => problemHandler(error, { WORKSPACE_ARCHIVED: TEXTS.workspaceArchived });
const { workspace } = useWorkspace();
const writable = computed(() => workspace.value?.status === 'ACTIVE');
let alive = true;

const config = shallowRef<EducationalConfig | null>(null);
const option = ref<EducationOption>('NONE');
/** Código de laboratório: só neste campo e no corpo do envio; apagado depois de qualquer resposta. */
const labCode = ref('');
const selected = ref<string[]>([]);
const codeError = ref<string | null>(null);
const problem = ref<Problem | null>(null);
const savedRevision = ref<number | null>(null);
const working = ref(false);
const confirmingAll = ref(false);
const problemBox = ref<HTMLElement | null>(null);
const savedBox = ref<HTMLElement | null>(null);
const codeField = ref<InstanceType<typeof TextField> | null>(null);

function show(found: EducationalConfig): void {
  config.value = found;
  option.value = optionOf(found);
  selected.value = found.mode === 'CONTROLLED' ? [...found.enabledDefectIds] : [];
}

async function load(): Promise<void> {
  const found = await session.api.educationalConfig(props.workspaceId);
  if (alive) {
    show(found);
  }
}

onMounted(async () => {
  try {
    await load();
  } catch (error) {
    if (alive) {
      problem.value = await handle(error);
    }
  }
});
onUnmounted(() => {
  alive = false;
  labCode.value = '';
});

const isCode = (error: unknown, code: string): boolean => error instanceof ApiError && error.code === code;

async function focusProblem(): Promise<void> {
  await nextTick();
  problemBox.value?.focus();
}

async function submit(): Promise<void> {
  if (working.value || config.value === null) {
    return;
  }
  savedRevision.value = null;
  problem.value = null;
  codeError.value = null;
  if (option.value === 'ALL') {
    confirmingAll.value = true;
    return;
  }
  if (option.value === 'LAB') {
    const code = normalizeLabCode(labCode.value);
    if (code === null) {
      codeError.value = labCode.value.trim() === '' ? TEXTS.required : TEXTS.labCodeInvalid;
      await nextTick();
      codeField.value?.focus();
      return;
    }
    await send({ mode: 'STUDENT', preset: { kind: 'LAB', code } });
    return;
  }
  await send(option.value === 'NONE' ? { mode: 'STUDENT', preset: { kind: 'NONE' } } : { mode: 'CONTROLLED', enabledDefectIds: [...selected.value] });
}

async function confirmAll(): Promise<void> {
  // Fecha antes de enviar: o foco volta ao botão e depois segue para o resultado ou o erro.
  confirmingAll.value = false;
  await nextTick();
  await send({ mode: 'STUDENT', preset: { kind: 'ALL' } });
}

function cancelAll(): void {
  if (!working.value) {
    confirmingAll.value = false;
  }
}

async function send(choice: EducationalChoice): Promise<void> {
  const current = config.value;
  if (working.value || current === null) {
    return;
  }
  working.value = true;
  try {
    const saved = await session.api.changeEducationalConfig(props.workspaceId, current.revision, choice);
    if (!alive) {
      return;
    }
    show(saved);
    savedRevision.value = saved.revision;
    await nextTick();
    savedBox.value?.focus();
  } catch (error) {
    if (!alive) {
      return;
    }
    if (isCode(error, 'CONFIGURATION_CONFLICT')) {
      // Sem reenvio: mostra o estado atual para a pessoa decidir de novo.
      problem.value = { message: TEXTS.educationConflict, waitSeconds: null };
      await load().catch(() => undefined);
      await focusProblem();
    } else if (isCode(error, 'EDUCATIONAL_CONFIG_INVALID') && choice.mode === 'STUDENT' && choice.preset.kind === 'LAB') {
      codeError.value = TEXTS.labCodeRefused;
      await nextTick();
      codeField.value?.focus();
    } else {
      problem.value = isCode(error, 'EDUCATIONAL_CONFIG_INVALID') ? { message: TEXTS.educationRefused, waitSeconds: null } : await handle(error);
      await focusProblem();
    }
  } finally {
    labCode.value = '';
    working.value = false;
  }
}
</script>

<template>
  <h1 tabindex="-1">Modo educacional</h1>
  <p>{{ TEXTS.educationIntro }}</p>
  <div ref="problemBox" tabindex="-1"><ProblemMessage :problem="problem" /></div>

  <template v-if="config !== null">
    <section aria-labelledby="education-current-heading" data-testid="education-current">
      <h2 id="education-current-heading">Valendo agora</h2>
      <dl class="credential-data">
        <dt>Modo</dt>
        <dd data-testid="education-mode">{{ MODE_LABELS[config.mode] }}</dd>
        <dt>Ambiente</dt>
        <dd data-testid="education-environment">{{ ENVIRONMENT_LABELS[config.environment] }}</dd>
        <dt>Revisão</dt>
        <dd data-testid="education-revision">{{ config.revision === 0 ? '0 (padrão)' : config.revision }}</dd>
        <template v-if="config.preset !== null">
          <dt>Escolha</dt>
          <dd data-testid="education-preset">{{ PRESET_LABELS[config.preset] }}</dd>
        </template>
        <dt>Defeitos</dt>
        <dd data-testid="education-active">{{ TEXTS.educationActive(config.enabledDefectIds.length) }}</dd>
      </dl>
      <p v-if="config.stale" class="notice" role="status" data-testid="education-stale">{{ TEXTS.educationStale }}</p>
    </section>

    <section v-if="writable" aria-labelledby="education-change-heading" data-testid="education-change">
      <h2 id="education-change-heading">Mudar</h2>
      <div ref="savedBox" tabindex="-1">
        <p v-if="savedRevision !== null" class="notice" role="status" data-testid="education-saved">{{ TEXTS.educationSaved(savedRevision) }}</p>
      </div>
      <form novalidate data-testid="education-form" @submit.prevent="submit">
        <fieldset>
          <legend>O que vale na turma</legend>
          <label class="choice"><input v-model="option" type="radio" name="education" value="NONE" data-testid="education-choice-none" /> {{ PRESET_LABELS.NONE }}</label>
          <label class="choice"><input v-model="option" type="radio" name="education" value="LAB" data-testid="education-choice-lab" /> {{ PRESET_LABELS.LAB }}</label>
          <label class="choice"><input v-model="option" type="radio" name="education" value="ALL" data-testid="education-choice-all" /> {{ PRESET_LABELS.ALL }}</label>
          <label class="choice"><input v-model="option" type="radio" name="education" value="CONTROLLED" data-testid="education-choice-controlled" /> Seleção controlada</label>
        </fieldset>

        <TextField
          v-if="option === 'LAB'"
          id="lab-code"
          ref="codeField"
          v-model="labCode"
          label="Código do laboratório"
          autocomplete="off"
          hint="De 8 a 32 letras, números ou hífen."
          :error="codeError"
        />

        <fieldset v-if="option === 'CONTROLLED'" data-testid="education-defects">
          <legend>Defeitos ativos na seleção</legend>
          <p v-if="config.availableDefectIds.length === 0" data-testid="education-no-defects">{{ TEXTS.educationNoDefects }}</p>
          <label v-for="id in config.availableDefectIds" :key="id" class="choice">
            <input v-model="selected" type="checkbox" :value="id" data-testid="education-defect" />
            <code>{{ id }}</code>
          </label>
        </fieldset>

        <button type="submit" data-testid="education-save" :aria-disabled="working">Gravar</button>
      </form>
    </section>
  </template>

  <ModalDialog v-if="confirmingAll" :title="TEXTS.educationAllTitle" :busy="working" @close="cancelAll">
    <p data-testid="confirm-question">{{ TEXTS.educationAllQuestion }}</p>
    <div class="actions">
      <button type="button" data-testid="confirm" :aria-disabled="working" @click="confirmAll">Ativar todos</button>
      <button type="button" class="secondary" data-testid="cancel" :aria-disabled="working" @click="cancelAll">Cancelar</button>
    </div>
  </ModalDialog>
</template>
