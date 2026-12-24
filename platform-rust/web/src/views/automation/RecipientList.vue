<template>
  <div class="field-group">
    <label>{{ label }}</label>
    <RecipientEditor
      v-for="(r, i) in modelValue"
      :key="i"
      :model-value="r"
      :roles="roles"
      :fields="fields"
      removable
      @update:model-value="(v) => set(i, v)"
      @remove="remove(i)"
    />
    <div>
      <BaseButton variant="secondary" size="sm" :disabled="modelValue.length >= 20" @click="add"><AppIcon name="plus" :size="13" /><span>Thêm</span></BaseButton>
    </div>
  </div>
</template>

<script setup>
import BaseButton from '@/components/ui/BaseButton.vue';
import AppIcon from '@/components/ui/AppIcon.vue';
import RecipientEditor from './RecipientEditor.vue';

const props = defineProps({
  modelValue: { type: Array, default: () => [] },
  label: { type: String, required: true },
  roles: { type: Array, default: () => [] },
  fields: { type: Array, default: () => [] }
});
const emit = defineEmits(['update:modelValue']);

function set(i, v) { emit('update:modelValue', props.modelValue.map((x, j) => (j === i ? v : x))); }
function remove(i) { emit('update:modelValue', props.modelValue.filter((_, j) => j !== i)); }
function add() { emit('update:modelValue', [...props.modelValue, { kind: 'user', id: null }]); }
</script>
