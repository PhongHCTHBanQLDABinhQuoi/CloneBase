<template>
  <NPopover trigger="click" placement="bottom-end">
    <template #trigger>
      <BaseButton variant="ghost" size="sm"><AppIcon name="eye" :size="14" /><span>Cột</span></BaseButton>
    </template>
    <div class="cp">
      <NCheckbox v-for="c in all" :key="c.key" :checked="selected.includes(c.key)" :disabled="selected.length === 1 && selected[0] === c.key" @update:checked="(v) => emit('toggle', c.key, v)">{{ c.label }}</NCheckbox>
    </div>
  </NPopover>
</template>

<script setup>
import { NCheckbox, NPopover } from 'naive-ui';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';

defineProps({
  all: { type: Array, required: true },
  selected: { type: Array, required: true }
});
const emit = defineEmits(['toggle']);
</script>

<style scoped>
.cp { display: flex; flex-direction: column; gap: 6px; max-height: 320px; overflow: auto; }
</style>
