<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, shallowRef, watch } from 'vue';
import { type OwnAccount, PIX_KEY_TYPES, type PixKey, type PixKeyType } from '../api/api';
import { ApiError } from '../api/http';
import ModalDialog from '../components/ModalDialog.vue';
import PixKeyList from '../components/PixKeyList.vue';
import ProblemMessage from '../components/ProblemMessage.vue';
import { useSession } from '../session/session';
import { newIdempotencyKey } from '../support/idempotency';
import { formatPixKey, MAX_PIX_KEYS, PIX_KEY_LABELS, takenTypes } from '../support/pix-key';
import { type Problem, useProblemHandler } from '../support/problems';
import { TEXTS } from '../texts';

const session = useSession();
const problemHandler = useProblemHandler();

const account = shallowRef<OwnAccount | null>(null);
const keys = shallowRef<readonly PixKey[] | null>(null);
const missing = ref(false);
const loadProblem = ref<Problem | null>(null);
const actionProblem = ref<Problem | null>(null);
const notice = ref<string | null>(null);
const chosen = ref<PixKeyType | null>(null);
let alive = true;

/**
 * Chave da intenção de cadastro em curso: repetida em novas tentativas da mesma intenção (falha de rede,
 * indisponibilidade), trocada quando o tipo muda, depois do sucesso e depois de qualquer recusa definitiva.
 */
let createKey: string | null = null;
watch(chosen, () => {
  createKey = null;
});

type Pending = { readonly kind: 'create'; readonly type: PixKeyType } | { readonly kind: 'delete'; readonly key: PixKey };
const pending = shallowRef<Pending | null>(null);
const working = ref(false);

const taken = computed(() => takenTypes(keys.value ?? []));
const full = computed(() => (keys.value ?? []).length >= MAX_PIX_KEYS);
const blocked = computed(() => account.value?.status === 'BLOCKED');
const codeOf = (error: unknown): string | null => (error instanceof ApiError ? error.code : null);

async function loadKeys(): Promise<void> {
  try {
    const found = await session.api.pixKeys();
    if (alive) {
      keys.value = found;
      if (chosen.value !== null && takenTypes(found).has(chosen.value)) {
        chosen.value = null;
      }
    }
  } catch (error) {
    if (alive) {
      loadProblem.value = await problemHandler(error);
    }
  }
}

async function loadAccount(): Promise<void> {
  try {
    const found = await session.api.ownAccount();
    if (alive) {
      account.value = found;
    }
  } catch (error) {
    if (!alive) {
      return;
    }
    if (codeOf(error) === 'RESOURCE_NOT_FOUND') {
      missing.value = true;
      return;
    }
    loadProblem.value = await problemHandler(error);
  }
}

onMounted(async () => {
  await loadAccount();
  if (alive && account.value !== null) {
    await loadKeys();
  }
});
onUnmounted(() => {
  alive = false;
});

function askCreate(): void {
  actionProblem.value = null;
  notice.value = null;
  if (chosen.value !== null) {
    pending.value = { kind: 'create', type: chosen.value };
  }
}

function askDelete(key: PixKey): void {
  actionProblem.value = null;
  notice.value = null;
  pending.value = { kind: 'delete', key };
}

async function create(type: PixKeyType): Promise<void> {
  createKey ??= newIdempotencyKey();
  try {
    const result = await session.api.createPixKey(type, createKey);
    if (!alive) {
      return;
    }
    pending.value = null;
    createKey = null;
    chosen.value = null;
    notice.value = result.replayed ? TEXTS.pixKeyReplayed : `Chave ${PIX_KEY_LABELS[type]} cadastrada: ${formatPixKey(type, result.key.value)}.`;
    await loadKeys();
  } catch (error) {
    pending.value = null;
    if (!alive) {
      return;
    }
    const code = codeOf(error);
    // Só falta de resposta repete a mesma intenção; qualquer recusa da API encerra a intenção.
    if (code !== 'TEMPORARY_UNAVAILABLE') {
      createKey = null;
    }
    actionProblem.value = await problemHandler(error, {
      PIX_KEY_DATA_UNAVAILABLE: TEXTS.pixKeyUnavailable(type === 'PHONE' ? 'celular' : PIX_KEY_LABELS[type]),
      PIX_KEY_LIMIT_EXCEEDED: TEXTS.pixKeyLimit,
      PIX_KEY_ALREADY_REGISTERED: TEXTS.pixKeyTaken,
      ACCOUNT_BLOCKED: TEXTS.pixKeyBlocked,
      IDEMPOTENCY_CONFLICT: TEXTS.creditConflict,
      WORKSPACE_ARCHIVED: TEXTS.workspaceArchived,
    });
    if (code === 'ACCOUNT_BLOCKED' || code === 'PIX_KEY_LIMIT_EXCEEDED' || code === 'PIX_KEY_ALREADY_REGISTERED') {
      await Promise.all([loadAccount(), loadKeys()]);
    }
  }
}

