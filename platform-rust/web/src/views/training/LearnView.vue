<template>
  <BaseButton variant="ghost" size="sm" @click="nav.go({ tab: nav.q('tab') })">
    <AppIcon name="arrowLeft" :size="14" /><span>Quay lại</span>
  </BaseButton>

  <StateView :state="state" :message="message" @retry="load">
    <template v-if="d">
      <div class="tr-head">
        <div class="tr-grow">
          <h2>{{ d.course.title }}</h2>
          <div class="faint">
            {{ [d.course.code, meta.course_kinds[d.course.kind], d.course.hours ? `${num(d.course.hours)} giờ` : ''].filter(Boolean).join(' · ') }}
          </div>
        </div>
        <div class="tr-acts">
          <BaseButton v-if="d.staff && meta.perms?.manage" variant="secondary" size="sm" @click="nav.openCourse(d.course.id)">
            Quản lý khóa
          </BaseButton>
          <BaseButton
            v-if="!d.enrolled && d.course.self_enroll && d.course.status === 'published'"
            variant="ok"
            :loading="busy === 'enroll'"
            @click="enroll"
          >
            Đăng ký tham gia
          </BaseButton>
          <BaseButton v-if="d.enrollment?.status === 'completed' && d.enrollment.certificate_no" size="sm" @click="certId = d.enrollment.id">
            Chứng nhận
          </BaseButton>
        </div>
      </div>

      <p v-if="d.course.description" class="tr-pre">{{ d.course.description }}</p>

      <div v-if="d.enrollment" class="tr-item tr-col">
        <div class="tr-line">
          <StatusChip :tone="enrChip(d.enrollment, meta).tone">{{ enrChip(d.enrollment, meta).label }}</StatusChip>
          <span class="faint">Hạn {{ fmtDate(d.enrollment.due_date) }}</span>
          <span class="tr-grow" />
          <span class="tabular">{{ pct(d.enrollment.progress_pct || 0) }}</span>
        </div>
        <span class="tr-bar"><span :style="{ width: `${d.enrollment.progress_pct || 0}%` }" /></span>
        <div class="faint">{{ completionHint }}</div>
      </div>

      <!-- Bố cục 2 cột: mục lục bên trái + nội dung bài học bên phải -->
      <div v-if="d.lessons.length" class="trl-grid">
        <aside class="trl-nav" aria-label="Mục lục bài học">
          <div class="trl-nav-title">Bài học ({{ d.lessons.length }})</div>
          <button
            v-for="(l, i) in d.lessons"
            :key="l.id"
            type="button"
            :class="['trl-nav-item', { active: activeLesson?.id === l.id, done: l.done }]"
            @click="selectLesson(l.id)"
          >
            <span class="trl-dot" :aria-label="l.done ? 'Đã học' : 'Chưa học'">{{ l.done ? '✓' : i + 1 }}</span>
            <span class="trl-nav-txt">
              <span class="trl-nav-name">{{ l.title }}</span>
              <span class="faint">
                {{ meta.lesson_kinds[l.kind] || l.kind }}
                <template v-if="l.duration_min"> · {{ l.duration_min }} phút</template>
                · {{ l.required ? 'bắt buộc' : 'tùy chọn' }}
              </span>
            </span>
          </button>
        </aside>

        <section v-if="activeLesson" class="trl-pane">
          <div class="tr-line" style="margin-bottom: 10px">
            <h3 style="margin: 0; font-size: 16px" class="tr-grow">{{ activeLesson.title }}</h3>
            <StatusChip v-if="activeLesson.done" tone="done">Đã học</StatusChip>
            <StatusChip v-else :tone="activeLesson.required ? 'review' : 'todo'">
              {{ activeLesson.required ? 'Bắt buộc' : 'Tùy chọn' }}
            </StatusChip>
          </div>

          <p v-if="!d.enrolled && !d.staff" class="faint">Đăng ký khóa học để xem nội dung bài học.</p>
          <template v-else>
            <p v-if="activeLesson.body" class="tr-pre">{{ activeLesson.body }}</p>

            <div v-if="safeUrl(activeLesson.url)" class="trl-link-box">
              <div class="faint" style="margin-bottom: 6px">Mở liên kết, đọc xong quay lại bấm “Đánh dấu đã học”.</div>
              <div class="tr-acts" style="margin-bottom: 6px">
                <a :href="safeUrl(activeLesson.url)" target="_blank" rel="noopener noreferrer" class="trl-open-btn">
                  <AppIcon name="external" :size="14" />
                  <span>Mở liên kết</span>
                </a>
              </div>
              <a :href="safeUrl(activeLesson.url)" target="_blank" rel="noopener noreferrer" class="tr-break tr-link">
                {{ activeLesson.url }}
              </a>
            </div>

            <template v-if="activeLesson.file">
              <!-- Nhúng PDF ngay trong trang (chính sách 'self') -->
              <div v-if="isPdf(activeLesson.file)" class="trl-media">
                <iframe
                  :src="`/api/files/${activeLesson.file.id}?inline=1`"
                  :title="activeLesson.file.original_name"
                  class="trl-pdf"
                />
              </div>
              <!-- Trình phát video MP4 nhúng sẵn của trình duyệt -->
              <div v-else-if="isVideo(activeLesson.file)" class="trl-media">
                <video
                  controls
                  preload="metadata"
                  class="trl-video"
                  :src="`/api/files/${activeLesson.file.id}?inline=1`"
                />
              </div>
              <!-- Ảnh -->
              <div v-else-if="isImage(activeLesson.file)" class="trl-media">
                <img :src="`/api/files/${activeLesson.file.id}?inline=1`" :alt="activeLesson.file.original_name" class="trl-img" />
              </div>

              <div class="tr-line trl-file-bar">
                <AppIcon name="paperclip" :size="14" />
                <a :href="`/api/files/${activeLesson.file.id}`" class="tr-link">{{ activeLesson.file.original_name }}</a>
                <span v-if="activeLesson.file.size" class="faint tabular">({{ fmtSize(activeLesson.file.size) }})</span>
                <a
                  v-if="isPdf(activeLesson.file) || isVideo(activeLesson.file) || isImage(activeLesson.file)"
                  :href="`/api/files/${activeLesson.file.id}?inline=1`"
                  target="_blank"
                  rel="noopener"
                  class="faint"
                  style="margin-left: auto"
                >Mở tab mới</a>
              </div>
            </template>

            <div v-if="canStudy && !activeLesson.done" class="tr-acts" style="margin-top: 14px">
              <BaseButton size="sm" variant="ok" :loading="busy === `l${activeLesson.id}`" @click="done(activeLesson)">
                Đánh dấu đã học
              </BaseButton>
            </div>
          </template>
        </section>
      </div>

      <template v-if="d.quizzes.length">
        <h3 class="tr-h">Bài kiểm tra</h3>
        <div class="tr-list">
          <div v-for="z in d.quizzes" :key="z.id" class="tr-item tr-col">
            <div class="tr-line">
              <strong class="tr-grow">{{ z.title }}</strong>
              <StatusChip v-if="z.passed" tone="done">Đạt</StatusChip>
            </div>
            <div class="faint">
              {{ z.question_count }} câu · đạt từ {{ pct(z.pass_percent) }} · {{ z.time_limit_min ? `${z.time_limit_min} phút` : 'không giới hạn giờ' }} ·
              {{ z.attempts_left === null ? 'không giới hạn lượt' : `còn ${z.attempts_left} lượt` }}{{ z.required ? ' · bắt buộc' : ' · tùy chọn' }}
            </div>
            <p v-if="z.description" class="tr-pre">{{ z.description }}</p>
            <div v-for="a in z.attempts" :key="a.id" class="tr-line">
              <button type="button" class="tr-link" @click="nav.openAttempt(a.id)">Lần {{ a.attempt_no }} — {{ ATTEMPT_STATUS[a.status] || a.status }}</button>
              <span class="faint tabular">{{ fmtDateTime(a.submitted_at || a.started_at) }}{{ a.percent !== null && a.percent !== undefined ? ` · ${pct(a.percent)}` : '' }}</span>
            </div>
            <div v-if="d.enrolled && d.course.status === 'published' && (z.in_progress || z.attempts_left !== 0) && z.question_count" class="tr-acts">
              <BaseButton size="sm" :loading="busy === `q${z.id}`" @click="start(z)">
                {{ z.in_progress ? 'Làm tiếp' : (z.attempts?.length ? 'Làm lại' : 'Bắt đầu làm bài') }}
              </BaseButton>
            </div>
          </div>
        </div>
      </template>

      <div v-if="d.enrollment?.ack_at" class="faint" style="margin-top: 12px">Đã xác nhận đọc lúc {{ fmtDateTime(d.enrollment.ack_at) }}.</div>
      <div v-else-if="d.course.kind === 'policy' && d.enrolled" class="tr-item tr-col" style="margin-top: 12px">
        <p class="tr-pre">{{ d.course.ack_text || 'Tôi xác nhận đã đọc và hiểu nội dung tài liệu này.' }}</p>
        <div class="tr-acts">
          <BaseButton variant="ok" :disabled="!d.can_ack" @click="ack">Xác nhận đã đọc</BaseButton>
          <span v-if="!d.can_ack" class="faint">Đọc hết tài liệu bắt buộc và đạt câu hỏi kiểm tra trước khi xác nhận.</span>
        </div>
      </div>

      <div v-if="d.enrolled || d.staff" style="margin-top: 16px">
        <h3 class="tr-h">Hỏi đáp</h3>
        <CourseReviews :course-id="d.course.id" :status="d.enrollment?.status || ''" />
        <CommentsPanel entity="tr_course" :entity-id="d.course.id" />
      </div>
    </template>
  </StateView>
  <CertificateModal :enrollment-id="certId" @close="certId = null" />
  <ConfirmModal v-bind="bind" @close="box.open = false" @confirm="confirm" />
