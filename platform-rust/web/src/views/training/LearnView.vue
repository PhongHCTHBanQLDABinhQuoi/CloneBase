<template>
  <BaseButton variant="ghost" size="sm" @click="nav.go({ tab: nav.q('tab') })"><AppIcon name="arrowLeft" :size="14" /><span>Quay lại</span></BaseButton>

  <StateView :state="state" :message="message" @retry="load">
    <template v-if="d">
      <div class="tr-head">
        <div class="tr-grow">
          <h2>{{ d.course.title }}</h2>
          <div class="faint">{{ [d.course.code, meta.course_kinds[d.course.kind], d.course.hours ? `${num(d.course.hours)} giờ` : ''].filter(Boolean).join(' · ') }}</div>
        </div>
        <div class="tr-acts">
          <BaseButton v-if="d.staff" variant="secondary" size="sm" @click="nav.openCourse(d.course.id)">Quản lý khóa</BaseButton>
          <BaseButton v-if="!d.enrolled && d.course.self_enroll && d.course.status === 'published'" variant="ok" :loading="busy === 'enroll'" @click="enroll">Đăng ký tham gia</BaseButton>
          <BaseButton v-if="d.enrollment?.status === 'completed' && d.enrollment.certificate_no" size="sm" @click="certId = d.enrollment.id">Chứng nhận</BaseButton>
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
      </div>

      <h3 class="tr-h">Bài học ({{ d.lessons.length }})</h3>
      <div class="tr-list">
        <div v-for="(l, i) in d.lessons" :key="l.id" class="tr-item tr-col">
          <div class="tr-line">
            <button type="button" class="tr-link tr-grow" :aria-expanded="openId === l.id" @click="openId = openId === l.id ? null : l.id">{{ i + 1 }}. {{ l.title }}</button>
            <span class="faint">{{ meta.lesson_kinds[l.kind] }}{{ l.required ? ' · bắt buộc' : '' }}</span>
            <StatusChip v-if="l.done" tone="done">Đã học</StatusChip>
          </div>
          <template v-if="openId === l.id">
            <p v-if="!d.enrolled && !d.staff" class="faint">Đăng ký khóa học để xem nội dung.</p>
            <template v-else>
              <p v-if="l.body" class="tr-pre">{{ l.body }}</p>
              <a v-if="safeUrl(l.url)" :href="safeUrl(l.url)" target="_blank" rel="noopener noreferrer" class="tr-break">{{ l.url }}</a>
              <div v-if="l.file" class="tr-line">
                <a :href="`/api/files/${l.file.id}`">{{ l.file.original_name }}</a>
                <a v-if="/^(application\/pdf|image\/|video\/)/.test(l.file.mime || '')" :href="`/api/files/${l.file.id}?inline=1`" target="_blank" rel="noopener">Xem</a>
              </div>
              <div v-if="canStudy && !l.done" class="tr-acts">
                <BaseButton size="sm" variant="ok" :loading="busy === `l${l.id}`" @click="done(l)">Đánh dấu đã học</BaseButton>
              </div>
            </template>
          </template>
        </div>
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
              {{ z.attempts_left === null ? 'không giới hạn lượt' : `còn ${z.attempts_left} lượt` }}{{ z.required ? ' · bắt buộc' : '' }}
            </div>
            <p v-if="z.description" class="tr-pre">{{ z.description }}</p>
            <div v-for="a in z.attempts" :key="a.id" class="tr-line">
              <button type="button" class="tr-link" @click="nav.openAttempt(a.id)">Lần {{ a.attempt_no }} — {{ ATTEMPT_STATUS[a.status] || a.status }}</button>
              <span class="faint tabular">{{ fmtDateTime(a.submitted_at || a.started_at) }}{{ a.percent !== null && a.percent !== undefined ? ` · ${pct(a.percent)}` : '' }}</span>
            </div>
            <div v-if="d.enrolled && d.course.status === 'published' && (z.in_progress || z.attempts_left !== 0) && z.question_count" class="tr-acts">
              <BaseButton size="sm" :loading="busy === `q${z.id}`" @click="start(z)">{{ z.in_progress ? 'Làm tiếp' : 'Bắt đầu làm bài' }}</BaseButton>
            </div>
          </div>
        </div>
      </template>

      <div v-if="d.can_ack" class="tr-item tr-col">
        <p class="tr-pre">{{ d.course.ack_text || 'Tôi xác nhận đã đọc và hiểu nội dung tài liệu này.' }}</p>
        <div class="tr-acts"><BaseButton variant="ok" @click="ack">Xác nhận đã đọc</BaseButton></div>
      </div>
      <div v-else-if="d.enrollment?.ack_at" class="faint">Đã xác nhận đọc lúc {{ fmtDateTime(d.enrollment.ack_at) }}.</div>
    </template>
  </StateView>
  <CertificateModal :enrollment-id="certId" @close="certId = null" />
  <ConfirmModal v-bind="bind" @close="box.open = false" @confirm="confirm" />
</template>

<script setup>
import { computed, onMounted, ref } from 'vue';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import StateView from '@/components/shared/StateView.vue';
import ConfirmModal from '@/components/shared/ConfirmModal.vue';
import CertificateModal from './CertificateModal.vue';
import { fmtDate, fmtDateTime } from '@/utils/format';
import { trainingApi } from '@/api/training';
import { ATTEMPT_STATUS, enrChip, num, pct, safeUrl, useAction, useConfirm, useLoader, useNav } from './trainingShared';

const props = defineProps({ id: { type: Number, required: true }, meta: { type: Object, required: true } });
const emit = defineEmits(['changed']);
const nav = useNav();
const { busy, run } = useAction();
const { box, bind, ask, confirm } = useConfirm();
const openId = ref(null);
const certId = ref(null);
const { data: d, state, message, load } = useLoader(() => trainingApi.learn(props.id));
// Khớp điều kiện máy chủ: đã ghi danh, khóa đang mở hoặc đã hoàn thành.
const canStudy = computed(() => d.value?.enrolled && (d.value.course.status === 'published' || d.value.enrollment?.status === 'completed'));

async function act(key, fn, okMsg) {
  const ok = await run(key, fn, okMsg);
  if (ok) {
    load(true);
    emit('changed');
  }
  return ok;
}
const enroll = () => act('enroll', () => trainingApi.selfEnroll(props.id), 'Đã đăng ký khóa học');
const done = (l) => act(`l${l.id}`, () => trainingApi.lessonDone(props.id, l.id), 'Đã ghi nhận');
const ack = () => ask({ title: 'Xác nhận đã đọc', message: d.value.course.title, run: () => act('ack', () => trainingApi.ack(props.id), 'Đã xác nhận') });

function start(z) {
  const go = async () => {
    let aid = z.in_progress;
    const ok = await run(`q${z.id}`, async () => { aid = (await trainingApi.startAttempt(z.id)).id; });
    if (ok) nav.openAttempt(aid);
    return ok;
  };
  if (z.in_progress || !z.time_limit_min) go();
  else ask({ title: 'Bắt đầu làm bài', message: `Bài có giới hạn ${z.time_limit_min} phút, tính giờ ngay khi bắt đầu.`, okText: 'Bắt đầu', run: go });
}

onMounted(() => load());
</script>
