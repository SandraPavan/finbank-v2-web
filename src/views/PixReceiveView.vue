<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, shallowRef, watch } from 'vue';
import type { GeneratedBrCode, OwnAccount, PixKey } from '../api/api';
import { ApiError } from '../api/http';
import ProblemMessage from '../components/ProblemMessage.vue';
import QrImage from '../components/QrImage.vue';
import TextField from '../components/TextField.vue';
import { useSession } from '../session/session';
import { formatBRL, parseAmount } from '../support/money';
import { formatPixKey, PIX_KEY_LABELS } from '../support/pix-key';
import { type Problem, useProblemHandler } from '../support/problems';
import { TEXTS } from '../texts';

/** Código para receber de uma chave própria (D28 a D31): a API gera o payload; a tela só o mostra e desenha. */
const session = useSession();
const problemHandler = useProblemHandler();

const account = shallowRef<OwnAccount | null>(null);
const keys = shallowRef<readonly PixKey[]>([]);
const missing = ref(false);
const loadProblem = ref<Problem | null>(null);

const keyId = ref<string | null>(null);
const amountText = ref('');
const keyError = ref<string | null>(null);
const amountError = ref<string | null>(null);
const amountField = ref<InstanceType<typeof TextField> | null>(null);
const firstKey = ref<HTMLInputElement[]>([]);
const resultHeading = ref<HTMLElement | null>(null);
const codeArea = ref<HTMLTextAreaElement | null>(null);

const generated = shallowRef<GeneratedBrCode | null>(null);
const problem = ref<Problem | null>(null);
const copyState = ref<'COPIED' | 'FAILED' | null>(null);
const working = ref(false);
let alive = true;

const blocked = computed(() => account.value?.status === 'BLOCKED');

// Mudou o pedido: o código mostrado não corresponde mais a ele.
watch([keyId, amountText], () => {
  generated.value = null;
  copyState.value = null;
});

async function loadKeys(): Promise<void> {
  const found = await session.api.pixKeys();
  if (alive) {
    keys.value = found.filter((key) => key.status === 'ACTIVE');
    if (!keys.value.some((key) => key.id === keyId.value)) {
      keyId.value = null;
    }
  }
}

onMounted(async () => {
  try {
    const found = await session.api.ownAccount();
    if (!alive) {
      return;
    }
    account.value = found;
    await loadKeys();
  } catch (error) {
    if (!alive) {
      return;
    }
    if (error instanceof ApiError && error.code === 'RESOURCE_NOT_FOUND') {
      missing.value = true;
      return;
    }
    loadProblem.value = await problemHandler(error);
  }
});
onUnmounted(() => {
  alive = false;
});

async function generate(): Promise<void> {
  if (working.value) {
    return;
  }
  problem.value = null;
  const chosen = keyId.value;
  const typed = amountText.value.trim();
  const amount = typed === '' ? null : parseAmount(typed);
  keyError.value = chosen === null ? TEXTS.brCodeKeyRequired : null;
  amountError.value = typed !== '' && amount === null ? TEXTS.amountInvalid : null;
  if (chosen === null || amountError.value !== null) {
    await nextTick();
    if (chosen === null) {
      firstKey.value[0]?.focus();
    } else {
      amountField.value?.focus();
    }
    return;
  }
  working.value = true;
  try {
    const code = await session.api.generateBrCode(chosen, amount);
    if (!alive) {
      return;
    }
    generated.value = code;
    copyState.value = null;
    await nextTick();
    resultHeading.value?.focus();
  } catch (error) {
    if (!alive) {
      return;
    }
    if (error instanceof ApiError && error.fields.includes('amount')) {
      amountError.value = TEXTS.amountInvalid;
      await nextTick();
      amountField.value?.focus();
      return;
    }
    if (error instanceof ApiError && error.code === 'PIX_KEY_NOT_FOUND') {
      problem.value = { message: TEXTS.brCodeKeyGone, waitSeconds: null };
      await loadKeys().catch(() => undefined);
      return;
    }
    problem.value = await problemHandler(error, {
      ACCOUNT_BLOCKED: TEXTS.brCodeReceiveBlocked,
      BRCODE_KEY_NOT_REPRESENTABLE: TEXTS.brCodeKeyNotRepresentable,
      WORKSPACE_ARCHIVED: TEXTS.workspaceArchived,
    });
  } finally {
    working.value = false;
  }
}

