<template>
  <BaseButton variant="ghost" size="sm" @click="nav.go({ tab: 'courses' })"><AppIcon name="arrowLeft" :size="14" /><span>Danh sách khóa học</span></BaseButton>

  <StateView :state="state" :message="message" @retry="load">
    <template v-if="c">
      <div class="tr-head">
        <div class="tr-grow">
          <h2>{{ c.title }}</h2>
          <div class="tr-line">
            <span class="mono">{{ c.code }}</span>
            <StatusChip :tone="COURSE_TONE[c.status]">{{ meta.course_status[c.status] }}</StatusChip>
            <span class="faint">{{ meta.course_kinds[c.kind] }}</span>
          </div>
        </div>
        <div class="tr-acts">
          <BaseButton variant="secondary" size="sm" @click="nav.openLearn(c.id)">Trang học</BaseButton>
          <template v-if="c.can_manage">
            <BaseButton variant="secondary" size="sm" @click="formOpen = true">Sửa</BaseButton>
            <BaseButton v-if="c.status !== 'published'" variant="ok" size="sm" @click="setStatus('published', 'Mở khóa học')">Mở khóa</BaseButton>
            <BaseButton v-if="c.status === 'published'" variant="warn" size="sm" @click="setStatus('archived', 'Lưu trữ khóa học')">Lưu trữ</BaseButton>
            <BaseButton v-if="c.status !== 'draft'" variant="ghost" size="sm" @click="setStatus('draft', 'Chuyển về đang soạn')">Về soạn thảo</BaseButton>
            <BaseButton v-if="!c.stats?.enrolled" variant="danger" size="sm" @click="removeCourse">Xóa</BaseButton>
          </template>
        </div>
      </div>

      <div class="tr-stats">
        <StatTile label="Học viên" :value="c.stats?.enrolled || 0" icon="users" />
        <StatTile label="Hoàn thành" :value="c.stats?.completed || 0" icon="check" tone="ok" />
        <StatTile label="Quá hạn" :value="c.stats?.overdue || 0" icon="clock" tone="danger" />
        <StatTile label="Số giờ" :value="c.hours ? num(c.hours) : 0" icon="book" tone="info" />
      </div>

      <SubNav :model-value="sec" :tabs="tabs" aria-label="Mục của khóa học" @update:model-value="(k) => nav.go({ tab: 'courses', id, sec: k }, true)" />

      <template v-if="sec === 'info'">
        <dl class="tr-kv">
          <dt>Nhóm</dt><dd>{{ c.category || '—' }}</dd>
          <dt>Số giờ</dt><dd>{{ num(c.hours) }}</dd>
          <dt>Hạn hoàn thành</dt><dd>{{ c.default_due_days ? `${c.default_due_days} ngày` : 'Theo cấu hình chung' }}</dd>
          <dt>Tự ghi danh</dt><dd>{{ c.self_enroll ? 'Có' : 'Không' }}</dd>
          <dt>Chứng nhận</dt><dd>{{ c.certificate ? 'Có' : 'Không' }}</dd>
          <dt v-if="c.ack_text">Lời xác nhận</dt><dd v-if="c.ack_text" class="tr-pre">{{ c.ack_text }}</dd>
          <dt>Mô tả</dt><dd class="tr-pre">{{ c.description || '—' }}</dd>
          <dt v-if="c.plan_item">Kế hoạch</dt>
          <dd v-if="c.plan_item">
            <button v-if="meta.perms.manage || meta.perms.leader || meta.perms.manager" type="button" class="tr-link" @click="nav.openPlan(c.plan_item.plan_id)">{{ c.plan_item.plan_title }} — {{ c.plan_item.name }}</button>
            <span v-else>{{ c.plan_item.plan_title }} — {{ c.plan_item.name }}</span>
          </dd>
          <dt>Người chấm tự luận</dt><dd>{{ (c.graders || []).map((g) => g.full_name).join(', ') || '—' }}</dd>
        </dl>
        <div v-if="c.can_manage" class="tr-line">
          <UserSelect v-model="graders" multiple placeholder="Chọn người chấm" class="tr-grow" />
          <BaseButton size="sm" variant="secondary" :loading="busy === 'graders'" @click="saveGraders">Lưu người chấm</BaseButton>
        </div>
        <AttachmentsPanel entity="tr_course" :entity-id="c.id" :can-upload="!!c.can_manage" />
        <CommentsPanel entity="tr_course" :entity-id="c.id" />
      </template>

      <template v-else-if="sec === 'lessons'">
        <div v-if="c.can_manage" class="tr-toolbar"><span class="tr-grow" /><BaseButton size="sm" @click="openLesson(null)">Thêm bài học</BaseButton></div>
        <EmptyState v-if="!c.lessons.length" icon="book" title="Chưa có bài học" />
        <div class="tr-list">
          <div v-for="(l, i) in c.lessons" :key="l.id" class="tr-item">
            <div class="tr-grow">
              <strong>{{ i + 1 }}. {{ l.title }}</strong>
              <div class="faint">{{ meta.lesson_kinds[l.kind] }}{{ l.duration_min ? ` · ${l.duration_min} phút` : '' }}{{ l.required ? ' · bắt buộc' : '' }}</div>
              <a v-if="l.file" :href="`/api/files/${l.file.id}`">{{ l.file.original_name }}</a>
              <a v-if="safeUrl(l.url)" :href="safeUrl(l.url)" target="_blank" rel="noopener noreferrer" class="tr-break">{{ l.url }}</a>
            </div>
            <div v-if="c.can_manage" class="tr-acts">
              <BaseButton variant="ghost" size="sm" :disabled="i === 0 || !!busy" aria-label="Đưa lên" @click="move(i, -1)"><AppIcon name="arrowUp" :size="13" /></BaseButton>
              <BaseButton variant="ghost" size="sm" :disabled="i === c.lessons.length - 1 || !!busy" aria-label="Đưa xuống" @click="move(i, 1)"><AppIcon name="arrowDown" :size="13" /></BaseButton>
              <BaseButton variant="secondary" size="sm" @click="openLesson(l)">Sửa</BaseButton>
              <BaseButton variant="ghost" size="sm" @click="removeLesson(l)">Xóa</BaseButton>
            </div>
          </div>
        </div>
      </template>

      <template v-else-if="sec === 'quizzes'">
        <div v-if="c.can_manage" class="tr-toolbar"><span class="tr-grow" /><BaseButton size="sm" @click="openQuiz(null)">Thêm bài kiểm tra</BaseButton></div>
        <EmptyState v-if="!c.quizzes.length" icon="book" title="Chưa có bài kiểm tra" />
        <div class="tr-list">
          <div v-for="z in c.quizzes" :key="z.id" class="tr-item">
            <div class="tr-grow">
              <strong>{{ z.title }}</strong>
              <div class="faint">
                {{ z.question_count }} câu đang dùng · đạt {{ pct(z.pass_percent) }} · {{ z.time_limit_min ? `${z.time_limit_min} phút` : 'không giới hạn giờ' }} ·
                {{ z.max_attempts ? `tối đa ${z.max_attempts} lần` : 'không giới hạn lượt' }}{{ z.required ? ' · bắt buộc' : '' }}
              </div>
            </div>
            <div class="tr-acts">
              <BaseButton variant="secondary" size="sm" @click="bank = z">Câu hỏi</BaseButton>
              <template v-if="c.can_manage">
                <BaseButton variant="secondary" size="sm" @click="openQuiz(z)">Sửa</BaseButton>
                <BaseButton variant="ghost" size="sm" @click="removeQuiz(z)">Xóa</BaseButton>
              </template>
            </div>
          </div>
        </div>
      </template>

      <CourseLearners v-else :course="c" :meta="meta" @changed="load(true)" />

      <CourseFormModal :open="formOpen" :course="c" :meta="meta" @close="formOpen = false" @saved="formOpen = false; load(true)" />
      <LessonFormModal :open="lessonOpen" :course-id="c.id" :lesson="lesson" :meta="meta" @close="lessonOpen = false" @saved="lessonOpen = false; load(true)" />
      <QuizFormModal :open="quizOpen" :course-id="c.id" :quiz="quiz" :meta="meta" @close="quizOpen = false" @saved="quizOpen = false; load(true)" />
      <QuestionBankDrawer :quiz="bank" :can-manage="!!c.can_manage" :meta="meta" @close="bank = null" @changed="load(true)" />
    </template>
  </StateView>
  <ConfirmModal v-bind="bind" @close="box.open = false" @confirm="confirm" />