</template>

<script setup>
import { computed, onMounted, ref, watch } from 'vue';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import StateView from '@/components/shared/StateView.vue';
import CommentsPanel from '@/components/shared/CommentsPanel.vue';
import ConfirmModal from '@/components/shared/ConfirmModal.vue';
import CertificateModal from './CertificateModal.vue';
import CourseReviews from './CourseReviews.vue';
import { fmtDate, fmtDateTime, fmtSize } from '@/utils/format';
import { trainingApi } from '@/api/training';
import { ATTEMPT_STATUS, enrChip, num, pct, safeUrl, useAction, useConfirm, useLoader, useNav } from './trainingShared';

const props = defineProps({ id: { type: Number, required: true }, meta: { type: Object, required: true } });
const emit = defineEmits(['changed']);
const nav = useNav();
const { busy, run } = useAction();
const { box, bind, ask, confirm } = useConfirm();
const selectedLessonId = ref(Number(nav.q('lesson')) || null);
const certId = ref(null);
const { data: d, state, message, load } = useLoader(() => trainingApi.learn(props.id));
const canStudy = computed(() => d.value?.enrolled && (d.value.course.status === 'published' || d.value.enrollment?.status === 'completed'));

const isPdf = (f) => f?.mime === 'application/pdf' || /\.pdf$/i.test(f?.original_name || '');
const isVideo = (f) => f?.mime === 'video/mp4' || /\.mp4$/i.test(f?.original_name || '');
const isImage = (f) => /^image\//.test(f?.mime || '');

