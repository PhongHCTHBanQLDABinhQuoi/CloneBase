<template>
  <Button
    :type="type"
    :severity="mappedSeverity"
    :variant="mappedVariant"
    :size="size === 'sm' ? 'small' : undefined"
    :disabled="disabled || loading"
    :loading="loading"
    :class="['bql-btn', `v-${variant}`, { 'w-full': block }]"
    @click="$emit('click', $event)"
  >
    <slot />
  </Button>
</template>

<script setup>
import { computed } from 'vue';
import Button from 'primevue/button';

const props = defineProps({
  type: { type: String, default: 'button' },
  variant: { type: String, default: 'accent' }, // accent | secondary | ghost | ok | warn | danger
  size: { type: String, default: 'md' }, // md | sm
  block: { type: Boolean, default: false },
  disabled: { type: Boolean, default: false },
  loading: { type: Boolean, default: false }
});

defineEmits(['click']);

const mappedSeverity = computed(() => {
  if (props.variant === 'secondary') return 'secondary';
  if (props.variant === 'ghost') return 'secondary';
  if (props.variant === 'ok') return 'success';
  if (props.variant === 'warn') return 'warn';
  if (props.variant === 'danger') return 'danger';
  return undefined; // primary (accent teal #0369a1)
});

const mappedVariant = computed(() => {
  if (props.variant === 'secondary') return 'outlined';
  if (props.variant === 'ghost') return 'text';
  return undefined;
});
</script>

<style scoped>
.bql-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 7px;
  min-height: 36px;
  padding: 7px 14px;
  font-size: 13.5px;
  font-weight: 600;
  white-space: nowrap;
  cursor: pointer;
}
.bql-btn.p-button-sm,
.bql-btn.p-button-small {
  min-height: 32px;
  padding: 5px 11px;
  font-size: 12.5px;
}
.bql-btn.w-full {
  width: 100%;
}
.bql-btn.v-accent {
  background: var(--accent);
  border-color: var(--accent);
  color: #ffffff;
  box-shadow: 0 1px 2px rgba(3, 105, 161, 0.18);
}
.bql-btn.v-accent:hover:not(:disabled) {
  background: var(--accent-hover);
  border-color: var(--accent-hover);
  box-shadow: 0 4px 12px rgba(3, 105, 161, 0.24);
}
.bql-btn.v-secondary {
  background: var(--surface);
  border-color: var(--border-strong);
  color: var(--ink);
}
.bql-btn.v-secondary:hover:not(:disabled) {
  background: var(--surface-3);
  border-color: var(--ink-faint);
  color: var(--ink);
}
.bql-btn.v-ghost {
  background: transparent;
  border-color: transparent;
  color: var(--ink-soft);
}
.bql-btn.v-ghost:hover:not(:disabled) {
  background: var(--surface-3);
  color: var(--ink);
}
@media (max-width: 768px) {
  .bql-btn {
    min-height: 44px;
  }
}
</style>
