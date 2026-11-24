<script setup lang="ts">
import { watch } from 'vue';
import { useRoute } from 'vue-router';
import MobileNavSheetPanel from './MobileNavSheetPanel.vue';
const props = defineProps<{ placement: 'top' | 'bottom'; open: boolean; isOwner: boolean }>();
const emit = defineEmits<{ (e: 'close'): void; (e: 'logout'): void }>();
const route = useRoute();
// 路由变化时自动关闭
watch(
  () => route.fullPath,
  () => {
    if (props.open) emit('close');
  },
);
</script>
<template>
  <Transition name="sheet">
    <MobileNavSheetPanel
      v-if="open"
      :placement="placement"
      :is-owner="isOwner"
      @close="emit('close')"
      @logout="emit('logout')"
    />
  </Transition>
</template>
