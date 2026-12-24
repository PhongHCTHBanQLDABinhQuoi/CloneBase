<template>
  <div>
    <RecruitCampaignPicker>
      <BaseButton v-if="canCreate" size="sm" @click="newSchedule">
        <AppIcon name="plus" :size="15" />
        <span>Lập lịch</span>
      </BaseButton>
    </RecruitCampaignPicker>

    <EmptyState
      v-if="!rc.allCampaigns.length"
      icon="calendar"
      title="Chưa có đợt tuyển dụng nào"
      description="Lịch kiểm tra, phỏng vấn được lập theo từng đợt tuyển dụng."
    />
    <EmptyState v-else-if="!rc.selectedId" icon="calendar" title="Chọn một đợt tuyển dụng" description="Chọn đợt ở ô phía trên để xem lịch kiểm tra, phỏng vấn của đợt đó." />

    <template v-else>
      <SkeletonBlock v-if="rc.ctxLoading" :count="3" :height="58" />

      <div v-else-if="rc.ctxError" class="error-banner" role="alert">
        <span><strong>Không tải được lịch của đợt:</strong> {{ rc.ctxError }}</span>
        <BaseButton variant="secondary" size="sm" @click="rc.loadCtx()">Thử lại</BaseButton>
      </div>

      <EmptyState
        v-else-if="rc.candsDenied"
        icon="shield"
        title="Bạn không đủ quyền xem lịch của đợt này"
        description="Lịch kiểm tra, phỏng vấn có danh sách ứng viên nên chỉ người có quyền quản lý tuyển dụng và thành viên hội đồng của đợt được xem."
      />

      <template v-else-if="rc.ctx">
        <FilterBar v-model="search" placeholder="Tìm theo nội dung, địa điểm, ứng viên..." />

        <EmptyState
          v-if="!filtered.length"
          icon="calendar"
          :title="rc.schedules.length ? 'Không có lịch phù hợp từ khóa' : 'Đợt chưa có lịch kiểm tra, phỏng vấn'"
          :description="rc.schedules.length ? 'Đổi từ khóa tìm kiếm.' : (canCreate ? 'Lập lịch để phân công người chấm và mời ứng viên.' : 'Thư ký hội đồng hoặc người quản lý tuyển dụng sẽ lập lịch.')"
        >
          <template #action>
            <BaseButton v-if="rc.schedules.length" variant="secondary" size="sm" @click="search = ''">Xóa từ khóa</BaseButton>
            <BaseButton v-else-if="canCreate" size="sm" @click="newSchedule">
              <AppIcon name="plus" :size="15" />
              <span>Lập lịch</span>
            </BaseButton>
          </template>
        </EmptyState>

        <DataTable v-else :columns="columns" :rows="filtered" :selected-key="drawerOpen ? detailId : null" @row-click="openDetail">
          <template #cell-title="{ row }">
            <div class="rc-cell-primary">{{ row.title }}</div>
            <div class="faint rc-cell-sub">{{ row.round_name || 'Không gắn vòng' }}</div>
          </template>
          <template #cell-start_at="{ row }"><span class="tabular">{{ scheduleSpan(row) }}</span></template>
          <template #cell-location="{ row }">{{ row.location || '—' }}</template>
          <template #cell-candidates="{ row }"><span class="tabular">{{ row.candidates?.length || 0 }}</span></template>
          <template #cell-graders="{ row }">
            <span v-if="row.graders?.length">{{ row.graders.map((g) => g.full_name).join(', ') }}</span>
            <StatusChip v-else tone="review">Chưa phân công</StatusChip>
          </template>
        </DataTable>
      </template>
    </template>

    <DetailDrawer :open="drawerOpen && !!detail" :title="detail?.title || 'Chi tiết lịch'" :width="560" @close="drawerOpen = false">
      <template #header>
        <div>
          <h3 style="font-size: 17px; font-weight: 700; margin: 0">{{ detail?.title || 'Chi tiết lịch' }}</h3>
          <div v-if="detail" class="rc-chips" style="margin-top: 6px">
            <span class="faint tabular">{{ scheduleSpan(detail) }}</span>
            <StatusChip v-if="isPast(detail)" tone="todo">Đã qua</StatusChip>
            <StatusChip v-else tone="accent">Sắp diễn ra</StatusChip>
          </div>
        </div>
      </template>

      <div v-if="detail">
        <div class="rc-kv-list">
          <div class="rc-kv"><span class="rc-kv-k">Đợt tuyển dụng</span><span class="rc-kv-v">{{ rc.ctx?.title }}</span></div>
          <div class="rc-kv"><span class="rc-kv-k">Vòng</span><span class="rc-kv-v">{{ detail.round_name || 'Không gắn vòng' }}</span></div>
          <div class="rc-kv"><span class="rc-kv-k">Bắt đầu</span><span class="rc-kv-v tabular">{{ fmtDateTime(detail.start_at) }}</span></div>
          <div v-if="detail.end_at" class="rc-kv"><span class="rc-kv-k">Kết thúc</span><span class="rc-kv-v tabular">{{ fmtDateTime(detail.end_at) }}</span></div>
          <div class="rc-kv"><span class="rc-kv-k">Địa điểm</span><span class="rc-kv-v">{{ detail.location || '—' }}</span></div>
          <div v-if="detail.note" class="rc-kv"><span class="rc-kv-k">Ghi chú</span><span class="rc-kv-v">{{ detail.note }}</span></div>
          <div v-if="detail.council_notified_at" class="rc-kv"><span class="rc-kv-k">Đã báo hội đồng</span><span class="rc-kv-v mono">{{ fmtDateTime(detail.council_notified_at) }}</span></div>
          <div v-if="detail.invited_at" class="rc-kv"><span class="rc-kv-k">Đã gửi thư mời</span><span class="rc-kv-v mono">{{ fmtDateTime(detail.invited_at) }}</span></div>
        </div>

        <section class="rc-sec" aria-label="Người chấm">
          <div class="rc-sec-head"><span class="rc-sec-kicker">Người chấm ({{ detail.graders?.length || 0 }})</span></div>
          <div v-if="detail.graders?.length" class="rc-list">
            <div v-for="g in detail.graders" :key="g.user_id" class="rc-item">
              <div class="rc-item-main"><div class="rc-item-title">{{ g.full_name }}</div></div>
            </div>
          </div>
          <div v-else class="rc-muted-note">Chưa phân công người chấm cho lịch này.</div>
        </section>

        <section class="rc-sec" aria-label="Ứng viên dự">
          <div class="rc-sec-head"><span class="rc-sec-kicker">Ứng viên dự ({{ detail.candidates?.length || 0 }})</span></div>
          <div v-if="detail.candidates?.length" class="rc-list">
            <div v-for="x in detail.candidates" :key="x.candidate_id" class="rc-item">
              <button type="button" class="rc-item-btn rc-item-main" @click="rc.openCandidate(x.candidate_id)">
                <span class="rc-item-title">{{ x.full_name }}</span>
                <span class="faint" style="display: block">
                  Vòng {{ x.round_seq }}<template v-if="x.slot_at"> · giờ dự {{ fmtDateTime(x.slot_at) }}</template>
                </span>
              </button>
              <div class="rc-item-side">
                <StatusChip v-if="x.status === 'rejected'" tone="danger">Bị loại</StatusChip>
                <StatusChip v-if="x.invite_status === 'sent'" tone="done">Đã gửi thư mời</StatusChip>
                <StatusChip v-else-if="x.invite_status === 'skipped'" tone="review">Chưa gửi được thư</StatusChip>
              </div>
            </div>
          </div>
          <div v-else class="rc-muted-note">Lịch chưa có ứng viên.</div>
        </section>
      </div>

      <template #footer>
        <template v-if="canCreate">
          <BaseButton variant="secondary" size="sm" @click="editSchedule">Sửa lịch</BaseButton>
          <BaseButton variant="secondary" size="sm" :loading="sending === 'council'" @click="notifyCouncil(false)">Báo người chấm</BaseButton>
          <BaseButton variant="ghost" size="sm" :loading="sending === 'council'" @click="notifyCouncil(true)">Báo cả hội đồng</BaseButton>
        </template>
        <BaseButton v-if="canInvite" variant="secondary" size="sm" :loading="sending === 'invite'" @click="invite">Gửi thư mời ứng viên</BaseButton>
        <BaseButton v-if="canDelete" variant="danger" size="sm" :loading="deleting" @click="removeSchedule">
          <AppIcon name="x" :size="15" />
          <span>Xóa lịch</span>
        </BaseButton>
        <span v-else class="faint">Chỉ xem theo phạm vi quyền</span>
      </template>
    </DetailDrawer>
  </div>
