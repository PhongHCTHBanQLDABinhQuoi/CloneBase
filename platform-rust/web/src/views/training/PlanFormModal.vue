<template>
  <BaseModal :open="open" :title="plan ? 'Sửa kế hoạch' : 'Lập kế hoạch đào tạo'" @close="$emit('close')">
    <div class="field-group"><label>Năm *</label><NInputNumber v-model:value="f.year" :min="2000" :max="2100" :precision="0" /></div>
    <div class="field-group"><label>Tên kế hoạch *</label><NInput v-model:value="f.title" maxlength="300" /></div>
    <div class="field-group"><label>Ghi chú</label><NInput v-model:value="f.note" type="textarea" maxlength="5000" /></div>
    <template #footer>
      <BaseButton variant="ghost" @click="$emit('close')">Hủy</BaseButton>
      <BaseButton :loading="!!busy" :disabled="!f.title.trim() || !f.year" @click="save">Lưu</BaseButton>
    </template>
  </BaseModal>
</template>

<script setup>
import { reactive, watch } from 'vue';
import { NInput, NInputNumber } from 'naive-ui';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import { trainingApi } from '@/api/training';
import { useAction } from './trainingShared';

const props = defineProps({ open: Boolean, plan: { type: Object, default: null } });
const emit = defineEmits(['close', 'saved']);
const { busy, run } = useAction();
const f = reactive({ year: new Date().getFullYear(), title: '', note: '' });

watch(() => props.open, (open) => {
  if (!open) return;
  const nextYear = new Date().getFullYear() + 1;
  Object.assign(f, {
    year: props.plan?.year || nextYear,
    title: props.plan?.title || `Kế hoạch đào tạo, bồi dưỡng viên chức, người lao động năm ${nextYear}`,
    note: props.plan?.note || ''
  });
});

async function save() {
  let id = props.plan?.id;
  const ok = await run('save', async () => {
    if (id) await trainingApi.updatePlan(id, { ...f });
    else id = (await trainingApi.createPlan({ ...f })).id;
  }, 'Đã lưu kế hoạch');
  if (ok) emit('saved', id);
}
</script>
