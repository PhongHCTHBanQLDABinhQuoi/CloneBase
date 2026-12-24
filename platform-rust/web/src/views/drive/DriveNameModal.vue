<template>
  <BaseModal :open="open" :title="title" width="480px" @close="$emit('close')">
    <form @submit.prevent="submit">
      <div class="field-group" style="margin-bottom: 0">
        <label>{{ label }}</label>
        <NInput
          v-model:value="value"
          :type="multiline ? 'textarea' : 'text'"
          :rows="4"
          :maxlength="maxlength"
          :placeholder="placeholder"
          autofocus
          @keydown.enter="onEnter"
        />
      </div>
    </form>
    <template #footer>
      <BaseButton variant="ghost" @click="$emit('close')">Hủy</BaseButton>
      <BaseButton :loading="loading" :disabled="required && !value.trim()" @click="submit">{{ okText }}</BaseButton>
    </template>
  </BaseModal>
</template>

<script setup>
import { ref, watch } from 'vue';
import { NInput } from 'naive-ui';
import BaseModal from '@/components/ui/BaseModal.vue';
import BaseButton from '@/components/ui/BaseButton.vue';

const props = defineProps({
  open: { type: Boolean, default: false },
  title: { type: String, default: 'Nhập thông tin' },
  label: { type: String, default: 'Tên' },
  initial: { type: String, default: '' },
  placeholder: { type: String, default: '' },
  okText: { type: String, default: 'Lưu' },
  multiline: { type: Boolean, default: false },
  required: { type: Boolean, default: true },
  maxlength: { type: Number, default: 255 },
  loading: { type: Boolean, default: false }
});
const emit = defineEmits(['close', 'confirm']);
const value = ref('');

watch(() => props.open, (o) => { if (o) value.value = props.initial || ''; }, { immediate: true });

function submit() {
  const v = value.value.trim();
  if ((props.required && !v) || props.loading) return;
  emit('confirm', v);
}
function onEnter(e) {
  if (props.multiline || e.isComposing) return;
  e.preventDefault();
  submit();
}
</script>
