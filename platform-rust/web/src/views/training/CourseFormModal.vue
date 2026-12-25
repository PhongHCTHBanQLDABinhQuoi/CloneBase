<template>
  <BaseModal :open="open" :title="course ? 'Sửa khóa học' : 'Tạo khóa học'" width="640px" @close="$emit('close')">
    <div class="field-group">
      <label>Tên khóa học *</label>
      <NInput v-model:value="f.title" maxlength="300" />
    </div>
    <div class="tr-row">
      <div class="field-group"><label>Loại</label><NSelect v-model:value="f.kind" :options="toOptions(meta.course_kinds)" /></div>
      <div class="field-group"><label>Mã (để trống sẽ tự sinh)</label><NInput v-model:value="f.code" maxlength="40" /></div>
    </div>
    <div class="tr-row">
      <div class="field-group"><label>Nhóm</label><NInput v-model:value="f.category" maxlength="200" /></div>
      <div class="field-group"><label>Số giờ</label><NInputNumber v-model:value="f.hours" :min="0" :max="2000" clearable /></div>
      <div class="field-group"><label>Hạn hoàn thành (ngày)</label><NInputNumber v-model:value="f.default_due_days" :min="1" :max="730" :precision="0" clearable /></div>
    </div>
    <div class="field-group"><label>Mô tả</label><NInput v-model:value="f.description" type="textarea" :autosize="{ minRows: 3, maxRows: 8 }" maxlength="10000" /></div>
    <div v-if="f.kind === 'policy'" class="field-group"><label>Lời xác nhận đã đọc</label><NInput v-model:value="f.ack_text" type="textarea" :autosize="{ minRows: 2, maxRows: 4 }" maxlength="2000" /></div>
    <div class="tr-checks">
      <NCheckbox v-model:checked="f.self_enroll">Cho phép tự ghi danh</NCheckbox>
      <NCheckbox v-model:checked="f.certificate">Cấp chứng nhận khi hoàn thành</NCheckbox>
    </div>
    <template #footer>
      <BaseButton variant="ghost" @click="$emit('close')">Hủy</BaseButton>
      <BaseButton :loading="!!busy" :disabled="!f.title.trim()" @click="save">{{ course ? 'Lưu' : 'Tạo' }}</BaseButton>
    </template>
  </BaseModal>
</template>

<script setup>
import { reactive, watch } from 'vue';
import { NCheckbox, NInput, NInputNumber, NSelect } from 'naive-ui';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import { trainingApi } from '@/api/training';
import { toOptions, useAction } from './trainingShared';

const props = defineProps({ open: Boolean, course: { type: Object, default: null }, meta: { type: Object, required: true } });
const emit = defineEmits(['close', 'saved']);
const { busy, run } = useAction();
const f = reactive({ title: '', kind: 'course', code: '', category: '', hours: null, default_due_days: null, description: '', ack_text: '', self_enroll: false, certificate: false });

watch(() => props.open, (open) => {
  if (!open) return;
  const c = props.course || {};
  Object.assign(f, {
    title: c.title || '', kind: c.kind || 'course', code: c.code || '', category: c.category || '', hours: c.hours ?? null,
    default_due_days: c.default_due_days ?? null, description: c.description || '', ack_text: c.ack_text || '',
    self_enroll: !!c.self_enroll, certificate: props.course ? !!c.certificate : true
  });
}, { immediate: true });

async function save() {
  let id = props.course?.id;
  const ok = await run('save', async () => {
    const body = { ...f };
    if (id) await trainingApi.updateCourse(id, body);
    else id = (await trainingApi.createCourse(body)).id;
  }, 'Đã lưu khóa học');
  if (ok) emit('saved', id);
}
</script>