</template>

<script setup>
import { computed, onMounted, ref } from 'vue';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import EmptyState from '@/components/ui/EmptyState.vue';
import StatTile from '@/components/ui/StatTile.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import SubNav from '@/components/ui/SubNav.vue';
import StateView from '@/components/shared/StateView.vue';
import ConfirmModal from '@/components/shared/ConfirmModal.vue';
import UserSelect from '@/components/shared/UserSelect.vue';
import AttachmentsPanel from '@/components/shared/AttachmentsPanel.vue';
import CommentsPanel from '@/components/shared/CommentsPanel.vue';
import CourseFormModal from './CourseFormModal.vue';
import LessonFormModal from './LessonFormModal.vue';
import QuizFormModal from './QuizFormModal.vue';
import QuestionBankDrawer from './QuestionBankDrawer.vue';
import CourseLearners from './CourseLearners.vue';
import { trainingApi } from '@/api/training';
import { COURSE_TONE, num, pct, safeUrl, useAction, useConfirm, useLoader, useNav } from './trainingShared';

const props = defineProps({ id: { type: Number, required: true }, meta: { type: Object, required: true } });
const nav = useNav();
const { busy, run } = useAction();
const { box, bind, ask, confirm } = useConfirm();
const graders = ref([]);
const formOpen = ref(false);
const lessonOpen = ref(false);
const lesson = ref(null);
const quizOpen = ref(false);
const quiz = ref(null);
const bank = ref(null);

