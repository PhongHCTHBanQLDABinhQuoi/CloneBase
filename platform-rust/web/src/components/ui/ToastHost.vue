<template>
  <Teleport to="body">
    <div class="toast-host" aria-live="polite" aria-atomic="true">
      <div v-for="t in toast.items" :key="t.id" :class="['toast-item', t.tone]">
        <AppIcon v-if="t.tone === 'ok'" name="check" :size="16" />
        <AppIcon v-else-if="t.tone === 'danger'" name="alert" :size="16" />
        <span>{{ t.message }}</span>
      </div>
    </div>
  </Teleport>
</template>

<script setup>
import { useToastStore } from '@/stores/toast';
import AppIcon from './AppIcon.vue';

const toast = useToastStore();
</script>

<style scoped>
.toast-host {
  position: fixed;
  bottom: 22px;
  left: 50%;
  transform: translateX(-50%);
  z-index: 90;
  display: flex;
  flex-direction: column;
  gap: 8px;
  pointer-events: none;
}
.toast-item {
  background: var(--ink);
  color: #ffffff;
  padding: 10px 18px;
  border-radius: var(--r-sm);
  font-size: 13.5px;
  font-weight: 500;
  box-shadow: var(--sh-2);
  display: inline-flex;
  align-items: center;
  gap: 8px;
}
.toast-item.ok {
  background: var(--ok);
}
.toast-item.danger {
  background: var(--danger);
}
</style>