async function copy(): Promise<void> {
  const code = generated.value;
  if (code === null) {
    return;
  }
  try {
    await navigator.clipboard.writeText(code.payload);
    copyState.value = 'COPIED';
  } catch {
    copyState.value = 'FAILED';
    codeArea.value?.focus();
    codeArea.value?.select();
  }
}
</script>

<template>
  <h1 tabindex="-1">Receber com código</h1>
  <p><RouterLink :to="{ name: 'customer-area' }" data-testid="back-to-account">Voltar para sua conta</RouterLink></p>
  <ProblemMessage :problem="loadProblem" />
  <p v-if="missing" data-testid="no-account">{{ TEXTS.noAccount }}</p>
  <p v-if="blocked" class="problem" role="status" data-testid="receive-blocked">{{ TEXTS.brCodeReceiveBlocked }}</p>

  <template v-if="account !== null && !blocked">
    <p v-if="keys.length === 0" data-testid="receive-no-key">
      {{ TEXTS.brCodeNoKey }} <RouterLink :to="{ name: 'pix-keys' }" data-testid="receive-keys-link">Minhas chaves PIX</RouterLink>
    </p>
    <form v-else data-testid="receive-form" novalidate @submit.prevent="generate">
      <fieldset :aria-invalid="keyError ? 'true' : undefined" aria-describedby="receive-key-error">
        <legend>Chave que vai receber</legend>
        <label v-for="key in keys" :key="key.id" class="option">
          <input ref="firstKey" v-model="keyId" type="radio" name="receive-key" :value="key.id" :data-testid="`receive-key-${key.type}`" />
          {{ PIX_KEY_LABELS[key.type] }}: {{ formatPixKey(key.type, key.value) }}
        </label>
        <p v-if="keyError" id="receive-key-error" class="field-error" role="alert" data-testid="error-receive-key">{{ keyError }}</p>
      </fieldset>
      <TextField
        id="receive-amount"
        ref="amountField"
        v-model="amountText"
        label="Valor (R$, opcional)"
        hint="Sem valor, quem paga informa."
        inputmode="decimal"
        autocomplete="off"
        :error="amountError"
      />
      <button type="submit" data-testid="receive-generate" :aria-disabled="working">Gerar código</button>
    </form>

    <ProblemMessage :problem="problem" />

    <section v-if="generated !== null" aria-labelledby="receive-result-heading" data-testid="receive-result">
      <h2 id="receive-result-heading" ref="resultHeading" tabindex="-1">Código para receber</h2>
      <dl class="credential-data">
        <dt>Valor</dt>
        <dd data-testid="receive-amount-shown">{{ generated.amount === null ? 'Quem paga informa' : formatBRL(generated.amount) }}</dd>
        <dt>Nome exibido no código</dt>
        <dd data-testid="receive-merchant">{{ generated.merchantName }}</dd>
      </dl>
      <div class="field">
        <label for="receive-code">Código Copia e Cola</label>
        <textarea id="receive-code" ref="codeArea" readonly rows="4" spellcheck="false" :value="generated.payload" data-testid="receive-code" />
      </div>
      <button type="button" data-testid="receive-copy" @click="copy">Copiar código</button>
      <p role="status" data-testid="receive-copy-status">
        <template v-if="copyState === 'COPIED'">{{ TEXTS.brCodeCopied }}</template>
        <template v-else-if="copyState === 'FAILED'">{{ TEXTS.brCodeCopyFailed }}</template>
      </p>
      <QrImage :payload="generated.payload" />
    </section>
  </template>
  <p><RouterLink :to="{ name: 'pix-code-payment' }" data-testid="pix-code-link">Pagar com código</RouterLink></p>
</template>