const activeLesson = computed(() => {
  const list = d.value?.lessons || [];
  if (!list.length) return null;
  if (selectedLessonId.value) {
    const found = list.find((l) => l.id === selectedLessonId.value);
    if (found) return found;
  }
  return list.find((l) => !l.done) || list[0];
});

const completionHint = computed(() => {
  const e = d.value?.enrollment;
  if (!e) return '';
  if (e.status === 'completed' && e.completed_at) {
    return `Hoàn thành lúc ${fmtDateTime(e.completed_at)}.`;
  }
  const parts = ['Hoàn thành các bài học bắt buộc'];
  if ((d.value?.quizzes || []).some((z) => z.required)) parts.push('đạt các bài kiểm tra bắt buộc');
  if (d.value?.course?.kind === 'policy' || d.value?.can_ack) parts.push('xác nhận đã đọc');
  return `${parts.join(', ')} để hoàn thành khóa.`;
});

function selectLesson(lid) {
  selectedLessonId.value = lid;
  nav.go({ tab: nav.q('tab'), learn: props.id, lesson: lid }, true);
}

watch(() => nav.q('lesson'), (v) => {
  const n = Number(v);
  if (n > 0) selectedLessonId.value = n;
});

async function act(key, fn, okMsg) {
  const ok = await run(key, fn, okMsg);
  if (ok) {
    load(true);
    emit('changed');
  }
  return ok;
}
const enroll = () => act('enroll', () => trainingApi.selfEnroll(props.id), 'Đã đăng ký khóa học');
const done = (l) => act(`l${l.id}`, () => trainingApi.lessonDone(props.id, l.id), (r) => (r?.status === 'completed' ? 'Bạn đã hoàn thành khóa học!' : 'Đã ghi nhận bài học'));
const ack = () => ask({ title: 'Xác nhận đã đọc', message: d.value.course.title, run: () => act('ack', () => trainingApi.ack(props.id), 'Đã xác nhận') });

