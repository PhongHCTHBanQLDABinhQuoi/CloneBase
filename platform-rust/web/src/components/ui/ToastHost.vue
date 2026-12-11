<template>
  <Toast position="bottom-right" />
</template>

<script setup>
import { watch } from 'vue';
import Toast from 'primevue/toast';
import { useToast } from 'primevue/usetoast';
import { useToastStore } from '@/stores/toast';

const toastStore = useToastStore();
const primeToast = useToast();

watch(
  () => toastStore.items.length,
  (len, prev) => {
    if (len > prev) {
      const latest = toastStore.items[toastStore.items.length - 1];
      if (!latest) return;
      const severity =
        latest.tone === 'ok' ? 'success' : latest.tone === 'danger' ? 'error' : latest.tone === 'warn' ? 'warn' : 'info';
      primeToast.add({
        severity,
        summary: severity === 'error' ? 'Thông báo lỗi' : severity === 'success' ? 'Hoàn tất' : 'Thông báo',
        detail: latest.message,
        life: 3200
      });
    }
  }
);
</script>
