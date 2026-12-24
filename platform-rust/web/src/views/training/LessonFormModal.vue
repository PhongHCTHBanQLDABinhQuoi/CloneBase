<template>
  <BaseModal :open="open" :title="lesson ? 'Sửa bài học' : 'Thêm bài học'" width="640px" @close="$emit('close')">
    <div class="field-group"><label>Tên bài học *</label><NInput v-model:value="f.title" maxlength="300" /></div>
    <div class="tr-row">
      <div class="field-group"><label>Loại *</label><NSelect v-model:value="f.kind" :options="toOptions(meta.lesson_kinds)" /></div>
      <div class="field-group"><label>Thời lượng (phút)</label><NInputNumber v-model:value="f.duration_min" :min="0" :max="1440" :precision="0" clearable /></div>
    </div>
    <div v-if="f.kind === 'text'" class="field-group"><label>Nội dung *</label><NInput v-model:value="f.body" type="textarea" :autosize="{ minRows: 6, maxRows: 16 }" maxlength="100000" /></div>
    <div v-else class="field-group">
      <label>Liên kết {{ f.kind === 'link' ? '*' : '(hoặc tải tệp bên dưới)' }}</label>
      <NInput v-model:value="f.url" placeholder="https://..." maxlength="1000" />
    </div>
    <div v-if="f.kind === 'file' || f.kind === 'video'" class="field-group">
      <label>Tệp bài học</label>
      <div v-if="lesson?.file && !f.remove_file" class="tr-line">
        <a :href="`/api/files/${lesson.file.id}`">{{ lesson.file.original_name }}</a>
        <button type="button" class="tr-link" @click="f.remove_file = true">Bỏ tệp</button>
      </div>
      <div v-if="f.remove_file" class="faint">Tệp cũ sẽ bị gỡ khi lưu. <button type="button" class="tr-link" @click="f.remove_file = false">Giữ lại</button></div>
      <input type="file" :disabled="busy === 'upload'" @change="pick" />
      <div v-if="upload" class="faint">Sẽ gắn: {{ upload.original_name }}</div>
    </div>
    <NCheckbox v-model:checked="f.required">Bắt buộc để hoàn thành khóa</NCheckbox>
    <template #footer>
      <BaseButton variant="ghost" @click="$emit('close')">Hủy</BaseButton>
      <BaseButton :loading="busy === 'save'" :disabled="!f.title.trim() || busy === 'upload'" @click="save">Lưu</BaseButton>
    </template>
  </BaseModal>
</template>

<script setup>
import { reactive, ref, watch } from 'vue';
import { NCheckbox, NInput, NInputNumber, NSelect } from 'naive-ui';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import { api } from '@/api/client';
import { trainingApi } from '@/api/training';
import { toOptions, useAction } from './trainingShared';

const props = defineProps({ open: Boolean, courseId: { type: Number, required: true }, lesson: { type: Object, default: null }, meta: { type: Object, required: true } });
const emit = defineEmits(['close', 'saved']);
const { busy, run } = useAction();
const upload = ref(null);
const f = reactive({ title: '', kind: 'text', body: '', url: '', duration_min: null, required: true, remove_file: false });

watch(() => props.open, (open) => {
  if (!open) return;
  const l = props.lesson || {};
  Object.assign(f, {
    title: l.title || '', kind: l.kind || 'text', body: l.body || '', url: l.url || '', duration_min: l.duration_min ?? null,
    required: props.lesson ? !!l.required : true, remove_file: false
  });
  upload.value = null;
});

async function pick(e) {
  const files = e.target.files;
  if (!files?.length) return;
  await run('upload', async () => {
    upload.value = (await api.upload(files))?.[0] || null;
  });
}

async function save() {
  const body = { ...f, file_ids: upload.value ? [upload.value.id] : [] };
  if (!props.lesson) delete body.remove_file;
  const ok = await run('save', () => (props.lesson ? trainingApi.updateLesson(props.lesson.id, body) : trainingApi.addLesson(props.courseId, body)), 'Đã lưu bài học');
  if (ok) emit('saved');
}
</script>
