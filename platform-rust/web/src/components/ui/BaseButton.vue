<template>
  <NButton
    :attr-type="type"
    :type="mappedType"
    :quaternary="variant === 'ghost'"
    :size="size === 'sm' ? 'small' : 'medium'"
    :block="block"
    :disabled="disabled || loading"
    :loading="loading"
    :class="['bql-btn', `v-${variant}`]"
    @click="$emit('click', $event)"
  >
    <slot />
  </NButton>
</template>

<script setup>
import { computed } from 'vue';
import { NButton } from 'naive-ui';

const props = defineProps({
  type: { type: String, default: 'button' },
  variant: { type: String, default: 'accent' }, // accent | secondary | ghost | ok | warn | danger
  size: { type: String, default: 'md' }, // md | sm
  block: { type: Boolean, default: false },
  disabled: { type: Boolean, default: false },
  loading: { type: Boolean, default: false }
});

defineEmits(['click']);

const mappedType = computed(() => {
  if (props.variant === 'secondary' || props.variant === 'ghost') return 'default';
  if (props.variant === 'ok') return 'success';
  if (props.variant === 'warn') return 'warning';
  if (props.variant === 'danger') return 'error';
  return 'primary';
});
</script>

<style scoped>
.bql-btn {
  font-weight: 600;
  white-space: nowrap;
}
.bql-btn :deep(.n-button__content) {
  gap: 7px;
}
@media (max-width: 768px) {
  .bql-btn {
    min-height: 44px;
  }
}
</style>
