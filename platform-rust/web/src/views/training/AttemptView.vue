<template>
  <BaseButton variant="ghost" size="sm" @click="back"><AppIcon name="arrowLeft" :size="14" /><span>Quay lại</span></BaseButton>

  <StateView :state="state" :message="message" @retry="load">
    <template v-if="a">
      <div class="tr-head">
        <div class="tr-grow">
          <h2>{{ a.quiz.title }}</h2>
          <div class="faint">
            {{ a.quiz.course_title }} · lần {{ a.attempt_no }} · {{ ATTEMPT_STATUS[a.status] || a.status }}
            <template v-if="a.user_name"> · Học viên: {{ a.user_name }}</template>
          </div>
        </div>
        <div v-if="doing && left !== null" :class="['tr-timer', { 'tr-danger': left < 60 }]" role="timer">{{ clock }}</div>
      </div>

      <div v-if="a.quiz.description" class="info-banner" style="margin-bottom: 12px">
        <AppIcon name="info" :size="16" />
        <span class="tr-pre" style="margin: 0">{{ a.quiz.description }}</span>
      </div>

      <div v-if="a.status === 'graded' || a.status === 'pending_grading'" class="tr-sum-row">
        <div class="tr-sum-box">
          <div class="faint">Kết quả</div>
          <div class="tr-line" style="margin-top: 4px">
            <StatusChip v-if="a.status === 'graded'" :tone="a.passed ? 'done' : 'danger'">{{ a.passed ? 'Đạt' : 'Chưa đạt' }}</StatusChip>
            <StatusChip v-else tone="review">Chờ chấm tự luận</StatusChip>
            <strong v-if="a.percent !== null && a.percent !== undefined" class="tabular">{{ pct(a.percent) }}</strong>
          </div>
          <div class="faint" style="margin-top: 2px">Yêu cầu {{ pct(a.quiz.pass_percent) }}</div>
        </div>
        <div class="tr-sum-box">
          <div class="faint">{{ a.status === 'pending_grading' ? 'Điểm phần trắc nghiệm' : 'Tổng điểm' }}</div>
          <div class="tabular" style="font-size: 18px; font-weight: 700; margin-top: 2px">{{ a.status === 'pending_grading' ? `${num(autoPart.points)} / ${num(autoPart.max)}` : `${num(a.points)} / ${num(a.max_points)}` }}</div>
        </div>
        <div class="tr-sum-box">
          <div class="faint">Thời điểm nộp</div>
          <div class="tabular" style="font-weight: 600; margin-top: 4px">{{ fmtDateTime(a.submitted_at) || '—' }}</div>
        </div>
      </div>

      <div v-if="grading" class="info-banner" style="margin-bottom: 12px">
        <AppIcon name="pen" :size="16" />
        <span>Điểm phần trắc nghiệm (chấm tự động): <b>{{ num(autoPart.points) }} / {{ num(autoPart.max) }}</b>. Chấm từng câu tự luận bên dưới rồi bấm Lưu điểm.</span>
      </div>
      <div v-if="!doing && a.status !== 'in_progress' && a.revealed === false" class="info-banner" style="margin-bottom: 12px">
        <AppIcon name="shield" :size="16" />
        <span>Bài kiểm tra này không hiển thị đáp án sau khi nộp.</span>
      </div>
      <p v-if="a.grade_note" class="tr-pre">Nhận xét: {{ a.grade_note }}</p>
      <EmptyState v-if="a.status === 'in_progress' && a.user_name" icon="clock" title="Học viên đang làm bài" />

      <div class="tr-list">
        <div v-for="(q, i) in a.questions" :key="q.id" class="tr-item tr-col">
          <div class="tr-line">
            <strong class="tr-grow tr-pre">Câu {{ i + 1 }}. {{ q.text }}</strong>
            <StatusChip v-if="q.type === 'short' && grading" tone="review">Chấm tay</StatusChip>
            <span class="faint">{{ Q_TYPE_LABEL[q.type] || q.type }}</span>
            <span v-if="doing" class="faint tabular">{{ num(q.points) }} điểm</span>
            <StatusChip v-else :tone="scoreTone(q)">{{ q.earned === null || q.earned === undefined ? `Chờ chấm / ${num(q.points)}` : `${num(q.earned)}/${num(q.points)}` }} điểm</StatusChip>
          </div>

          <template v-if="doing">
            <NInput v-if="q.type === 'short'" v-model:value="answers[q.id]" type="textarea" :autosize="{ minRows: 3, maxRows: 10 }" maxlength="4000" @update:value="dirty" />
            <template v-else>
              <label v-for="o in q.options" :key="o.id" class="tr-choice">
                <input :type="q.type === 'multi' ? 'checkbox' : 'radio'" :name="`q${q.id}`" :checked="(answers[q.id] || []).includes(o.id)" @change="choose(q, o.id, $event.target.checked)" />
                <span>{{ o.text }}</span>
              </label>
            </template>
          </template>

          <template v-else>
            <p v-if="q.type === 'short'" class="tr-pre">Trả lời: {{ q.answer || '(để trống)' }}</p>
            <ul v-else class="tr-opts">
              <li v-for="o in q.options" :key="o.id" :class="optCls(q, o.id)">
                {{ o.text }}
                <strong v-if="(q.answer || []).includes(o.id)"> — đã chọn</strong>
                <span v-if="q.correct?.includes(o.id)"> (đáp án đúng)</span>
              </li>
            </ul>
            <div v-if="q.explanation" class="faint">Giải thích: {{ q.explanation }}</div>
            <div v-if="q.answer_hint" class="faint">Gợi ý chấm: {{ q.answer_hint }}</div>
            <div v-if="grading && q.type === 'short'" class="tr-line">
              <label>Điểm (0–{{ num(q.points) }})</label>
              <NInputNumber v-model:value="scores[q.id]" :min="0" :max="q.points" :step="0.25" clearable />
            </div>
          </template>
        </div>
      </div>

      <div v-if="doing" class="tr-toolbar">
        <span class="faint">{{ saveNote }}</span>
        <span class="tr-grow" />
        <BaseButton variant="secondary" :loading="busy === 'save'" @click="save">Lưu nháp</BaseButton>
        <BaseButton :loading="busy === 'submit'" @click="askSubmit">Nộp bài</BaseButton>
      </div>

      <div v-if="grading" class="tr-item tr-col">
        <label>Nhận xét</label>
        <NInput v-model:value="note" type="textarea" maxlength="2000" />
        <div class="tr-acts"><BaseButton :loading="busy === 'grade'" @click="grade">Lưu điểm</BaseButton></div>
      </div>
    </template>
  </StateView>
  <ConfirmModal v-bind="bind" @close="box.open = false" @confirm="confirm" />
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue';
import { NInput, NInputNumber } from 'naive-ui';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import EmptyState from '@/components/ui/EmptyState.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import StateView from '@/components/shared/StateView.vue';
import ConfirmModal from '@/components/shared/ConfirmModal.vue';
import { fmtDateTime } from '@/utils/format';
import { trainingApi } from '@/api/training';
import { ATTEMPT_STATUS, num, pct, useAction, useConfirm, useLoader, useNav } from './trainingShared';

