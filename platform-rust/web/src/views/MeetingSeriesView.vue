<template>
  <div>
    <nav class="sd-crumbs" aria-label="Nhánh điều hướng">
      <RouterLink to="/meetings">Lịch họp</RouterLink> › <RouterLink :to="{ path: '/meetings', query: { tab: 'series' } }">Cuộc họp lặp lại</RouterLink>
    </nav>
    <PageHeader :title="s?.title || 'Cuộc họp lặp lại'" :subtitle="s?.rule_text || ''">
      <template v-if="s && (s.perm?.edit || s.perm?.pause || s.perm?.resume || s.perm?.end)" #actions>
        <BaseButton v-if="s.perm.edit" variant="secondary" size="sm" @click="formOpen = true">Sửa quy tắc / mẫu</BaseButton>
        <BaseButton v-if="s.perm.pause" variant="warn" size="sm" @click="pause">Tạm dừng</BaseButton>
        <BaseButton v-if="s.perm.resume" variant="ok" size="sm" :loading="busy" @click="resume">Tiếp tục</BaseButton>
        <BaseButton v-if="s.perm.end" variant="danger" size="sm" @click="openEnd">Kết thúc chuỗi</BaseButton>
      </template>
    </PageHeader>
    <StateView :state="state" :message="error" @retry="load">
      <div v-if="s" class="mt-stack">
        <div class="mt-row">
          <StatusChip :tone="SERIES_TONE[s.status]">{{ s.status_name }}</StatusChip>
          <button v-if="s.next_id && s.next_at" type="button" class="mt-link" @click="openMeeting(s.next_id)">Lần kế tiếp: {{ fmtDateTime(s.next_at) }}</button>
        </div>
        <div v-if="s.status === 'paused'" class="mt-warn">
          <b>Đang tạm dừng</b><template v-if="s.pause_reason">: {{ s.pause_reason }}</template>
        </div>
        <div v-if="s.status === 'ended'" class="mt-warn">
          <b>Đã kết thúc</b><template v-if="s.end_reason">: {{ s.end_reason }}</template>
          <template v-if="s.upcoming_count"> · còn {{ s.upcoming_count }} lần họp lên lịch trước ngày kết thúc</template>
        </div>
        <div class="sd-tiles">
          <StatTile label="Đã họp" :value="s.held_count ?? 0" />
          <StatTile label="Sắp tới" :value="s.upcoming_count ?? 0" />
          <StatTile label="Đã hủy" :value="s.cancelled_count ?? 0" tone="danger" />
          <StatTile label="Trùng phòng" :value="s.issues?.length ?? 0" tone="review" />
        </div>
        <dl class="mt-kv">
          <dt>Loại</dt><dd>{{ s.kind_name }}</dd>
          <template v-if="s.start_date"><dt>Bắt đầu từ</dt><dd>{{ fmtDate(s.start_date) }}</dd></template>
          <dt>Điều kiện kết thúc</dt>
          <dd>{{ s.end_mode === 'until' && s.until_date ? `Đến ${fmtDate(s.until_date)}` : s.end_mode === 'count' && s.count_limit ? `Sau ${s.count_limit} lần` : 'Không thời hạn' }}</dd>
          <dt>Ngày nghỉ lễ</dt><dd>{{ s.skip_holidays ? 'Bỏ qua ngày lễ' : 'Vẫn họp' }}</dd>
          <dt>Địa điểm</dt><dd>{{ s.place || '—' }}</dd>
          <dt>Chủ trì</dt><dd>{{ s.chair_name || s.chair_text || '—' }}</dd>
          <dt>Thư ký</dt><dd>{{ s.secretary_name || '—' }}</dd>
          <template v-if="s.department_name"><dt>Đơn vị tổ chức</dt><dd>{{ s.department_name }}</dd></template>
          <dt>Thành phần</dt>
          <dd>
            {{ s.member_count }} người
            <template v-if="s.all_staff"> · toàn cơ quan</template>
            <template v-if="s.role_names?.length"> · vai trò: {{ s.role_names.join(', ') }}</template>
            <template v-if="s.dept_names?.length"> · phòng: {{ s.dept_names.join(', ') }}</template>
          </dd>
          <template v-if="s.guests"><dt>Khách mời</dt><dd class="mt-pre">{{ s.guests }}</dd></template>
          <template v-if="s.agenda"><dt>Nội dung</dt><dd class="mt-pre">{{ s.agenda }}</dd></template>
          <dt>Người tạo</dt><dd>{{ s.created_by_name || '—' }}</dd>
        </dl>

        <template v-if="s.issues?.length">
          <h4 class="mt-h">Lần họp chưa bố trí được phòng</h4>
          <div v-for="i in s.issues" :key="i.id" class="mt-warn">
            <button type="button" class="mt-link" @click="openMeeting(i.meeting_id)">{{ fmtDateTime(i.start_at) }}</button>
            — {{ i.detail }}<template v-if="i.conflict_title"> ({{ i.conflict_title }})</template>
          </div>
        </template>

        <template v-for="g in groups" :key="g.key">
          <h4 class="mt-h">{{ g.label }} ({{ (s[g.key] || []).length }})</h4>
          <p v-if="!(s[g.key] || []).length" class="faint">Không có.</p>
          <div v-for="m in s[g.key] || []" :key="m.id" class="mt-card mt-between">
            <div>
              <button type="button" class="mt-link" @click="openMeeting(m.id)">{{ whenText(m) }}</button>
              <div class="faint">{{ m.room_name || m.location || '—' }}</div>
              <div v-if="m.status === 'cancelled' && m.cancel_reason" class="faint">Lý do hủy: {{ m.cancel_reason }}</div>
            </div>
            <div class="mt-row">
              <StatusChip v-if="m.status === 'cancelled'" tone="cancelled">Đã hủy</StatusChip>
              <StatusChip v-if="m.series_detached" tone="info">Sửa riêng</StatusChip>
              <StatusChip v-if="m.issue_open" tone="review">Chưa có phòng</StatusChip>
              <span v-if="g.key === 'past'" class="faint">
                Có mặt {{ m.present_count }} · muộn {{ m.late_count }} · vắng {{ m.absent_count }} · {{ m.conclusion_count }} kết luận<template v-if="m.has_minutes"> · có biên bản</template>
              </span>
              <span v-else class="faint">{{ m.member_count }} người · {{ m.decline_count }} báo vắng</span>
            </div>
          </div>
        </template>
      </div>
    </StateView>

  <ConfirmModal v-bind="confirm.bind.value" @close="confirm.close" @confirm="confirm.confirm" />
  <ConfirmModal :open="endOpen" title="Kết thúc cuộc họp lặp lại" ok-text="Kết thúc và hủy các lần sau" danger reason-mode="required" :loading="busy" @close="endOpen = false" @confirm="doEnd">
    <div class="field-group">
      <label for="se-from">Hủy các lần họp từ ngày</label>
      <input id="se-from" v-model="endFrom" type="date" class="mt-input" :min="todayIso()" />
    </div>
  </ConfirmModal>
    <MeetingFormModal :open="formOpen" mode="series" :series="s" :meta="meta" @close="formOpen = false" @saved="onSaved" />
    <SeriesResultModal />
  </div>
