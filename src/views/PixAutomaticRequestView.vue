<script setup lang="ts">
import { nextTick, onUnmounted, ref, shallowRef, watch } from 'vue';
import { type AuthorizationRequestForm, PIX_KEY_TYPES, type PixKeyType, type RequestedAuthorization } from '../api/api';
import { ApiError, UNAVAILABLE } from '../api/http';
import ProblemMessage from '../components/ProblemMessage.vue';
import TextField from '../components/TextField.vue';
import { useSession } from '../session/session';
import { inBusinessRange } from '../support/business-date';
import { newIdempotencyKey } from '../support/idempotency';
import { compareMoney, parseAmount } from '../support/money';
import { KEY_HINTS, looksLikeKey } from '../support/pix-payment';
import { PIX_KEY_LABELS } from '../support/pix-key';
import { type Problem, useProblemHandler } from '../support/problems';
import { TEXTS } from '../texts';

/**
 * Solicitação pelo recebedor (P1). A chave de idempotência identifica a intenção: repete-se quando a resposta não chegou
 * e é trocada depois de um resultado, de um conflito ou de qualquer mudança nos termos.
 */
const DESCRIPTION_MAX = 140;
const FIELDS = ['payerKey', 'description', 'defaultAmount', 'suggestedLimit', 'dueDay', 'startDate', 'endDate'] as const;
type Field = (typeof FIELDS)[number] | 'payerKeyType';

const session = useSession();
const handle = useProblemHandler();
const keyType = ref<PixKeyType | null>(null);
const values = ref<Record<(typeof FIELDS)[number], string>>({ payerKey: '', description: '', defaultAmount: '', suggestedLimit: '', dueDay: '', startDate: '', endDate: '' });
const errors = ref<Partial<Record<Field, string>>>({});
const problem = ref<Problem | null>(null);
const unknown = ref(false);
const working = ref(false);
const result = shallowRef<RequestedAuthorization | null>(null);
const resultSection = ref<HTMLElement | null>(null);
const fields = ref<Partial<Record<(typeof FIELDS)[number], InstanceType<typeof TextField> | null>>>({});
let intentionKey: string | null = null;
let alive = true;
onUnmounted(() => {
  alive = false;
});

// Mudou o pedido: é outra intenção.
watch([keyType, values], () => {
  intentionKey = null;
  unknown.value = false;
}, { deep: true });

const setField = (name: (typeof FIELDS)[number]) => (el: unknown) => {
  fields.value[name] = el as InstanceType<typeof TextField> | null;
};

/** Conferência só de forma, para avisar nos campos; a API valida e decide. */
function check(): AuthorizationRequestForm | null {
  const found: Partial<Record<Field, string>> = {};
  const v = values.value;
  const type = keyType.value;
  if (type === null) {
    found.payerKeyType = TEXTS.pixTypeRequired;
  } else if (!looksLikeKey(type, v.payerKey)) {
    found.payerKey = TEXTS.pixKeyInvalid;
  }
  const description = v.description.trim();
  if (description.length < 1 || description.length > DESCRIPTION_MAX) {
    found.description = TEXTS.autoDescriptionInvalid;
  }
  const defaultAmount = parseAmount(v.defaultAmount);
  const suggestedLimit = parseAmount(v.suggestedLimit);
  if (defaultAmount === null) {
    found.defaultAmount = TEXTS.amountInvalid;
  }
  if (suggestedLimit === null) {
    found.suggestedLimit = TEXTS.amountInvalid;
  } else if (defaultAmount !== null && compareMoney(suggestedLimit, defaultAmount) < 0) {
    found.suggestedLimit = TEXTS.autoLimitBelowDefault;
  }
  const dueDay = /^[0-9]{1,2}$/.test(v.dueDay.trim()) ? Number(v.dueDay.trim()) : 0;
  if (dueDay < 1 || dueDay > 31) {
    found.dueDay = TEXTS.autoDueDayInvalid;
  }
  if (!inBusinessRange(v.startDate)) {
    found.startDate = TEXTS.dateRange;
  }
  if (v.endDate !== '') {
    if (!inBusinessRange(v.endDate)) {
      found.endDate = TEXTS.dateRange;
    } else if (found.startDate === undefined && v.endDate < v.startDate) {
      found.endDate = TEXTS.autoEndBeforeStart;
    }
  }
  errors.value = found;
  if (type === null || defaultAmount === null || suggestedLimit === null || Object.keys(found).length > 0) {
    return null;
  }
  return { payerKeyType: type, payerKey: v.payerKey.trim(), description, defaultAmount, suggestedLimit, dueDay, startDate: v.startDate, endDate: v.endDate === '' ? null : v.endDate };
}

async function focusFirstError(): Promise<void> {
  await nextTick();
  const first = FIELDS.find((name) => errors.value[name] !== undefined);
  if (first !== undefined) {
    fields.value[first]?.focus();
  }
}

