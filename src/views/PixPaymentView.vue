<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, shallowRef, watch } from 'vue';
import { type OwnAccount, PIX_KEY_TYPES, type PixKeyType, type PixPreview } from '../api/api';
import { ApiError } from '../api/http';
import PixResultSection from '../components/PixResultSection.vue';
import ProblemMessage from '../components/ProblemMessage.vue';
import TextField from '../components/TextField.vue';
import { useSession } from '../session/session';
import { formatBRL, parseAmount } from '../support/money';
import { usePixConfirmation } from '../support/pix-confirmation';
import { KEY_HINTS, looksLikeKey } from '../support/pix-payment';
import { PIX_KEY_LABELS } from '../support/pix-key';
import type { Problem } from '../support/problems';
import { TEXTS } from '../texts';

const session = useSession();

const account = shallowRef<OwnAccount | null>(null);
const missing = ref(false);
const loadProblem = ref<Problem | null>(null);

const keyType = ref<PixKeyType | null>(null);
const key = ref('');
const amountText = ref('');
const typeError = ref<string | null>(null);
const keyError = ref<string | null>(null);
const amountError = ref<string | null>(null);
const keyField = ref<InstanceType<typeof TextField> | null>(null);
const amountField = ref<InstanceType<typeof TextField> | null>(null);
const typeGroup = ref<HTMLFieldSetElement | null>(null);
const reviewHeading = ref<HTMLElement | null>(null);
const resultSection = ref<InstanceType<typeof PixResultSection> | null>(null);

/** Prévia aceita: a confirmação leva exatamente estes dados, inclusive a referência da chave (D8). */
const review = shallowRef<(PixPreview & { readonly key: string }) | null>(null);
let alive = true;
const { result, problem, unknown, working, reset, confirm: send, problemHandler } = usePixConfirmation(() => alive);

// Mudou o pedido: a revisão anterior não vale mais.
watch([keyType, key, amountText], () => {
  review.value = null;
  reset();
});

const blocked = computed(() => account.value?.status === 'BLOCKED');
/** Bloqueio de integridade: o envio fica indisponível; a API continua sendo quem recusa. */
const held = computed(() => account.value?.integrityHold === true);
const codeOf = (error: unknown): string | null => (error instanceof ApiError ? error.code : null);
const fieldsOf = (error: unknown): readonly string[] => (error instanceof ApiError ? error.fields : []);

onMounted(async () => {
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
});
onUnmounted(() => {
  alive = false;
});

/** Foco no primeiro campo com erro, na ordem da tela. */
async function focusFirstError(): Promise<void> {
  await nextTick();
  if (typeError.value !== null) {
    typeGroup.value?.querySelector('input')?.focus();
  } else if (keyError.value !== null) {
    keyField.value?.focus();
  } else if (amountError.value !== null) {
    amountField.value?.focus();
  }
}

async function ask(): Promise<void> {
  problem.value = null;
  result.value = null;
  const type = keyType.value;
  const amount = parseAmount(amountText.value);
  typeError.value = type === null ? TEXTS.pixTypeRequired : null;
  if (key.value.trim() === '') {
    keyError.value = TEXTS.pixKeyRequired;
  } else {
    // Sem o tipo não há formato a conferir.
    keyError.value = type !== null && !looksLikeKey(type, key.value) ? TEXTS.pixKeyInvalid : null;
  }
  amountError.value = amount === null ? TEXTS.amountInvalid : null;
  if (type === null || keyError.value !== null || amount === null) {
    await focusFirstError();
    return;
  }
  working.value = true;
  try {
    const preview = await session.api.previewPixPayment(type, key.value.trim(), amount);
    if (alive) {
      review.value = { ...preview, key: key.value.trim() };
      reset();
      await nextTick();
      reviewHeading.value?.focus();
    }
  } catch (error) {
    if (!alive) {
      return;
    }
    const fields = fieldsOf(error);
    if (fields.includes('key') || fields.includes('amount') || fields.includes('keyType')) {
      keyError.value = fields.includes('key') || fields.includes('keyType') ? TEXTS.pixKeyInvalid : null;
      amountError.value = fields.includes('amount') ? TEXTS.amountInvalid : null;
      await focusFirstError();
      return;
    }
    problem.value = await problemHandler(error, { PIX_KEY_NOT_FOUND: TEXTS.pixKeyNotFound, PIX_SELF_TRANSFER_NOT_ALLOWED: TEXTS.pixSelf, ACCOUNT_BLOCKED: TEXTS.pixPayerBlocked });
  } finally {
    working.value = false;
  }
}

