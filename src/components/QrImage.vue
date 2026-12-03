<script setup lang="ts">
import { computed } from 'vue';
import { qrMatrix } from '../support/qr';

/** Imagem QR desenhada a partir do payload devolvido pela API (§26.1), como SVG montado pelo template. */
const props = defineProps<{ payload: string }>();
const matrix = computed(() => qrMatrix(props.payload));
const path = computed(() =>
  matrix.value.flatMap((row, y) => row.flatMap((dark, x) => (dark ? [`M${String(x)} ${String(y)}h1v1h-1z`] : []))).join(''),
);
</script>

<template>
  <svg
    class="qr"
    role="img"
    aria-label="QR Code com o mesmo código do campo Copia e Cola"
    :viewBox="`0 0 ${String(matrix.length)} ${String(matrix.length)}`"
    shape-rendering="crispEdges"
    data-testid="qr-image"
  >
    <rect :width="matrix.length" :height="matrix.length" fill="#fff" />
    <path :d="path" fill="#000" />
  </svg>
</template>