const Q_TYPE_LABEL = {
  single: 'Chọn một đáp án',
  multi: 'Chọn một hoặc nhiều đáp án',
  truefalse: 'Đúng hoặc sai',
  short: 'Trả lời ngắn'
};
function optCls(q, oid) {
  const picked = (q.answer || []).includes(oid);
  const hasCorrect = Array.isArray(q.correct);
  const isCorrect = hasCorrect && q.correct.includes(oid);
  if (hasCorrect) {
    if (picked && isCorrect) return 'tr-opt-ok-pick';
    if (picked && !isCorrect) return 'tr-opt-wrong';
    if (!picked && isCorrect) return 'tr-ok';
  }
  return picked ? 'tr-opt-picked' : '';
}

const props = defineProps({ id: { type: Number, required: true } });
const emit = defineEmits(['changed']);
const nav = useNav();
const { busy, run, toast } = useAction();
const { box, bind, ask, confirm } = useConfirm();
const answers = reactive({});
const scores = reactive({});
const note = ref('');
const left = ref(null);
const saveNote = ref('Câu trả lời được tự lưu.');
let tick = null;
let auto = null;
let unsaved = false;
let endAt = 0;

const stamp = (s) => new Date(String(s).replace(' ', 'T')).getTime();
const { data: a, state, message, load } = useLoader(async () => {
  const res = await trainingApi.attempt(props.id);
  stop();
  for (const k of Object.keys(answers)) delete answers[k];
  for (const k of Object.keys(scores)) delete scores[k];
  for (const q of res.questions || []) {
    if (res.status === 'in_progress') {
      const saved = res.answers?.[q.id];
      answers[q.id] = q.type === 'short' ? saved || '' : Array.isArray(saved) ? saved : [];
    } else if (q.type === 'short') scores[q.id] = q.earned ?? null;
  }
  note.value = res.grade_note || '';
  if (res.status === 'in_progress' && !res.user_name && res.deadline_at) {
    // Đếm theo giờ máy chủ, không phụ thuộc đồng hồ máy người dùng.
    endAt = Date.now() + (stamp(res.deadline_at) - stamp(res.server_now));
    // Đặt interval trước: countdown() tự dừng nó khi đã hết giờ, tránh nộp lặp.
    tick = setInterval(countdown, 1000);
    countdown();
  } else left.value = null;
  return res;
});