</template>

<script setup>
import { computed, ref, watch } from 'vue';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import DataTable from '@/components/ui/DataTable.vue';
import DetailDrawer from '@/components/ui/DetailDrawer.vue';
import EmptyState from '@/components/ui/EmptyState.vue';
import FilterBar from '@/components/ui/FilterBar.vue';
import SkeletonBlock from '@/components/ui/SkeletonBlock.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import RecruitCampaignPicker from './RecruitCampaignPicker.vue';
import { LOCKED, fmtDateTime, scheduleSpan } from './recruitShared';
import { useRecruit } from './useRecruit';

const rc = useRecruit();

const search = ref('');
const drawerOpen = ref(false);
const detailId = ref(null);
const deleting = ref(false);

const canCreate = computed(() => !!rc.ctx?.access?.secretary && !LOCKED.includes(rc.ctx?.status));
const canDelete = computed(() => !!rc.ctx?.access?.secretary);
// Chi tiết lấy từ danh sách đang có (GET /campaigns/{id}/schedules đã trả đủ người chấm + ứng viên).
const detail = computed(() => rc.schedules.find((s) => s.id === detailId.value) || null);

const filtered = computed(() => {
  const q = search.value.trim().toLowerCase();
  if (!q) return rc.schedules;
  return rc.schedules.filter((s) => `${s.title || ''} ${s.location || ''} ${s.round_name || ''} ${(s.candidates || []).map((x) => x.full_name).join(' ')}`.toLowerCase().includes(q));
});

