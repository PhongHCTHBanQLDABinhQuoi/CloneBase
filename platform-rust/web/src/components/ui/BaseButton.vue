<template>
  <button
    :type="type"
    :class="['btn', variant, size, { block }]"
    :disabled="disabled || loading"
    @click="$emit('click', $event)"
  >
    <slot />
  </button>
</template>

<script setup>
defineProps({
  type: { type: String, default: 'button' },
  variant: { type: String, default: 'accent' }, // accent | secondary | ghost | ok | warn | danger
  size: { type: String, default: 'md' }, // md | sm
  block: { type: Boolean, default: false },
  disabled: { type: Boolean, default: false },
  loading: { type: Boolean, default: false }
});

defineEmits(['click']);
</script>

<style scoped>
.btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 7px;
  border-radius: var(--r-sm);
  padding: 8px 15px;
  min-height: 36px;
  font-size: 13.5px;
  font-weight: 600;
  cursor: pointer;
  white-space: nowrap;
  border: 1px solid transparent;
  transition: filter 0.14s, background 0.14s, box-shadow 0.14s, transform 0.06s;
}
.btn:active:not(:disabled) {
  transform: translateY(1px);
}
.btn:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}
.btn.sm {
  min-height: 32px;
  padding: 5px 11px;
  font-size: 12.5px;
}
.btn.block {
  width: 100%;
}
.btn.accent {
  background: var(--accent);
  border-color: var(--accent);
  color: var(--accent-ink);
}
.btn.accent:hover:not(:disabled) {
  background: var(--accent-strong);
  box-shadow: 0 4px 12px rgba(3, 105, 161, 0.25);
}
.btn.secondary {
  background: var(--surface);
  color: var(--accent-strong);
  border-color: var(--border-strong);
}
.btn.secondary:hover:not(:disabled) {
  background: var(--surface-2);
  box-shadow: var(--sh-1);
}
.btn.ghost {
  background: transparent;
  color: var(--ink-soft);
}
.btn.ghost:hover:not(:disabled) {
  background: var(--surface-3);
  color: var(--ink);
}
.btn.ok {
  background: var(--ok);
  border-color: var(--ok);
  color: #ffffff;
}
.btn.warn {
  background: var(--warn);
  border-color: var(--warn);
  color: #ffffff;
}
.btn.danger {
  background: var(--danger);
  border-color: var(--danger);
  color: #ffffff;
}
@media (max-width: 768px) {
  .btn {
    min-height: 44px;
  }
}
</style>
