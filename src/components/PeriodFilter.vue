<script setup lang="ts">
import { nextTick, ref } from 'vue';
import type { Period } from '../api/api';
import { checkPeriod } from '../support/pix-payment';
import { TEXTS } from '../texts';
import TextField from './TextField.vue';

/** Período de/até (opcionais). Só aplica quando válido; a API confere de novo. Campos extras entram pelo slot. */
defineProps<{ idPrefix: string }>();
const emit = defineEmits<{ apply: [period: Period] }>();
const from = ref('');
const to = ref('');
const error = ref<string | null>(null);
const field = ref<InstanceType<typeof TextField> | null>(null);

async function apply(): Promise<void> {
  const period = checkPeriod(from.value, to.value);
  error.value = period === null ? TEXTS.periodInvalid : null;
  if (period === null) {
    await nextTick();
    field.value?.focus();
    return;
  }
  emit('apply', period);
}

function clear(): void {
  from.value = '';
  to.value = '';
  error.value = null;
  emit('apply', { from: '', to: '' });
}

defineExpose({ clear });
</script>

<template>
  <form class="period-filter" :data-testid="`${idPrefix}-filter`" novalidate @submit.prevent="apply">
    <slot />
    <TextField :id="`${idPrefix}-from`" ref="field" v-model="from" label="De" type="date" autocomplete="off" :error="error" />
    <TextField :id="`${idPrefix}-to`" v-model="to" label="Até" type="date" autocomplete="off" />
    <div class="actions">
      <button type="submit" :data-testid="`${idPrefix}-apply`">Filtrar</button>
      <button type="button" class="secondary" :data-testid="`${idPrefix}-clear`" @click="clear">Limpar filtro</button>
    </div>
  </form>
</template>
