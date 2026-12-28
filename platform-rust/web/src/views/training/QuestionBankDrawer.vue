<template>
  <DetailDrawer :open="!!quiz" :title="`Ngân hàng câu hỏi — ${quiz?.title || ''}`" :width="680" @close="close">
    <template v-if="editing">
      <div class="field-group">
        <label>Loại câu hỏi</label>
        <NSelect v-model:value="f.type" :options="toOptions(meta.q_types)" @update:value="onType" />
      </div>
      <div class="field-group"><label>Nội dung *</label><NInput v-model:value="f.text" type="textarea" :autosize="{ minRows: 2, maxRows: 8 }" maxlength="5000" /></div>
      <div class="field-group"><label>Điểm</label><NInputNumber v-model:value="f.points" :min="0.25" :max="100" :step="0.25" /></div>

      <div v-if="f.type === 'single' || f.type === 'multi'" class="field-group">
        <label>Phương án (đánh dấu phương án đúng)</label>
        <div v-for="(o, i) in f.options" :key="o.key" class="tr-line">
          <NCheckbox :checked="o.correct" :aria-label="`Phương án ${i + 1} đúng`" @update:checked="(v) => mark(i, v)" />
          <NInput v-model:value="o.text" :placeholder="`Phương án ${i + 1}`" maxlength="1000" />
          <BaseButton variant="ghost" size="sm" :disabled="f.options.length <= 2" @click="f.options.splice(i, 1)"><AppIcon name="x" :size="13" /></BaseButton>
        </div>
        <BaseButton variant="secondary" size="sm" :disabled="f.options.length >= 10" @click="f.options.push(blankOption())">Thêm phương án</BaseButton>
      </div>
      <div v-else-if="f.type === 'truefalse'" class="field-group">
        <label>Đáp án đúng</label>
        <NSelect v-model:value="f.correct_tf" :options="TF" />
      </div>
      <div v-else class="field-group"><label>Gợi ý chấm (chỉ người chấm thấy)</label><NInput v-model:value="f.answer_hint" type="textarea" maxlength="3000" /></div>

      <div class="field-group"><label>Giải thích</label><NInput v-model:value="f.explanation" type="textarea" maxlength="3000" /></div>
      <NCheckbox v-model:checked="f.active">Đang dùng</NCheckbox>
    </template>

    <StateView v-else :state="state" :message="message" icon="book" :title="state === 'empty' ? 'Chưa có câu hỏi' : ''" @retry="load">
      <p class="faint" style="margin: 0 0 10px">
        {{ activeCount }} câu đang dùng · mỗi lượt rút {{ quiz?.draw_count > 0 ? Math.min(quiz.draw_count, activeCount) : activeCount }} câu.
      </p>
      <div class="tr-list">
        <div v-for="(x, i) in data?.items || []" :key="x.id" class="tr-item tr-col">
          <div class="tr-line">
            <strong class="tr-grow">Câu {{ i + 1 }}. {{ x.text }}</strong>
            <StatusChip v-if="!x.active" tone="cancelled">Tạm ngưng</StatusChip>
          </div>
          <div class="faint">{{ meta.q_types[x.type] }} · {{ num(x.points) }} điểm</div>
          <ul v-if="x.type !== 'short'" class="tr-opts">
            <li v-for="o in x.options" :key="o.id" :class="{ 'tr-ok': (x.correct || []).includes(o.id) }">{{ o.text }}<span v-if="(x.correct || []).includes(o.id)"> (đúng)</span></li>
          </ul>
          <div v-else-if="x.answer_hint" class="faint">Gợi ý chấm: {{ x.answer_hint }}</div>
          <div v-if="x.explanation" class="faint">Giải thích: {{ x.explanation }}</div>
          <div v-if="canManage" class="tr-acts">
            <BaseButton variant="secondary" size="sm" @click="edit(x)">Sửa</BaseButton>
            <BaseButton variant="ghost" size="sm" @click="remove(x)">Xóa</BaseButton>
          </div>
        </div>
      </div>
    </StateView>

    <QuestionImport v-if="canManage && quiz && !editing" :quiz-id="quiz.id" @imported="() => { load(); emit('changed'); }" />

    <template v-if="canManage" #footer>
      <template v-if="editing">
        <BaseButton variant="ghost" @click="editing = false">Quay lại</BaseButton>
        <BaseButton :loading="busy === 'save'" :disabled="!f.text.trim()" @click="save">Lưu câu hỏi</BaseButton>
      </template>
      <BaseButton v-else @click="edit(null)">Thêm câu hỏi</BaseButton>
    </template>
  </DetailDrawer>
  <ConfirmModal v-bind="bind" @close="box.open = false" @confirm="confirm" />
