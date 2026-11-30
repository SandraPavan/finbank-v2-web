<script setup lang="ts">
import type { PixKey } from '../api/api';
import { when } from '../support/dates';
import { formatPixKey, PIX_KEY_LABELS } from '../support/pix-key';

/** Chaves ativas em ordem de criação. Ações (se houver) vêm pelo slot `action`, por chave. */
defineProps<{ keys: readonly PixKey[] }>();
</script>

<template>
  <ul class="pix-keys" data-testid="pix-key-list">
    <li v-for="key in keys" :key="key.id" data-testid="pix-key">
      <span data-testid="pix-key-text"><strong>{{ PIX_KEY_LABELS[key.type] }}:</strong> {{ formatPixKey(key.type, key.value) }}</span>
      <span class="hint" data-testid="pix-key-date">Cadastrada em {{ when(key.createdAt) }}</span>
      <slot name="action" :pix-key="key" />
    </li>
  </ul>
</template>