// user_name chỉ có khi xem bài của người khác; máy chủ chỉ cho người chấm/quản lý xem.
const doing = computed(() => a.value?.status === 'in_progress' && !a.value.user_name);
const grading = computed(() => !!a.value?.user_name && ['pending_grading', 'graded'].includes(a.value.status) && a.value.questions.some((q) => q.type === 'short'));
// Phần máy chấm: tổng các câu không phải tự luận (a.points có thể đã gồm điểm chấm tay).
const autoPart = computed(() => (a.value?.questions || []).filter((q) => q.type !== 'short')
  .reduce((s, q) => ({ points: s.points + (Number(q.earned) || 0), max: s.max + (Number(q.points) || 0) }), { points: 0, max: 0 }));
function scoreTone(q) {
  if (q.earned === null || q.earned === undefined) return 'review';
  if (Number(q.earned) >= Number(q.points)) return 'done';
  return Number(q.earned) > 0 ? 'accent' : 'danger';
}
const clock = computed(() => `${Math.floor(left.value / 60)}:${String(left.value % 60).padStart(2, '0')}`);

function countdown() {
  left.value = Math.max(0, Math.round((endAt - Date.now()) / 1000));
  if (left.value === 0) {
    clearInterval(tick);
    toast.push('Hết giờ, đang nộp bài.', 'warn');
    submit();
  }
}
function stop() {
  clearInterval(tick);
  clearTimeout(auto);
  unsaved = false;
}
function dirty() {
  unsaved = true;
  saveNote.value = 'Đang chờ lưu...';
  clearTimeout(auto);
  auto = setTimeout(autosave, 1500);
}
function choose(q, oid, checked) {
  const cur = answers[q.id] || [];
  answers[q.id] = q.type !== 'multi' ? [oid] : checked ? [...cur, oid] : cur.filter((x) => x !== oid);
  dirty();
}
async function autosave() {
  unsaved = false;
  try {
    await trainingApi.saveAnswers(props.id, { ...answers });
    saveNote.value = 'Đã lưu.';
  } catch (e) {
    unsaved = true;
    saveNote.value = `Chưa lưu được: ${e.message}`;
  }
}
async function save() {
  clearTimeout(auto);
  if (await run('save', () => trainingApi.saveAnswers(props.id, { ...answers }), 'Đã lưu')) {
    unsaved = false;
    saveNote.value = 'Đã lưu.';
  }
}
async function submit() {
  clearTimeout(auto);
  // Luôn gửi đủ câu trả lời: máy chủ thay toàn bộ đáp án bằng nội dung nộp.
  const ok = await run('submit', () => trainingApi.submitAttempt(props.id, { ...answers }), (r) => (r.late ? 'Hết giờ: bài đã được nộp với câu đã lưu' : 'Đã nộp bài'));
  if (ok) {
    unsaved = false;
    await load(true);
    emit('changed');
  }
  return ok;
}
function askSubmit() {
  const blank = a.value.questions.filter((q) => !answers[q.id]?.length).length;
  ask({ title: 'Nộp bài', message: blank ? `Còn ${blank} câu chưa trả lời. Vẫn nộp?` : 'Nộp bài và kết thúc lượt làm này?', okText: 'Nộp bài', run: submit });
}
async function grade() {
  const body = { scores: { ...scores }, note: note.value };
  if (await run('grade', () => trainingApi.grade(props.id, body), (r) => (r.status === 'graded' ? 'Đã chấm xong' : 'Đã lưu, còn câu chưa chấm'))) {
    load(true);
    emit('changed');
  }
}
function back() {
  const learn = nav.q('learn') || (a.value && !a.value.user_name ? a.value.quiz.course_id : '');
  nav.go({ tab: nav.q('tab'), learn });
}

onMounted(() => load());
onBeforeUnmount(() => {
  if (unsaved) trainingApi.saveAnswers(props.id, { ...answers }).catch(() => {});
  clearInterval(tick);
  clearTimeout(auto);
});
</script>

<style scoped>
.tr-sum-row { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; margin-bottom: 12px; }
.tr-sum-box { border: 1px solid var(--border); border-radius: var(--r-sm); background: var(--surface); padding: 10px 12px; }
.tr-opt-ok-pick { color: var(--ok); font-weight: 700; }
.tr-opt-wrong { color: var(--danger); font-weight: 600; text-decoration: line-through; }
.tr-opt-picked { color: var(--accent); font-weight: 600; }
@media (max-width: 640px) { .tr-sum-row { grid-template-columns: 1fr; } }
</style>
