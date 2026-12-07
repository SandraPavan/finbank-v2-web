<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, shallowRef } from 'vue';
import type { PreparationReport, SeedSummary } from '../api/api';
import { ApiError } from '../api/http';
import ModalDialog from '../components/ModalDialog.vue';
import PreparedCustomers from '../components/PreparedCustomers.vue';
import ProblemMessage from '../components/ProblemMessage.vue';
import TextField from '../components/TextField.vue';
import { useSession } from '../session/session';
import { ALIAS } from '../support/alias';
import { formatBRL } from '../support/money';
import { type Problem, useProblemHandler } from '../support/problems';
import { checkSeedParameters, refusedSeedParameters, seedDefaults } from '../support/seed-parameters';
import { TEXTS } from '../texts';

const session = useSession();
const handle = useProblemHandler();

const seed = shallowRef<SeedSummary | null>(null);
const catalogProblem = ref<Problem | null>(null);
const alias = ref('');
const modality = ref<'ISOLATED' | 'SHARED'>('ISOLATED');
const customers = ref('');
const initialCredit = ref('');
const errors = ref<{ alias?: string; customers?: string; initialCredit?: string }>({});
const problem = ref<Problem | null>(null);
const pending = shallowRef<{ alias: string; customers: number; initialCredit: string } | null>(null);
const working = ref(false);
/** Única cópia das credenciais na tela: some ao sair. */
const result = shallowRef<PreparationReport | null>(null);
const heading = ref<HTMLElement | null>(null);
const aliasField = ref<InstanceType<typeof TextField> | null>(null);
const customersField = ref<InstanceType<typeof TextField> | null>(null);
const creditField = ref<InstanceType<typeof TextField> | null>(null);
const fields = { alias: aliasField, customers: customersField, initialCredit: creditField };
let alive = true;

onMounted(async () => {
  try {
    const [first] = await session.api.seedCatalog();
    if (alive && first !== undefined) {
      seed.value = first;
      ({ customers: customers.value, initialCredit: initialCredit.value } = seedDefaults(first));
    }
  } catch (error) {
    if (alive) {
      catalogProblem.value = await handle(error);
    }
  }
});
onUnmounted(() => {
  alive = false;
  result.value = null;
});

async function focusFirst(): Promise<void> {
  await nextTick();
  const first = (['alias', 'customers', 'initialCredit'] as const).find((name) => errors.value[name] !== undefined);
  if (first !== undefined) {
    fields[first].value?.focus();
  }
}

async function ask(): Promise<void> {
  const current = seed.value;
  if (current === null) {
    return;
  }
  problem.value = null;
  const found: typeof errors.value = {};
  if (!ALIAS.test(alias.value.trim())) {
    found.alias = TEXTS.aliasInvalid;
  }
  const parameters = checkSeedParameters(current, customers.value, initialCredit.value);
  errors.value = parameters.ok ? found : { ...found, ...parameters.errors };
  if (!parameters.ok || Object.keys(found).length > 0) {
    await focusFirst();
    return;
  }
  pending.value = { alias: alias.value.trim(), customers: parameters.customers, initialCredit: parameters.initialCredit };
}

async function confirm(): Promise<void> {
  const request = pending.value;
  const current = seed.value;
  if (working.value || request === null || current === null) {
    return;
  }
  working.value = true;
  try {
    const prepared = await session.api.prepareWorkspace({
      seedId: current.seedId, seedVersion: current.version, alias: request.alias, modality: modality.value,
      customers: request.customers, initialCredit: request.initialCredit,
    });
    if (alive) {
      pending.value = null;
      result.value = prepared;
      await nextTick();
      heading.value?.focus();
    }
  } catch (error) {
    pending.value = null;
    if (!alive) {
      return;
    }
    const code = error instanceof ApiError ? error.code : null;
    const refused = error instanceof ApiError ? error.fields : [];
    if (code === 'WORKSPACE_ALIAS_TAKEN') {
      errors.value = { alias: TEXTS.aliasTaken };
    } else if (code === 'CREDIT_LIMIT_EXCEEDED') {
      errors.value = { initialCredit: TEXTS.initialCreditLimit };
    } else if (code === 'VALIDATION_ERROR' && refused.some((f) => ['alias', 'customers', 'initialCredit'].includes(f))) {
      errors.value = { ...(refused.includes('alias') ? { alias: TEXTS.aliasInvalid } : {}), ...refusedSeedParameters(current, refused) };
    } else {
      problem.value = await handle(error);
      return;
    }
    await focusFirst();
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
  return request === null
    ? ''
    : `Preparar a turma ${request.alias} com ${request.customers} clientes e ${formatBRL(request.initialCredit)} de crédito inicial para cada um?`;
});
</script>

<template>
  <template v-if="result === null">
    <h1 tabindex="-1">Preparar nova turma</h1>
    <ProblemMessage :problem="catalogProblem" />
    <template v-if="seed !== null">
      <p data-testid="seed">Seed: Turma básica (versão {{ seed.version }})</p>
      <p class="hint">{{ seed.description }}</p>
      <ProblemMessage :problem="problem" />
      <form novalidate data-testid="preparation-form" @submit.prevent="ask">
        <TextField id="new-alias" ref="aliasField" v-model="alias" label="Código da turma" autocomplete="off" :hint="TEXTS.aliasInvalid" :error="errors.alias" />
        <fieldset>
          <legend>Modalidade</legend>
          <label class="choice"><input v-model="modality" type="radio" name="modality" value="ISOLATED" data-testid="modality-isolated" /> Individual: código de inscrição opcional</label>
          <label class="choice"><input v-model="modality" type="radio" name="modality" value="SHARED" data-testid="modality-shared" /> Compartilhada: código de inscrição obrigatório</label>
        </fieldset>
        <TextField
          id="customers"
          ref="customersField"
          v-model="customers"
          label="Número de clientes"
          inputmode="numeric"
          autocomplete="off"
          :hint="`De ${seed.customers.min} a ${seed.customers.max}.`"
          :error="errors.customers"
        />
        <TextField
          id="initial-credit"
          ref="creditField"
          v-model="initialCredit"
          label="Crédito inicial por cliente (R$)"
          inputmode="decimal"
          autocomplete="off"
          hint="R$ 0,00 para nenhum crédito. Há limite por crédito."
          :error="errors.initialCredit"
        />
        <button type="submit" data-testid="prepare">Preparar turma</button>
      </form>
    </template>
    <p><RouterLink :to="{ name: 'workspaces' }" data-testid="workspaces-link">Voltar para workspaces</RouterLink></p>
  </template>

  <template v-else>
    <h1 ref="heading" tabindex="-1">Turma preparada</h1>
    <p data-testid="prepared-alias">Turma: {{ result.alias }}</p>
    <PreparedCustomers :report="result">
      <RouterLink :to="{ name: 'customers', params: { workspaceId: result.workspaceId } }" data-testid="prepared-workspace-link">Ir para a turma</RouterLink>
    </PreparedCustomers>
  </template>

  <ModalDialog v-if="pending !== null" title="Confirmar" :busy="working" @close="close">
    <p data-testid="confirm-question">{{ question }}</p>
    <div class="actions">
      <button type="button" data-testid="confirm" :aria-disabled="working" @click="confirm">Confirmar</button>
      <button type="button" class="secondary" data-testid="cancel" :aria-disabled="working" @click="close">Cancelar</button>
    </div>
  </ModalDialog>
</template>