</template>

<script setup>
import { computed, reactive, ref, watch } from 'vue';
import { NCheckbox, NInput, NInputNumber, NSelect } from 'naive-ui';
import AppIcon from '@/components/ui/AppIcon.vue';
import QuestionImport from './QuestionImport.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import DetailDrawer from '@/components/ui/DetailDrawer.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import StateView from '@/components/shared/StateView.vue';
import ConfirmModal from '@/components/shared/ConfirmModal.vue';
import { trainingApi } from '@/api/training';
import { num, toOptions, useAction, useConfirm, useLoader } from './trainingShared';

const props = defineProps({ quiz: { type: Object, default: null }, canManage: Boolean, meta: { type: Object, required: true } });
const emit = defineEmits(['close', 'changed']);
const { busy, run } = useAction();
const { box, bind, ask, confirm } = useConfirm();
const TF = [{ value: 'true', label: 'Đúng' }, { value: 'false', label: 'Sai' }];
const { data, state, message, load } = useLoader(() => trainingApi.questions(props.quiz.id), { isEmpty: (d) => !d?.items?.length });
const activeCount = computed(() => (data.value?.items || []).filter((x) => x.active).length);

let seq = 0;
const blankOption = (o) => ({ key: ++seq, id: o?.id || '', text: o?.text || '', correct: !!o?.correct });
const editing = ref(false);
const editId = ref(null);
const f = reactive({ type: 'single', text: '', points: 1, options: [], correct_tf: 'true', explanation: '', answer_hint: '', active: true });

watch(() => props.quiz?.id, (id) => {
  editing.value = false;
  if (id) load();
}, { immediate: true });

function edit(x) {
  editId.value = x?.id || null;
  const correct = x?.correct || [];
  const opts = x && (x.type === 'single' || x.type === 'multi') ? x.options.map((o) => blankOption({ ...o, correct: correct.includes(o.id) })) : [blankOption(), blankOption()];
  Object.assign(f, {
    type: x?.type || 'single', text: x?.text || '', points: x?.points ?? 1, options: opts, correct_tf: x?.type === 'truefalse' ? correct[0] || 'true' : 'true',
    explanation: x?.explanation || '', answer_hint: x?.answer_hint || '', active: x ? !!x.active : true
  });
  editing.value = true;
}
function mark(i, v) {
  if (f.type === 'single') f.options.forEach((o, j) => { o.correct = j === i && v; });
  else f.options[i].correct = v;
}
function onType(t) {
  if (t === 'single') {
    const first = f.options.findIndex((o) => o.correct);
    f.options.forEach((o, i) => { o.correct = i === first; });
  }
}
function close() {
  editing.value = false;
  emit('close');
}
async function save() {
  const body = { type: f.type, text: f.text, points: f.points ?? 1, explanation: f.explanation, answer_hint: f.answer_hint, active: f.active };
  if (f.type === 'single' || f.type === 'multi') body.options = f.options.map(({ id, text, correct }) => ({ id, text, correct }));
  if (f.type === 'truefalse') body.correct_tf = f.correct_tf;
  const ok = await run('save', () => (editId.value ? trainingApi.updateQuestion(editId.value, body) : trainingApi.addQuestion(props.quiz.id, body)), 'Đã lưu câu hỏi');
  if (!ok) return;
  editing.value = false;
  load(true);
  emit('changed');
}
function remove(x) {
  ask({
    title: 'Xóa câu hỏi', message: x.text, okText: 'Xóa', danger: true,
    run: async () => {
      const ok = await run('del', () => trainingApi.deleteQuestion(x.id), 'Đã xóa câu hỏi');
      if (ok) { load(true); emit('changed'); }
      return ok;
    }
  });
}
</script>
