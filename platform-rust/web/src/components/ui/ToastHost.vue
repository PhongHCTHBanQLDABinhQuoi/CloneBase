<script setup>
import { watch } from 'vue';
import { useMessage } from 'naive-ui';
import { useToastStore } from '@/stores/toast';

const toastStore = useToastStore();
const message = useMessage();

watch(
  () => toastStore.items.length,
  (len, prev) => {
    if (len > prev) {
      const latest = toastStore.items[toastStore.items.length - 1];
      if (!latest) return;
      if (latest.tone === 'ok') message.success(latest.message);
      else if (latest.tone === 'danger') message.error(latest.message);
      else if (latest.tone === 'warn') message.warning(latest.message);
      else message.info(latest.message);
    }
  }
);
</script>

<template></template>