const { data: c, state, message, load } = useLoader(async () => {
  const res = await trainingApi.course(props.id);
  graders.value = (res.graders || []).map((g) => g.user_id);
  return res;
});
const sec = computed(() => (['lessons', 'quizzes', 'learners'].includes(nav.q('sec')) ? nav.q('sec') : 'info'));
const tabs = computed(() => [
  { key: 'info', label: 'Thông tin' },
  { key: 'lessons', label: 'Bài học', count: c.value?.lessons?.length },
  { key: 'quizzes', label: 'Bài kiểm tra', count: c.value?.quizzes?.length },
  { key: 'learners', label: 'Học viên', count: c.value?.stats?.enrolled }
]);

async function act(key, fn, okMsg) {
  const ok = await run(key, fn, okMsg);
  if (ok) load(true);
  return ok;
}
const setStatus = (status, title) => ask({ title, message: c.value.title, run: () => act('status', () => trainingApi.updateCourse(props.id, { status }), 'Đã cập nhật trạng thái') });
const removeCourse = () => ask({
  title: 'Xóa khóa học', message: c.value.title, okText: 'Xóa', danger: true,
  run: async () => {
    const ok = await run('del', () => trainingApi.deleteCourse(props.id), 'Đã xóa khóa học');
    if (ok) nav.go({ tab: 'courses' }, true);
    return ok;
  }
});
const saveGraders = () => act('graders', () => trainingApi.setGraders(props.id, graders.value), 'Đã lưu người chấm');
const openLesson = (l) => { lesson.value = l; lessonOpen.value = true; };
const openQuiz = (z) => { quiz.value = z; quizOpen.value = true; };
function move(i, dir) {
  const ids = c.value.lessons.map((l) => l.id);
  [ids[i], ids[i + dir]] = [ids[i + dir], ids[i]];
  act('move', () => trainingApi.reorderLessons(props.id, ids));
}
const removeLesson = (l) => ask({ title: 'Xóa bài học', message: l.title, okText: 'Xóa', danger: true, run: () => act('del', () => trainingApi.deleteLesson(l.id), 'Đã xóa bài học') });
const removeQuiz = (z) => ask({ title: 'Xóa bài kiểm tra', message: z.title, okText: 'Xóa', danger: true, run: () => act('del', () => trainingApi.deleteQuiz(z.id), 'Đã xóa bài kiểm tra') });

onMounted(() => load());
</script>
