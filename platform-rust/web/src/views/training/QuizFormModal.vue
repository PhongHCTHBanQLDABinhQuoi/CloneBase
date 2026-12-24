<template>
  <BaseModal :open="open" :title="quiz ? 'Sửa bài kiểm tra' : 'Thêm bài kiểm tra'" width="640px" @close="$emit('close')">
    <div class="field-group"><label>Tên bài kiểm tra *</label><NInput v-model:value="f.title" maxlength="300" /></div>
    <div class="field-group"><label>Mô tả</label><NInput v-model:value="f.description" type="textarea" :autosize="{ minRows: 2, maxRows: 6 }" maxlength="3000" /></div>
    <div class="tr-row">
      <div class="field-group"><label>Thời gian (phút, 0 = không giới hạn)</label><NInputNumber v-model:value="f.time_limit_min" :min="0" :max="600" :precision="0" /></div>
      <div class="field-group"><label>Số lần làm (0 = không giới hạn)</label><NInputNumber v-model:value="f.max_attempts" :min="0" :max="100" :precision="0" /></div>
    </div>
    <div class="tr-row">
      <div class="field-group"><label>Điểm đạt (%)</label><NInputNumber v-model:value="f.pass_percent" :min="0" :max="100" clearable :placeholder="`Mặc định ${meta.cfg?.default_pass_percent ?? ''}`" /></div>
      <div class="field-group"><label>Số câu rút ngẫu nhiên (0 = tất cả)</label><NInputNumber v-model:value="f.draw_count" :min="0" :max="500" :precision="0" /></div>
    </div>
    <div class="tr-checks">
      <NCheckbox v-model:checked="f.shuffle_questions">Trộn câu hỏi</NCheckbox>
      <NCheckbox v-model:checked="f.shuffle_options">Trộn phương án</NCheckbox>
      <NCheckbox v-model:checked="f.required">Bắt buộc</NCheckbox>
      <NCheckbox v-model:checked="f.show_answers">Hiện đáp án sau khi nộp</NCheckbox>
    </div>
    <template #footer>
      <BaseButton variant="ghost" @click="$emit('close')">Hủy</BaseButton>
      <BaseButton :loading="!!busy" :disabled="!f.title.trim()" @click="save">Lưu</BaseButton>
    </template>
  </BaseModal>
</template>

<script setup>
import { reactive, watch } from 'vue';
import { NCheckbox, NInput, NInputNumber } from 'naive-ui';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import { trainingApi } from '@/api/training';
import { useAction } from './trainingShared';

const props = defineProps({ open: Boolean, courseId: { type: Number, required: true }, quiz: { type: Object, default: null }, meta: { type: Object, required: true } });
const emit = defineEmits(['close', 'saved']);
const { busy, run } = useAction();
const f = reactive({ title: '', description: '', time_limit_min: 0, max_attempts: 0, pass_percent: null, draw_count: 0, shuffle_questions: true, shuffle_options: true, required: true, show_answers: true });

watch(() => props.open, (open) => {
  if (!open) return;
  const q = props.quiz;
  const flag = (k) => (q ? !!q[k] : true);
  Object.assign(f, {
    title: q?.title || '', description: q?.description || '', time_limit_min: q?.time_limit_min ?? 0, max_attempts: q?.max_attempts ?? 0,
    pass_percent: q?.pass_percent ?? null, draw_count: q?.draw_count ?? 0, shuffle_questions: flag('shuffle_questions'),
    shuffle_options: flag('shuffle_options'), required: flag('required'), show_answers: flag('show_answers')
  });
});

async function save() {
  const body = { ...f, time_limit_min: f.time_limit_min || 0, max_attempts: f.max_attempts || 0, draw_count: f.draw_count || 0 };
  const ok = await run('save', () => (props.quiz ? trainingApi.updateQuiz(props.quiz.id, body) : trainingApi.addQuiz(props.courseId, body)), 'Đã lưu bài kiểm tra');
  if (ok) emit('saved');
}
</script>