function start(z) {
  const go = async () => {
    let aid = z.in_progress;
    const ok = await run(`q${z.id}`, async () => { aid = (await trainingApi.startAttempt(z.id)).id; });
    if (ok) nav.openAttempt(aid);
    return ok;
  };
  if (z.in_progress) { go(); return; }
  const nextNo = (z.attempts?.length || 0) + 1;
  const parts = [`Lượt thứ ${nextNo}`, `${z.question_count} câu hỏi`];
  if (z.time_limit_min) parts.push(`thời gian ${z.time_limit_min} phút tính ngay khi bắt đầu`);
  ask({ title: 'Bắt đầu làm bài', message: `${parts.join(', ')}. Sẵn sàng làm bài?`, okText: 'Bắt đầu', run: go });
}

onMounted(() => load());
</script>

<style scoped>
.trl-grid { display: grid; grid-template-columns: 280px minmax(0, 1fr); gap: 14px; margin: 14px 0; align-items: start; }
.trl-nav { border: 1px solid var(--border); border-radius: var(--r-sm); background: var(--surface); overflow: hidden; }
.trl-nav-title { padding: 10px 12px; font-weight: 700; font-size: 13px; border-bottom: 1px solid var(--border); background: var(--surface-2); }
.trl-nav-item { display: flex; align-items: flex-start; gap: 9px; width: 100%; border: 0; border-bottom: 1px solid var(--border); background: transparent; padding: 10px 12px; text-align: left; color: var(--ink); cursor: pointer; }
.trl-nav-item:last-child { border-bottom: 0; }
.trl-nav-item.active { background: var(--accent-soft); }
.trl-dot { width: 22px; height: 22px; border-radius: 50%; border: 1px solid var(--border-strong); display: inline-grid; place-items: center; font-size: 11px; font-weight: 700; flex-shrink: 0; margin-top: 1px; }
.trl-nav-item.done .trl-dot { background: var(--ok-soft); border-color: var(--ok); color: var(--ok); }
.trl-nav-txt { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.trl-nav-name { font-size: 13px; font-weight: 600; overflow-wrap: anywhere; }
.trl-pane { border: 1px solid var(--border); border-radius: var(--r-sm); background: var(--surface); padding: 16px; min-width: 0; }
.trl-link-box { padding: 10px 12px; border: 1px solid var(--border); border-radius: var(--r-sm); background: var(--surface-2); margin: 10px 0; }
.trl-open-btn { display: inline-flex; align-items: center; gap: 6px; padding: 6px 12px; border-radius: var(--r-sm); border: 1px solid var(--accent); background: var(--accent-soft); color: var(--accent); font-size: 13px; font-weight: 600; text-decoration: none; }
.trl-open-btn:hover { opacity: 0.9; }
.trl-media { margin: 10px 0; border: 1px solid var(--border); border-radius: var(--r-sm); overflow: hidden; background: var(--surface-2); }
.trl-pdf { display: block; width: 100%; height: 68vh; min-height: 440px; border: 0; background: #fff; }
.trl-video { display: block; width: 100%; max-height: 62vh; background: #000; }
.trl-img { display: block; max-width: 100%; max-height: 65vh; margin: 0 auto; }
.trl-file-bar { margin-top: 8px; padding: 8px 10px; border-radius: var(--r-sm); background: var(--surface-2); }
@media (max-width: 820px) { .trl-grid { grid-template-columns: 1fr; } }
</style>
