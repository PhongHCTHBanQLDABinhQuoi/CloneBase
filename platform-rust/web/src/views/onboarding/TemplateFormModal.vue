<template>
  <BaseModal :open="open" :title="template ? 'Sửa mẫu quy trình' : 'Thêm mẫu quy trình'" @close="close">
    <div class="field-group">
      <label>Loại quy trình *</label>
      <NSelect v-model:value="form.kind" :options="toOptions(meta.kinds)" :disabled="!!template" />
    </div>
    <div class="field-group"><label>Tên mẫu *</label><NInput v-model:value="form.name" :maxlength="200" /></div>
    <div class="field-group"><label>Phạm vi áp dụng, hướng dẫn</label><NInput v-model:value="form.description" type="textarea" :rows="3" /></div>
    <NCheckbox v-model:checked="form.active">Đang áp dụng (hiện khi khởi tạo quy trình)</NCheckbox>
    <template #footer>
      <BaseButton variant="ghost" :disabled="saving" @click="close">Hủy</BaseButton>
      <BaseButton :loading="saving" @click="submit">Lưu</BaseButton>
    </template>
  </BaseModal>
</template>

<script setup>
import { reactive, ref, watch } from 'vue';
import { NCheckbox, NInput, NSelect } from 'naive-ui';
import { onboardingApi } from '@/api/onboarding';
import { useToastStore } from '@/stores/toast';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import { toOptions } from './onboardingShared';

const props = defineProps({
  open: { type: Boolean, default: false },
  meta: { type: Object, required: true },
  template: { type: Object, default: null }
});
const emit = defineEmits(['close', 'saved']);
const toast = useToastStore();
const saving = ref(false);
const form = reactive({ kind: 'onboard', name: '', description: '', active: true });

watch(() => props.open, (v) => {
  if (!v) return;
  const t = props.template;
  Object.assign(form, { kind: t?.kind || 'onboard', name: t?.name || '', description: t?.description || '', active: t ? !!t.active : true });
}, { immediate: true });

function close() { if (!saving.value) emit('close'); }
async function submit() {
  if (!form.name.trim()) return toast.push('Vui lòng nhập tên mẫu', 'warn');
  saving.value = true;
  try {
    const body = { name: form.name.trim(), description: form.description.trim(), active: form.active };
    let id = props.template?.id;
    if (id) await onboardingApi.updateTemplate(id, body);
    else id = (await onboardingApi.createTemplate({ ...body, kind: form.kind })).id;
    toast.push('Đã lưu mẫu quy trình', 'ok');
    emit('saved', id);
  } catch (e) {
    toast.push(e.message, 'danger');
  } finally {
    saving.value = false;
  }
  return undefined;
}
</script>
