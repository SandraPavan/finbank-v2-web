<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, shallowRef, watch } from 'vue';
import type { CodeModality, InterpretedBrCode, OwnAccount } from '../api/api';
import { ApiError } from '../api/http';
import PixResultSection from '../components/PixResultSection.vue';
import ProblemMessage from '../components/ProblemMessage.vue';
import TextField from '../components/TextField.vue';
import { useSession } from '../session/session';
import { formatBRL, parseAmount } from '../support/money';
import { usePixConfirmation } from '../support/pix-confirmation';
import { PIX_KEY_LABELS } from '../support/pix-key';
import { MODALITY_LABELS } from '../support/pix-payment';
import type { Problem } from '../support/problems';
import { QrImageError, readQrImage } from '../support/qr';
import { TEXTS } from '../texts';

/**
 * Pagamento de um código estático, colado ou lido de uma imagem (D32: a imagem fica no navegador). A API interpreta,
 * resolve o destinatário e decide; a tela só leva o texto lido, o valor do pagador e a referência revisada.
 */
const session = useSession();

const account = shallowRef<OwnAccount | null>(null);
const missing = ref(false);
const loadProblem = ref<Problem | null>(null);

const codeText = ref('');
const codeError = ref<string | null>(null);
const imageError = ref<string | null>(null);
const amountText = ref('');
const amountError = ref<string | null>(null);
const codeField = ref<HTMLTextAreaElement | null>(null);
const imageField = ref<HTMLInputElement | null>(null);
const amountField = ref<InstanceType<typeof TextField> | null>(null);
const reviewHeading = ref<HTMLElement | null>(null);
const resultSection = ref<InstanceType<typeof PixResultSection> | null>(null);

interface Read {
  readonly payload: string;
  readonly modality: CodeModality;
}
/** Último código lido: só em memória, para confirmar e para revisar de novo. */
let lastRead: Read | null = null;
/** Interpretação aceita: a confirmação leva o mesmo payload, a mesma modalidade e a referência da chave (L10). */
const review = shallowRef<(InterpretedBrCode & Read) | null>(null);
let alive = true;
const { result, problem, unknown, working, reset, confirm: send, problemHandler } = usePixConfirmation(() => alive);

const blocked = computed(() => account.value?.status === 'BLOCKED');
const held = computed(() => account.value?.integrityHold === true);

// Outro código digitado: a revisão do texto anterior não vale mais.
watch(codeText, () => {
  if (review.value?.modality === 'PIX_COPY_PASTE') {
    review.value = null;
    reset();
  }
});
// Outro valor: outra intenção.
watch(amountText, () => {
  reset();
});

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

const REFUSED_IN_FIELD: Readonly<Record<string, string>> = {
  BRCODE_INVALID: TEXTS.brCodeInvalid,
  BRCODE_UNSUPPORTED: TEXTS.brCodeUnsupported,
  PIX_KEY_NOT_FOUND: TEXTS.brCodeKeyNotFound,
};

function showFieldError(read: Read, message: string): void {
  if (read.modality === 'PIX_COPY_PASTE') {
    codeError.value = message;
    codeField.value?.focus();
  } else {
    imageError.value = message;
    imageField.value?.focus();
  }
}

async function interpret(read: Read): Promise<void> {
  problem.value = null;
  result.value = null;
  review.value = null;
  reset();
  working.value = true;
  try {
    const interpreted = await session.api.interpretBrCode(read.payload);
    if (!alive) {
      return;
    }
    lastRead = read;
    review.value = { ...interpreted, ...read };
    amountText.value = interpreted.amount === null ? '' : interpreted.amount.replace('.', ',');
    reset();
    await nextTick();
    reviewHeading.value?.focus();
  } catch (error) {
    if (!alive) {
      return;
    }
    const code = error instanceof ApiError ? error.code : null;
    const inField = code === null ? undefined : REFUSED_IN_FIELD[code];
    if (inField !== undefined || (error instanceof ApiError && error.fields.includes('payload'))) {
      await nextTick();
      showFieldError(read, inField ?? TEXTS.brCodeInvalid);
      return;
    }
    problem.value = await problemHandler(error, { PIX_SELF_TRANSFER_NOT_ALLOWED: TEXTS.pixSelf, ACCOUNT_BLOCKED: TEXTS.pixPayerBlocked });
  } finally {
    working.value = false;
  }
}

async function readText(): Promise<void> {
  if (working.value) {
    return;
  }
  codeError.value = null;
  imageError.value = null;
  const payload = codeText.value.trim();
  if (payload === '') {
    codeError.value = TEXTS.brCodeRequired;
    await nextTick();
    codeField.value?.focus();
    return;
  }
  await interpret({ payload, modality: 'PIX_COPY_PASTE' });
}

const IMAGE_MESSAGES: Readonly<Record<QrImageError['reason'], string>> = {
  FORMAT: TEXTS.qrImageFormat,
  SIZE: TEXTS.qrImageSize,
  UNREADABLE: TEXTS.qrImageUnreadable,
};

async function readImage(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  // Limpa a escolha: a mesma imagem pode ser escolhida de novo (e só é lida de novo, sem nova intenção).
  input.value = '';
  if (file === undefined || working.value) {
    return;
  }
  codeError.value = null;
  imageError.value = null;
  review.value = null;
  reset();
  let payload: string;
  try {
    payload = await readQrImage(file);
  } catch (error) {
    if (!alive) {
      return;
    }
    imageError.value = IMAGE_MESSAGES[error instanceof QrImageError ? error.reason : 'UNREADABLE'];
    await nextTick();
    imageField.value?.focus();
    return;
  }
  if (alive) {
    await interpret({ payload: payload.trim(), modality: 'PIX_QR_STATIC' });
  }
}