async function remove(key: PixKey): Promise<void> {
  try {
    await session.api.deletePixKey(key.id);
    if (!alive) {
      return;
    }
    pending.value = null;
    notice.value = TEXTS.pixKeyDeleted;
    await loadKeys();
  } catch (error) {
    pending.value = null;
    if (!alive) {
      return;
    }
    actionProblem.value = await problemHandler(error, { RESOURCE_NOT_FOUND: TEXTS.pixKeyGone, WORKSPACE_ARCHIVED: TEXTS.workspaceArchived });
    if (codeOf(error) === 'RESOURCE_NOT_FOUND') {
      await loadKeys();
    }
  }
}

async function confirm(): Promise<void> {
  const request = pending.value;
  if (working.value || request === null) {
    return;
  }
  working.value = true;
  try {
    await (request.kind === 'create' ? create(request.type) : remove(request.key));
  } finally {
    working.value = false;
  }
}

function close(): void {
  if (!working.value) {
    pending.value = null;
  }
}

const question = computed(() => {
  const request = pending.value;
  if (request === null) {
    return '';
  }
  if (request.kind === 'delete') {
    return `Excluir a chave ${PIX_KEY_LABELS[request.key.type]} ${formatPixKey(request.key.type, request.key.value)}? Ela deixará de receber transferências.`;
  }
  return request.type === 'RANDOM'
    ? 'Cadastrar uma chave aleatória? O valor será gerado pelo banco.'
    : `Cadastrar uma chave ${PIX_KEY_LABELS[request.type]}? O valor vem do seu cadastro.`;
});
</script>

<template>
  <h1 tabindex="-1">Chaves PIX</h1>
  <p><RouterLink :to="{ name: 'customer-area' }" data-testid="back-to-account">Voltar para sua conta</RouterLink></p>
  <ProblemMessage :problem="loadProblem" />
  <p v-if="missing" data-testid="no-account">{{ TEXTS.noAccount }}</p>

  <template v-if="account !== null && keys !== null">
    <p v-if="blocked" class="problem" role="status" data-testid="pix-keys-blocked">{{ TEXTS.pixKeyBlocked }}</p>
    <p role="status" data-testid="pix-key-notice">{{ notice ?? '' }}</p>
    <ProblemMessage :problem="actionProblem" />

    <section aria-labelledby="keys-heading">
      <h2 id="keys-heading">Suas chaves</h2>
      <p data-testid="pix-key-count">{{ TEXTS.pixKeyCount(keys.length) }}</p>
      <p v-if="keys.length === 0" data-testid="pix-keys-empty">{{ TEXTS.pixKeysEmpty }}</p>
      <PixKeyList v-else :keys="keys">
        <template #action="{ pixKey }">
          <button
            type="button"
            class="secondary"
            data-testid="pix-key-delete"
            :aria-label="`Excluir chave ${PIX_KEY_LABELS[pixKey.type]}`"
            :aria-disabled="working"
            @click="askDelete(pixKey)"
          >Excluir</button>
        </template>
      </PixKeyList>
    </section>

    <section v-if="!blocked" aria-labelledby="create-heading">
      <h2 id="create-heading">Cadastrar chave</h2>
      <p v-if="full" data-testid="pix-keys-full">{{ TEXTS.pixKeysFull }}</p>
      <form v-else data-testid="pix-key-form" novalidate @submit.prevent="askCreate">
        <fieldset>
          <legend>Tipo de chave</legend>
          <p class="hint" id="pix-key-hint">{{ TEXTS.pixKeysHint }}</p>
          <label v-for="type in PIX_KEY_TYPES" :key="type" class="option">
            <input
              v-model="chosen"
              type="radio"
              name="pix-key-type"
              :value="type"
              :disabled="taken.has(type)"
              aria-describedby="pix-key-hint"
              :data-testid="`pix-key-type-${type}`"
            />
            {{ PIX_KEY_LABELS[type] }}<template v-if="taken.has(type)"> ({{ PIX_KEY_LABELS[type] }} já cadastrado)</template>
          </label>
        </fieldset>
        <button type="submit" data-testid="pix-key-create" :aria-disabled="chosen === null || working">Cadastrar chave</button>
      </form>
    </section>
  </template>

  <ModalDialog v-if="pending !== null" title="Confirmar" :busy="working" @close="close">
    <p data-testid="confirm-question">{{ question }}</p>
    <div class="actions">
      <button type="button" data-testid="confirm" :aria-disabled="working" @click="confirm">Confirmar</button>
      <button type="button" class="secondary" data-testid="cancel" :aria-disabled="working" @click="close">Cancelar</button>
    </div>
  </ModalDialog>
</template>