async function submit(): Promise<void> {
  if (working.value) {
    return;
  }
  problem.value = null;
  result.value = null;
  const form = check();
  if (form === null) {
    await focusFirstError();
    return;
  }
  working.value = true;
  intentionKey ??= newIdempotencyKey();
  try {
    const requested = await session.api.requestPixAutomaticAuthorization(form, intentionKey);
    if (!alive) {
      return;
    }
    intentionKey = null;
    unknown.value = false;
    result.value = requested;
    await nextTick();
    resultSection.value?.focus();
  } catch (error) {
    if (!alive) {
      return;
    }
    if (error instanceof ApiError && error.code === UNAVAILABLE) {
      // Sem resposta: pode ter sido registrada. A mesma chave busca o resultado gravado.
      unknown.value = true;
      return;
    }
    intentionKey = null;
    if (error instanceof ApiError && error.code === 'VALIDATION_ERROR' && error.fields.length > 0) {
      const found: Partial<Record<Field, string>> = {};
      for (const field of error.fields) {
        if (field === 'payerKey' || field === 'payerKeyType') {
          found.payerKey = TEXTS.pixKeyInvalid;
        } else if ((FIELDS as readonly string[]).includes(field)) {
          found[field as (typeof FIELDS)[number]] = TEXTS.invalidFields;
        }
      }
      errors.value = found;
      await focusFirstError();
      return;
    }
    problem.value = await handle(error, {
      PIX_KEY_NOT_FOUND: TEXTS.pixKeyNotFound,
      PIX_AUTOMATIC_SELF_AUTHORIZATION: TEXTS.autoSelf,
      PIX_AUTOMATIC_TERMS_INVALID: TEXTS.autoTermsInvalid,
      ACCOUNT_BLOCKED: TEXTS.autoReceiverBlocked,
      WORKSPACE_ARCHIVED: TEXTS.workspaceArchived,
      IDEMPOTENCY_CONFLICT: TEXTS.creditConflict,
      RESOURCE_NOT_FOUND: TEXTS.noAccount,
    });
  } finally {
    working.value = false;
  }
}
</script>

<template>
  <h1 tabindex="-1">Pedir autorização de PIX Automático</h1>
  <p><RouterLink :to="{ name: 'pix-automatic' }" data-testid="back-to-list">Voltar para o PIX Automático</RouterLink></p>
  <p>{{ TEXTS.autoRequestNotice }}</p>
  <form data-testid="auto-request-form" novalidate @submit.prevent="submit">
    <fieldset :aria-invalid="errors.payerKeyType ? 'true' : undefined" aria-describedby="auto-type-error">
      <legend>Tipo de chave do pagador</legend>
      <label v-for="type in PIX_KEY_TYPES" :key="type" class="option">
        <input v-model="keyType" type="radio" name="auto-key-type" :value="type" :data-testid="`auto-type-${type}`" />
        {{ PIX_KEY_LABELS[type] }}
      </label>
      <p v-if="errors.payerKeyType" id="auto-type-error" class="field-error" role="alert" data-testid="error-auto-type">{{ errors.payerKeyType }}</p>
    </fieldset>
    <TextField id="auto-payer-key" :ref="setField('payerKey')" v-model="values.payerKey" label="Chave PIX do pagador" autocomplete="off" :hint="keyType === null ? undefined : KEY_HINTS[keyType]" :error="errors.payerKey" />
    <TextField id="auto-description" :ref="setField('description')" v-model="values.description" label="Descrição da cobrança" autocomplete="off" hint="Até 140 caracteres. Aparece para o pagador." :error="errors.description" />
    <TextField id="auto-default-amount" :ref="setField('defaultAmount')" v-model="values.defaultAmount" label="Valor padrão de cada mês (R$)" inputmode="decimal" autocomplete="off" :error="errors.defaultAmount" />
    <TextField id="auto-suggested-limit" :ref="setField('suggestedLimit')" v-model="values.suggestedLimit" label="Limite sugerido ao pagador (R$)" inputmode="decimal" autocomplete="off" hint="O pagador pode aprovar este limite ou um menor, nunca abaixo do valor padrão." :error="errors.suggestedLimit" />
    <TextField id="auto-due-day" :ref="setField('dueDay')" v-model="values.dueDay" label="Dia de vencimento" inputmode="numeric" autocomplete="off" hint="De 1 a 31. Em mês sem esse dia, vence no último dia do mês." :error="errors.dueDay" />
    <TextField id="auto-start-date" :ref="setField('startDate')" v-model="values.startDate" type="date" label="Data inicial" autocomplete="off" hint="Data do ambiente. Sem decisão até ela, a solicitação expira." :error="errors.startDate" />
    <TextField id="auto-end-date" :ref="setField('endDate')" v-model="values.endDate" type="date" label="Data final (opcional)" autocomplete="off" hint="Sem data final, vale até ser cancelada." :error="errors.endDate" />
    <button type="submit" data-testid="auto-request-submit" :aria-disabled="working">Enviar solicitação</button>
  </form>
  <p v-if="unknown" class="problem" role="status" data-testid="auto-unknown">{{ TEXTS.autoUnknown }}</p>
  <ProblemMessage :problem="problem" />
  <section v-if="result !== null" ref="resultSection" tabindex="-1" aria-labelledby="auto-result-heading" data-testid="auto-request-result">
    <h2 id="auto-result-heading">Resultado</h2>
    <p class="notice" data-testid="auto-requested">{{ result.replayed ? TEXTS.autoReplayed : TEXTS.autoRequested }}</p>
    <p>
      <RouterLink :to="{ name: 'pix-automatic-detail', params: { authorizationId: result.authorization.authorizationId } }" data-testid="auto-result-link">Ver a autorização</RouterLink>
    </p>
  </section>
</template>
