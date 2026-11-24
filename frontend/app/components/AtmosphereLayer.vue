<script setup lang="ts">
</script>

<template>
  <div class="atmosphere-layer" aria-hidden="true" />
</template>

<style scoped>
.atmosphere-layer {
  position: absolute;
  inset: 0 0 auto 0;
  height: var(--atmosphere-h);
  background: var(--atmosphere);
  pointer-events: none;
  z-index: 0;
}
</style>