const columns = [
  { key: 'title', label: 'Nội dung' },
  { key: 'start_at', label: 'Thời gian', width: '200px' },
  { key: 'location', label: 'Địa điểm' },
  { key: 'candidates', label: 'Ứng viên', align: 'right', width: '100px', sortable: false },
  { key: 'graders', label: 'Người chấm', sortable: false }
];

function isPast(s) {
  const today = rc.meta?.today || new Date().toISOString().slice(0, 10);
  return String(s.end_at || s.start_at || '').slice(0, 10) < today;
}
function openDetail(row) {
  detailId.value = row.id;
  drawerOpen.value = true;
}

const sending = ref('');
const canInvite = computed(() => !!rc.ctx?.access?.manageCandidates && !LOCKED.includes(rc.ctx?.status) && !!rc.meta?.mail_configured && !!detail.value?.candidates?.length);

function newSchedule() {
  rc.ui.scheduleEdit = null;
  rc.ui.scheduleForm = true;
}
function editSchedule() {
  rc.ui.scheduleEdit = detail.value;
  rc.ui.scheduleForm = true;
}
async function send(key, req) {
  sending.value = key;
  const r = await rc.mutate(req);
  sending.value = '';
  rc.toastError(r);
  if (r.ok) await rc.refresh();
}
async function notifyCouncil(all) {
  await send('council', { url: `/api/recruit/schedules/${detail.value.id}/notify-council`, body: { all_council: all }, ok: (d) => `Đã thông báo ${d?.sent ?? 0} thành viên` });
}
async function invite() {
  const s = detail.value;
  if (!(await rc.confirm({ title: 'Gửi thư mời?', message: `Gửi thư mời tới ${s.candidates.length} ứng viên của lịch “${s.title}”.`, label: 'Gửi thư' }))) return;
  await send('invite', { url: `/api/recruit/schedules/${s.id}/invite`, ok: (d) => `Đã gửi ${d?.sent ?? 0} thư, ${d?.skipped ?? 0} hồ sơ chưa gửi được` });
}

async function removeSchedule() {
  const s = detail.value;
  if (!s) return;
  const yes = await rc.confirm({ title: 'Xóa lịch?', message: `Lịch “${s.title}” (${scheduleSpan(s)}) sẽ bị xóa cùng phân công người chấm của lịch.`, label: 'Xóa lịch', variant: 'danger' });
  if (!yes) return;
  deleting.value = true;
  const r = await rc.mutate({ method: 'del', url: `/api/recruit/schedules/${s.id}`, ok: 'Đã xóa lịch', fail: 'Chưa xóa được lịch' });
  deleting.value = false;
  rc.toastError(r);
  if (r.error) return;
  drawerOpen.value = false;
  if (r.ok) await rc.refresh();
}

watch(() => rc.selectedId, () => {
  search.value = '';
  drawerOpen.value = false;
});
</script>