async function confirm(): Promise<void> {
  const reviewed = review.value;
  if (working.value || reviewed === null) {
    return;
  }
  if (await send((idempotencyKey) => session.api.confirmPixPayment(reviewed.keyType, reviewed.key, reviewed.amount, reviewed.keyRef, idempotencyKey))) {
    review.value = null;
    await nextTick();
    resultSection.value?.focus();
  }
}

function again(): void {
  // Destinatário mudou: refaz a revisão com os mesmos campos.
  result.value = null;
  void ask();
}

async function change(): Promise<void> {
  review.value = null;
  reset();
  // O botão sumiu com a revisão: o foco volta ao formulário.
  await nextTick();
  amountField.value?.focus();
}
</script>

<template>
  <h1 tabindex="-1">Fazer PIX</h1>
  <p><RouterLink :to="{ name: 'customer-area' }" data-testid="back-to-account" data-print="hide">Voltar para sua conta</RouterLink></p>
  <ProblemMessage :problem="loadProblem" />
  <p v-if="missing" data-testid="no-account">{{ TEXTS.noAccount }}</p>
  <p v-if="blocked" class="problem" role="status" data-testid="pix-payer-blocked">{{ TEXTS.pixPayerBlocked }}</p>
  <p v-if="held" class="problem" role="status" data-testid="pix-integrity-hold">{{ TEXTS.integrityHoldCustomer }}</p>

  <template v-if="account !== null && !blocked && !held">
    <form data-testid="pix-form" novalidate @submit.prevent="ask">
      <fieldset ref="typeGroup" :aria-invalid="typeError ? 'true' : undefined" :aria-describedby="typeError ? 'pix-type-error' : undefined">
        <legend>Tipo de chave</legend>
        <label v-for="type in PIX_KEY_TYPES" :key="type" class="option">
          <input v-model="keyType" type="radio" name="pix-key-type" :value="type" :data-testid="`pix-type-${type}`" />
          {{ PIX_KEY_LABELS[type] }}
        </label>
        <p v-if="typeError" id="pix-type-error" class="field-error" role="alert" data-testid="error-pix-type">{{ typeError }}</p>
      </fieldset>
      <TextField
        id="pix-key"
        ref="keyField"
        v-model="key"
        label="Chave PIX do destinatário"
        autocomplete="off"
        :hint="keyType === null ? undefined : KEY_HINTS[keyType]"
        :error="keyError"
      />
      <TextField id="pix-amount" ref="amountField" v-model="amountText" label="Valor (R$)" inputmode="decimal" autocomplete="off" :error="amountError" />
      <button type="submit" data-testid="pix-review" :aria-disabled="working">Revisar</button>
    </form>

    <ProblemMessage :problem="problem" />

    <section v-if="review !== null" aria-labelledby="review-heading" data-testid="pix-review-section">
      <h2 id="review-heading" ref="reviewHeading" tabindex="-1">Revisão</h2>
      <p>{{ TEXTS.pixReviewNotice }}</p>
      <dl class="credential-data">
        <dt>Destinatário</dt>
        <dd data-testid="pix-recipient">{{ review.recipient.name }}</dd>
        <template v-if="review.recipient.document !== null">
          <dt>Documento</dt>
          <dd data-testid="pix-recipient-document">{{ review.recipient.document }}</dd>
        </template>
        <dt>Tipo de chave</dt>
        <dd>{{ PIX_KEY_LABELS[review.keyType] }}</dd>
        <dt>Valor</dt>
        <dd data-testid="pix-review-amount">{{ formatBRL(review.amount) }}</dd>
      </dl>
      <p v-if="unknown" class="problem" role="status" data-testid="pix-unknown">{{ TEXTS.pixUnknown }}</p>
      <div class="actions">
        <button type="button" data-testid="pix-confirm" :aria-disabled="working" @click="confirm">Confirmar PIX</button>
        <button type="button" class="secondary" data-testid="pix-change" :aria-disabled="working" @click="change">Alterar</button>
      </div>
    </section>

    <PixResultSection v-if="result !== null" ref="resultSection" :result="result" @review-again="again" />
  </template>
  <p data-print="hide">
    <RouterLink :to="{ name: 'pix-history' }" data-testid="pix-history-link">Histórico PIX</RouterLink>
    · <RouterLink :to="{ name: 'pix-code-payment' }" data-testid="pix-code-link">Pagar com código</RouterLink>
  </p>
</template>