</template>

<script setup>
import { computed, onMounted, ref, watch } from 'vue';
import { RouterLink, useRoute, useRouter } from 'vue-router';
import { useDirectoryStore } from '@/stores/directory';
import PageHeader from '@/components/ui/PageHeader.vue';
import MeetingFormModal from './meetings/MeetingFormModal.vue';
import SeriesResultModal from './meetings/SeriesResultModal.vue';
import './meetings/meetings.css';
import { meetingsApi } from '@/api/meetings';
import { fmtDate, fmtDateTime, todayIso } from '@/utils/format';
import StatTile from '@/components/ui/StatTile.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import StateView from '@/components/shared/StateView.vue';
import ConfirmModal from '@/components/shared/ConfirmModal.vue';
import { SERIES_TONE, showSeriesResult, useAct, useConfirm, whenText } from './meetings/util';

const route = useRoute();
const router = useRouter();
const dir = useDirectoryStore();
const seriesId = computed(() => Number(route.params.sid) || null);
const meta = ref({ kinds: {}, perms: {}, rooms: [], series: {} });
const formOpen = ref(false);
const openMeeting = (id) => router.push(`/meetings/${id}`);
const { busy, run, toast } = useAct();
const confirm = useConfirm();

const groups = [{ key: 'upcoming', label: 'Các lần sắp tới' }, { key: 'past', label: 'Các lần đã qua' }];
const s = ref(null);
const loading = ref(false);
const error = ref('');
const errorStatus = ref(0);
const endOpen = ref(false);
const endFrom = ref(todayIso());

