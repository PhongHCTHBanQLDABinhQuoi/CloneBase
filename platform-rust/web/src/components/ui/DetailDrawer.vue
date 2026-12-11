<template>
  <Teleport to="body">
    <div v-if="open" class="drawer-backdrop" @click="$emit('close')" />
    <aside
      v-if="open"
      class="drawer-panel"
      role="dialog"
      aria-modal="true"
      :aria-label="title || 'Chi tiết'"
    >
      <header class="drawer-head">
        <div class="drawer-title-wrap">
          <slot name="header">
            <h3>{{ title }}</h3>
          </slot>
        </div>
        <button type="button" class="close-btn" aria-label="Đóng ngăn chi tiết" @click="$emit('close')">
          <AppIcon name="x" :size="18" />
        </button>
      </header>
      <div class="drawer-body">
        <slot />
      </div>
      <footer v-if="$slots.footer" class="drawer-foot">
        <slot name="footer" />
      </footer>
    </aside>
  </Teleport>
</template>

<script setup>
import { onMounted, onUnmounted } from 'vue';
import AppIcon from './AppIcon.vue';

const props = defineProps({
  open: { type: Boolean, default: false },
  title: { type: String, default: '' }
});

const emit = defineEmits(['close']);

function onKey(e) {
  if (e.key === 'Escape' && props.open) {
    emit('close');
  }
}

onMounted(() => window.addEventListener('keydown', onKey));
onUnmounted(() => window.removeEventListener('keydown', onKey));
</script>

<style scoped>
.drawer-backdrop {
  position: fixed;
  inset: 0;
  background: rgba(15, 23, 42, 0.42);
  backdrop-filter: blur(2px);
  z-index: 45;
}
.drawer-panel {
  position: fixed;
  top: 0;
  right: 0;
  bottom: 0;
  width: 520px;
  max-width: 95vw;
  background: var(--surface);
  box-shadow: var(--sh-3);
  z-index: 50;
  display: flex;
  flex-direction: column;
}
.drawer-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  padding: 18px 20px;
  border-bottom: 1px solid var(--border);
}
.drawer-title-wrap {
  flex: 1;
  min-width: 0;
}
.drawer-title-wrap h3 {
  font-size: 17px;
  font-weight: 700;
}
.close-btn {
  width: 36px;
  height: 36px;
  border-radius: 9px;
  border: 1px solid transparent;
  background: transparent;
  color: var(--ink-soft);
  display: grid;
  place-items: center;
  cursor: pointer;
}
.close-btn:hover {
  background: var(--surface-3);
  color: var(--ink);
}
.drawer-body {
  flex: 1;
  overflow-y: auto;
  padding: 18px 20px;
}
.drawer-foot {
  padding: 14px 20px;
  border-top: 1px solid var(--border);
  background: var(--surface-2);
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
@media (max-width: 768px) {
  .close-btn { min-width: 44px; min-height: 44px; }
}
</style>