async function confirm(): Promise<void> {
  const reviewed = review.value;
  if (working.value || reviewed === null) {
    return;
  }
  const amount = parseAmount(amountText.value);
  amountError.value = amount === null ? TEXTS.amountInvalid : null;
  if (amount === null) {
    await nextTick();
    amountField.value?.focus();
    return;
  }
  const done = await send(
    (idempotencyKey) => session.api.confirmCodePayment(reviewed.modality, reviewed.payload, amount, reviewed.keyRef, idempotencyKey),
    { BRCODE_INVALID: TEXTS.brCodeInvalid, BRCODE_UNSUPPORTED: TEXTS.brCodeUnsupported, PIX_KEY_NOT_FOUND: TEXTS.brCodeKeyNotFound },
  );
  if (done) {
    review.value = null;
    await nextTick();
    resultSection.value?.focus();
  }
}

function again(): void {
  // Destinatário mudou: interpreta de novo o mesmo código.
  if (lastRead !== null) {
    void interpret(lastRead);
  }
}

async function change(): Promise<void> {
  const origin = review.value?.modality;
  review.value = null;
  reset();
  // O botão sumiu com a revisão: o foco volta ao campo de origem do código.
  await nextTick();
  (origin === 'PIX_QR_STATIC' ? imageField : codeField).value?.focus();
}
</script>

<template>
  <h1 tabindex="-1">Pagar com código</h1>
  <p><RouterLink :to="{ name: 'customer-area' }" data-testid="back-to-account" data-print="hide">Voltar para sua conta</RouterLink></p>
  <ProblemMessage :problem="loadProblem" />
  <p v-if="missing" data-testid="no-account">{{ TEXTS.noAccount }}</p>
  <p v-if="blocked" class="problem" role="status" data-testid="pix-payer-blocked">{{ TEXTS.pixPayerBlocked }}</p>
  <p v-if="held" class="problem" role="status" data-testid="pix-integrity-hold">{{ TEXTS.integrityHoldCustomer }}</p>

  <template v-if="account !== null && !blocked && !held">
    <form data-testid="pix-code-form" novalidate @submit.prevent="readText">
      <div class="field">
        <label for="pix-code">Código Copia e Cola</label>
        <textarea
          id="pix-code"
          ref="codeField"
          v-model="codeText"
          name="pix-code"
          rows="4"
          autocomplete="off"
          autocapitalize="none"
          spellcheck="false"
          :aria-invalid="codeError ? 'true' : undefined"
          :aria-describedby="codeError ? 'pix-code-error' : undefined"
          data-testid="field-pix-code"
        />
        <p v-if="codeError" id="pix-code-error" class="field-error" role="alert" data-testid="error-pix-code">{{ codeError }}</p>
      </div>
      <button type="submit" data-testid="pix-code-read" :aria-disabled="working">Ler código</button>
    </form>

    <div class="field">
      <label for="pix-code-image">Ou escolha uma imagem do QR Code</label>
      <input
        id="pix-code-image"
        ref="imageField"
        type="file"
        accept="image/png,image/jpeg"
        :aria-invalid="imageError ? 'true' : undefined"
        aria-describedby="pix-code-image-hint"
        data-testid="field-pix-code-image"
        @change="readImage"
      />
      <p id="pix-code-image-hint" class="hint">PNG ou JPEG, até 2 MB. A imagem é lida no seu navegador e não é enviada.</p>
      <p v-if="imageError" class="field-error" role="alert" data-testid="error-pix-code-image">{{ imageError }}</p>
    </div>

    <ProblemMessage :problem="problem" />

    <section v-if="review !== null" aria-labelledby="code-review-heading" data-testid="pix-review-section">
      <h2 id="code-review-heading" ref="reviewHeading" tabindex="-1">Revisão</h2>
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
        <dt>Modalidade</dt>
        <dd data-testid="pix-review-modality">{{ MODALITY_LABELS[review.modality] }}</dd>
        <template v-if="review.amount !== null">
          <dt>Valor sugerido no código</dt>
          <dd data-testid="pix-suggested-amount">{{ formatBRL(review.amount) }}</dd>
        </template>
      </dl>
      <form novalidate @submit.prevent="confirm">
        <TextField
          id="pix-code-amount"
          ref="amountField"
          v-model="amountText"
          label="Valor a pagar (R$)"
          :hint="review.amount === null ? 'O código não traz valor: informe quanto pagar.' : 'Você pode manter ou alterar o valor sugerido.'"
          inputmode="decimal"
          autocomplete="off"
          :error="amountError"
        />
        <p v-if="unknown" class="problem" role="status" data-testid="pix-unknown">{{ TEXTS.pixUnknown }}</p>
        <div class="actions">
          <button type="submit" data-testid="pix-confirm" :aria-disabled="working">Confirmar PIX</button>
          <button type="button" class="secondary" data-testid="pix-change" :aria-disabled="working" @click="change">Alterar</button>
        </div>
      </form>
    </section>

    <PixResultSection v-if="result !== null" ref="resultSection" :result="result" @review-again="again" />
  </template>
  <p data-print="hide">
    <RouterLink :to="{ name: 'pix-history' }" data-testid="pix-history-link">Histórico PIX</RouterLink>
    · <RouterLink :to="{ name: 'pix-receive' }" data-testid="pix-receive-link">Receber com código</RouterLink>
  </p>
</template>