const state = computed(() => {
  if (loading.value && !s.value) return 'loading';
  if (errorStatus.value === 403) return 'forbidden';
  if (errorStatus.value === 404) return 'not-found';
  return error.value ? 'error' : 'ready';
});

async function load() {
  const id = seriesId.value;
  if (!id) return;
  loading.value = true;
  error.value = '';
  errorStatus.value = 0;
  if (s.value?.id !== id) s.value = null;
  try {
    const r = await meetingsApi.seriesDetail(id);
    if (seriesId.value === id) s.value = r;
  } catch (e) {
    if (seriesId.value !== id) return;
    s.value = null;
    error.value = e.message;
    errorStatus.value = e.status;
  } finally {
    loading.value = false;
  }
}
watch(seriesId, () => { if (route.path === `/meetings/series/${seriesId.value}`) load(); }, { immediate: true });
function onSaved() {
  formOpen.value = false;
  load();
}
onMounted(async () => {
  dir.load();
  try {
    const x = await meetingsApi.meta();
    meta.value = { ...x, perms: x?.perms || {}, rooms: x?.rooms || [] };
  } catch (e) {
    toast.push(e.message, 'danger');
  }
});

function pause() {
  const id = s.value.id;
  confirm.ask({
    title: 'Tạm dừng cuộc họp lặp lại',
    message: `${s.value.upcoming_count || 0} lần họp chưa diễn ra sẽ được gỡ khỏi lịch và thông báo cho thành phần.`,
    okText: 'Tạm dừng',
    reasonMode: 'optional',
    reasonLabel: 'Lý do tạm dừng'
  }, async (reason) => {
    const r = await run(() => meetingsApi.pauseSeries(id, reason));
    if (r) {
      toast.push(`Đã tạm dừng, gỡ ${r.removed ?? 0} lần họp sắp tới.`, 'ok');
      load();
    }
    return r;
  });
}
function resume() {
  confirm.ask({
    title: 'Tiếp tục chuỗi họp',
    message: `Hệ thống sẽ tạo lại lịch trong ${s.value.horizon_days ?? '—'} ngày tới theo quy tắc chuỗi.`,
    okText: 'Tiếp tục'
  }, async () => {
    const r = await run(() => meetingsApi.resumeSeries(s.value.id));
    if (r) {
      const text = `Đã tiếp tục: thêm ${r.created ?? 0} lần họp, trùng phòng ${r.conflicts?.length || 0}.`;
      if (r.conflicts?.length) showSeriesResult({ title: 'Tiếp tục chuỗi họp', summary: text, conflicts: r.conflicts });
      else toast.push(text, 'ok', 6000);
      load();
    }
    return r;
  });
}
function openEnd() { endFrom.value = todayIso(); endOpen.value = true; }
async function doEnd(reason) {
  const ok = await run(() => meetingsApi.endSeries(s.value.id, { from_date: endFrom.value, reason }), 'Đã kết thúc cuộc họp lặp lại');
  if (!ok) return;
  endOpen.value = false;
  load();
}
</script>

<style scoped>
.sd-crumbs { font-size: 12.5px; color: var(--ink-faint); margin-bottom: 6px; }
.sd-tiles { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 8px; }
@media (max-width: 600px) { .sd-tiles { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
</style>
