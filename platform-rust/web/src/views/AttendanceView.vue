<template>
  <div>
    <PageHeader
      title="Chấm công &amp; Phân ca"
      subtitle="Theo dõi ca làm việc hôm nay, lịch sử chấm công, đề xuất bổ sung và bảng công tháng"
      badge="attendance"
    >
      <template #actions>
        <BaseButton variant="secondary" size="sm" :loading="loading" @click="loadAll">
          <AppIcon name="refresh" :size="15" />
          <span>Tải lại</span>
        </BaseButton>
        <BaseButton :loading="punching" @click="doPunch">
          <AppIcon name="clock" :size="16" />
          <span>Chấm công ngay</span>
        </BaseButton>
      </template>
    </PageHeader>

    <div class="stat-grid">
      <StatTile label="Trạng thái hôm nay" :value="todayStatusText" icon="clock" tone="accent" :hint="todayData?.shift_name || 'Ca hành chính'" />
      <StatTile label="Giờ vào / Giờ ra" :value="inOutText" icon="check" tone="ok" hint="Dữ liệu trong ngày" />
      <StatTile label="Đề xuất bổ sung" :value="corrections.length" icon="inbox" tone="warn" hint="Đề xuất chỉnh giờ" />
      <StatTile label="Công tháng hiện tại" :value="monthWorkText" icon="chart" tone="info" hint="Tổng hợp theo kỳ" />
    </div>

    <SubNav v-model="activeTab" :tabs="navTabs" aria-label="Phân mục chấm công" />

    <div v-if="loadError" class="error-banner" role="alert" style="margin-bottom: 16px">
      <span><strong>Không tải được dữ liệu chấm công:</strong> {{ loadError }}</span>
      <BaseButton variant="secondary" size="sm" @click="loadAll">Thử lại</BaseButton>
    </div>

    <!-- Tab 1: Hôm nay & Chấm công -->
    <template v-if="activeTab === 'today'">
      <SkeletonBlock v-if="loading" :count="2" :height="120" />
      <div v-else class="att-grid">
        <BaseCard>
          <div class="card-top">
            <div>
              <h3 class="sec-h">Bảng chấm công hôm nay</h3>
              <p class="faint" style="margin: 3px 0 0">Ghi nhận trực tiếp qua máy chủ Rust (<code>POST /api/attendance/punch</code>)</p>
            </div>
            <StatusChip :tone="todayData?.checked_in ? 'done' : 'review'">
              {{ todayData?.checked_in ? 'Đã chấm công' : 'Chưa chấm công' }}
            </StatusChip>
          </div>
          <div class="punch-row">
            <div>
              <div class="faint">Ca áp dụng</div>
              <strong style="display: block; margin-top: 2px">{{ todayData?.shift_name || 'Ca hành chính chuẩn (07:30 – 17:00)' }}</strong>
            </div>
            <BaseButton :loading="punching" @click="doPunch">
              <AppIcon name="clock" :size="16" />
              <span>{{ todayData?.checked_in ? 'Chấm ra (Check-out)' : 'Chấm vào (Check-in)' }}</span>
            </BaseButton>
          </div>
        </BaseCard>

        <BaseCard>
          <div class="card-top">
            <div>
              <h3 class="sec-h">Giải trình / Bổ sung công nhanh</h3>
              <p class="faint" style="margin: 3px 0 0">Bổ sung khi quên chấm hoặc đi công tác hiện trường</p>
            </div>
            <BaseButton variant="secondary" size="sm" @click="corrModalOpen = true">
              <AppIcon name="plus" :size="14" />
              <span>Gửi đề xuất</span>
            </BaseButton>
          </div>
          <p class="muted" style="margin: 0; font-size: 13.5px">
            Đề xuất bổ sung công sau khi gửi sẽ chuyển tới người phụ trách xác nhận trước kỳ khóa bảng công hàng tháng.
          </p>
        </BaseCard>
      </div>
    </template>

    <!-- Tab 2: Lịch sử chấm công cá nhân -->
    <template v-else-if="activeTab === 'punches'">
      <FilterBar v-model="search" placeholder="Tìm theo ngày, nguồn chấm công, ghi chú..." />
      <SkeletonBlock v-if="loading" :count="3" :height="56" />
      <EmptyState v-else-if="!filteredPunches.length" icon="clock" title="Chưa có lượt chấm công nào" description="Dữ liệu chấm công cá nhân trong kỳ sẽ xuất hiện tại đây.">
        <template v-if="search" #action>
          <BaseButton variant="secondary" size="sm" @click="search = ''">Xóa tìm kiếm</BaseButton>
        </template>
      </EmptyState>
      <DataTable v-else :columns="punchCols" :rows="filteredPunches" :clickable="false">
        <template #cell-ts="{ value }"><span class="mono">{{ formatDateTime(value) }}</span></template>
        <template #cell-kind="{ value }">
          <StatusChip :tone="value === 'in' ? 'done' : 'accent'">{{ value === 'in' ? 'Giờ vào' : (value === 'out' ? 'Giờ ra' : (value || 'Chấm công')) }}</StatusChip>
        </template>
      </DataTable>
    </template>

    <!-- Tab 3: Đề xuất bổ sung công -->
    <template v-else-if="activeTab === 'corrections'">
      <FilterBar v-model="search" placeholder="Tìm đề xuất giải trình...">
        <BaseButton size="sm" @click="corrModalOpen = true">
          <AppIcon name="plus" :size="15" />
          <span>Tạo đề xuất bổ sung</span>
        </BaseButton>
      </FilterBar>
      <SkeletonBlock v-if="loading" :count="3" :height="56" />
      <EmptyState v-else-if="!filteredCorrections.length" icon="inbox" title="Chưa có đề xuất bổ sung công" description="Tạo mới đề xuất khi cần điều chỉnh giờ vào/ra trong tháng.">
        <template #action>
          <BaseButton size="sm" @click="corrModalOpen = true">Tạo đề xuất bổ sung</BaseButton>
        </template>
      </EmptyState>
      <DataTable
        v-else
        :columns="corrCols"
        :rows="filteredCorrections"
        :selected-key="selectedCorr?.id ?? null"
        @row-click="openCorrDetail"
      >
        <template #cell-date="{ value }"><span class="mono">{{ formatDate(value) }}</span></template>
        <template #cell-full_name="{ row }">
          <strong>{{ row.full_name || row.user_name || '—' }}</strong>
        </template>
        <template #cell-status="{ value }">
          <StatusChip :tone="corrTone(value)">{{ corrLabel(value) }}</StatusChip>
        </template>
      </DataTable>
    </template>

    <!-- Tab 4: Tổng hợp tháng -->
    <template v-else>
      <SkeletonBlock v-if="loading" :count="1" :height="160" />
      <BaseCard v-else>
        <div class="card-top">
          <div>
            <h3 class="sec-h">Bảng tổng hợp công tháng</h3>
            <p class="faint" style="margin: 3px 0 0">Số liệu tổng hợp phục vụ xác nhận công hai chiều và chốt bảng công cuối kỳ.</p>
          </div>
          <BaseButton v-if="!auth.previewMode" variant="secondary" size="sm" @click="confirmTimesheet">
            <AppIcon name="check" :size="15" />
            <span>Xác nhận bảng công cá nhân</span>
          </BaseButton>
        </div>
        <div class="summary-grid">
          <div class="sum-box">
            <span class="faint">Số ngày làm việc</span>
            <b class="tabular">{{ monthSummary?.work_days ?? '—' }}</b>
          </div>
          <div class="sum-box">
            <span class="faint">Đi muộn / Về sớm</span>
            <b class="tabular">{{ monthSummary?.late_count ?? 0 }}</b>
          </div>
          <div class="sum-box">
            <span class="faint">Giờ làm thêm đã duyệt</span>
            <b class="tabular">{{ monthSummary?.overtime_hours ?? 0 }}h</b>
          </div>
        </div>
      </BaseCard>
    </template>

    <!-- Ngăn chi tiết đề xuất bổ sung công -->
    <DetailDrawer :open="!!selectedCorr" title="Chi tiết đề xuất bổ sung công" @close="selectedCorr = null">
      <template #header>
        <div>
          <h3 style="font-size: 17px; font-weight: 700; margin: 0">Đề xuất bổ sung công</h3>
          <div v-if="selectedCorr" style="display: flex; align-items: center; gap: 8px; margin-top: 6px; flex-wrap: wrap">
            <span class="faint">{{ selectedCorr.full_name || selectedCorr.user_name || '—' }}</span>
            <StatusChip :tone="corrTone(selectedCorr.status)">{{ corrLabel(selectedCorr.status) }}</StatusChip>
          </div>
        </div>
      </template>

      <div v-if="selectedCorr" class="kv-list">
        <div class="kv"><span class="kv-k">Ngày</span><span class="kv-v mono">{{ formatDate(selectedCorr.date) }}</span></div>
        <div class="kv"><span class="kv-k">Người gửi</span><span class="kv-v">{{ selectedCorr.full_name || selectedCorr.user_name || '—' }}</span></div>
        <div class="kv"><span class="kv-k">Giờ đề xuất</span><span class="kv-v tabular">{{ selectedCorr.check_in || '—' }} – {{ selectedCorr.check_out || '—' }}</span></div>
        <div class="kv"><span class="kv-k">Lý do</span><span class="kv-v">{{ selectedCorr.reason || '—' }}</span></div>
        <div class="kv"><span class="kv-k">Trạng thái</span><span class="kv-v"><StatusChip :tone="corrTone(selectedCorr.status)">{{ corrLabel(selectedCorr.status) }}</StatusChip></span></div>
      </div>

      <template #footer>
        <template v-if="selectedCorr?.perm">
          <BaseButton v-if="selectedCorr.perm.decide" variant="ok" size="sm" @click="decideCorr('approve')">
            <AppIcon name="check" :size="15" />
            <span>Duyệt</span>
          </BaseButton>
          <BaseButton v-if="selectedCorr.perm.decide" variant="secondary" size="sm" @click="decideCorr('reject')">Không duyệt</BaseButton>
          <BaseButton v-if="selectedCorr.perm.cancel" variant="danger" size="sm" @click="decideCorr('cancel')">Hủy đề xuất</BaseButton>
          <span v-if="!selectedCorr.perm.decide && !selectedCorr.perm.cancel" class="faint">Chỉ xem theo phạm vi quyền</span>
        </template>
      </template>
    </DetailDrawer>

    <!-- Modal Tạo đề xuất bổ sung công -->
    <BaseModal :open="corrModalOpen" title="Tạo đề xuất bổ sung công" @close="corrModalOpen = false">
      <form id="att-corr-form" @submit.prevent="submitCorrection">
        <div class="field-group">
          <label for="c-date">Ngày giải trình *</label>
          <NInput v-model:value="corrForm.date" placeholder="" :input-props="{ id: 'c-date', type: 'date', required: true }" />
        </div>
        <div class="field-row">
          <div class="field-group">
            <label for="c-in">Giờ vào thực tế</label>
            <NInput v-model:value="corrForm.check_in" placeholder="" :input-props="{ id: 'c-in', type: 'time' }" />
          </div>
          <div class="field-group">
            <label for="c-out">Giờ ra thực tế</label>
            <NInput v-model:value="corrForm.check_out" placeholder="" :input-props="{ id: 'c-out', type: 'time' }" />
          </div>
        </div>
        <div class="field-group" style="margin-bottom: 0">
          <label for="c-reason">Lý do *</label>
          <NInput
            v-model:value="corrForm.reason"
            type="textarea"
            :autosize="{ minRows: 3, maxRows: 5 }"
            placeholder="Mô tả lý do quên chấm công / đi công tác..."
            :input-props="{ id: 'c-reason', required: true }"
          />
        </div>
      </form>
      <template #footer>
        <BaseButton variant="ghost" @click="corrModalOpen = false">Hủy</BaseButton>
        <BaseButton type="submit" form="att-corr-form">Gửi đề xuất</BaseButton>
      </template>
    </BaseModal>
  </div>
</template>

<script setup>
import { computed, onMounted, reactive, ref } from 'vue';
import { NInput } from 'naive-ui';
import { api } from '@/api/client';
import { useAuthStore } from '@/stores/auth';
import { useToastStore } from '@/stores/toast';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseCard from '@/components/ui/BaseCard.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import DataTable from '@/components/ui/DataTable.vue';
import DetailDrawer from '@/components/ui/DetailDrawer.vue';
import EmptyState from '@/components/ui/EmptyState.vue';
import FilterBar from '@/components/ui/FilterBar.vue';
import PageHeader from '@/components/ui/PageHeader.vue';
import SkeletonBlock from '@/components/ui/SkeletonBlock.vue';
import StatTile from '@/components/ui/StatTile.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import SubNav from '@/components/ui/SubNav.vue';

const auth = useAuthStore();
const toast = useToastStore();

const activeTab = ref('today');
const search = ref('');
const loading = ref(false);
const punching = ref(false);
const loadError = ref('');

const todayData = ref(null);
const punches = ref([]);
const corrections = ref([]);
const monthSummary = ref(null);
const selectedCorr = ref(null);

const corrModalOpen = ref(false);
const corrForm = reactive({ date: '', check_in: '07:30', check_out: '17:00', reason: '' });

const navTabs = computed(() => [
  { key: 'today', label: 'Hôm nay & Chấm công' },
  { key: 'punches', label: 'Lịch sử chấm công', count: punches.value.length || null },
  { key: 'corrections', label: 'Đề xuất bổ sung', count: corrections.value.filter((c) => c.status === 'pending').length || null },
  { key: 'month', label: 'Tổng hợp tháng' }
]);

const punchCols = [
  { key: 'ts', label: 'Thời điểm' },
  { key: 'kind', label: 'Loại' },
  { key: 'source', label: 'Nguồn' },
  { key: 'note', label: 'Ghi chú' }
];

const corrCols = [
  { key: 'date', label: 'Ngày' },
  { key: 'full_name', label: 'Nhân sự' },
  { key: 'reason', label: 'Lý do' },
  { key: 'status', label: 'Trạng thái' }
];

const todayStatusText = computed(() => (todayData.value?.checked_in ? 'Đang làm việc' : 'Chưa chấm'));
const inOutText = computed(() => {
  const i = todayData.value?.first_in ? String(todayData.value.first_in).slice(11, 16) : '—';
  const o = todayData.value?.last_out ? String(todayData.value.last_out).slice(11, 16) : '—';
  return `${i} / ${o}`;
});
const monthWorkText = computed(() => (monthSummary.value?.work_days != null ? `${monthSummary.value.work_days} công` : '—'));

const filteredPunches = computed(() => {
  const q = search.value.trim().toLowerCase();
  if (!q) return punches.value;
  return punches.value.filter((p) => `${p.ts || ''} ${p.source || ''} ${p.note || ''}`.toLowerCase().includes(q));
});

const filteredCorrections = computed(() => {
  const q = search.value.trim().toLowerCase();
  if (!q) return corrections.value;
  return corrections.value.filter((c) => `${c.full_name || ''} ${c.date || ''} ${c.reason || ''}`.toLowerCase().includes(q));
});

function corrLabel(s) {
  return ({ pending: 'Chờ duyệt', approved: 'Đã duyệt', rejected: 'Không duyệt', cancelled: 'Đã hủy' })[s] || s || '—';
}
function corrTone(s) {
  return ({ pending: 'review', approved: 'done', rejected: 'danger', cancelled: 'cancelled' })[s] || 'todo';
}
function formatDate(s) {
  if (!s) return '—';
  const p = String(s).slice(0, 10).split('-');
  return p.length === 3 ? `${p[2]}/${p[1]}/${p[0]}` : s;
}
function formatDateTime(s) {
  if (!s) return '—';
  return `${formatDate(s)} ${String(s).slice(11, 16)}`;
}

function loadSamplePreview() {
  todayData.value = { checked_in: true, shift_name: 'Ca hành chính chuẩn (07:30 – 17:00)', first_in: '2026-12-11T07:28:00', last_out: null };
  punches.value = [
    { id: 1, ts: '2026-12-11T07:28:00', kind: 'in', source: 'Web nội bộ', note: 'Đúng giờ' },
    { id: 2, ts: '2026-12-10T17:04:00', kind: 'out', source: 'Web nội bộ', note: 'Hoàn tất ca' }
  ];
  corrections.value = [
    { id: 11, date: '2026-12-09', full_name: 'Nhân sự mẫu A', check_in: '07:35', check_out: '17:05', reason: 'Công tác hiện trường (mẫu)', status: 'pending', perm: { decide: true, cancel: false } }
  ];
  monthSummary.value = { work_days: 9, late_count: 0, overtime_hours: 2 };
}

async function loadAll() {
  loadError.value = '';
  loading.value = true;
  if (auth.previewMode) {
    loadSamplePreview();
    loading.value = false;
    return;
  }
  try {
    const [tRes, myRes, corrRes, sumRes] = await Promise.allSettled([
      api.get('/api/attendance/today'),
      api.get('/api/attendance/my'),
      api.get('/api/attendance/corrections'),
      api.get('/api/attendance/month-summary')
    ]);
    if (tRes.status === 'fulfilled') todayData.value = tRes.value;
    if (myRes.status === 'fulfilled') {
      const m = myRes.value;
      punches.value = Array.isArray(m) ? m : (m?.punches || m?.items || []);
    }
    if (corrRes.status === 'fulfilled') {
      const c = corrRes.value;
      corrections.value = Array.isArray(c) ? c : (c?.items || []);
    }
    if (sumRes.status === 'fulfilled') monthSummary.value = sumRes.value;
  } catch (e) {
    loadError.value = e?.message || 'Lỗi tải dữ liệu chấm công';
  } finally {
    loading.value = false;
  }
}

async function doPunch() {
  if (auth.previewMode) {
    toast.push('Chế độ xem mẫu: đã mô phỏng ghi nhận chấm công.', 'ok');
    return;
  }
  punching.value = true;
  try {
    await api.post('/api/attendance/punch', {});
    toast.push('Đã ghi nhận chấm công', 'ok');
    await loadAll();
  } catch (e) {
    toast.push(e?.message || 'Không chấm công được', 'danger');
  } finally {
    punching.value = false;
  }
}

async function submitCorrection() {
  if (auth.previewMode) {
    toast.push('Chế độ xem mẫu: đã đóng hộp thoại.');
    corrModalOpen.value = false;
    return;
  }
  const reason = (corrForm.reason || '').trim();
  if (!corrForm.date || !reason) {
    toast.push('Vui lòng nhập ngày giải trình và lý do.', 'danger');
    return;
  }
  try {
    await api.post('/api/attendance/corrections', { ...corrForm, reason });
    toast.push('Đã gửi đề xuất bổ sung công', 'ok');
    corrModalOpen.value = false;
    corrForm.reason = '';
    await loadAll();
  } catch (e) {
    toast.push(e?.message || 'Không gửi được đề xuất', 'danger');
  }
}

function openCorrDetail(row) {
  selectedCorr.value = row;
}

async function decideCorr(action) {
  if (!selectedCorr.value || auth.previewMode) {
    if (auth.previewMode) {
      toast.push('Chế độ xem mẫu: thao tác mô phỏng hoàn tất.', 'ok');
      selectedCorr.value = null;
    }
    return;
  }
  try {
    await api.post(`/api/attendance/corrections/${selectedCorr.value.id}/${action}`, { note: 'Xử lý từ /ui' });
    toast.push('Đã cập nhật đề xuất', 'ok');
    selectedCorr.value = null;
    await loadAll();
  } catch (e) {
    toast.push(e?.message || 'Thao tác không thành công', 'danger');
  }
}

async function confirmTimesheet() {
  try {
    await api.post('/api/attendance/confirmation', { confirm: true });
    toast.push('Đã xác nhận bảng công tháng', 'ok');
  } catch (e) {
    toast.push(e?.message || 'Chưa xác nhận được bảng công', 'danger');
  }
}

onMounted(loadAll);
</script>

<style scoped>
.stat-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 14px;
  margin-bottom: 18px;
}
.att-grid,
.summary-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 16px;
}
.summary-grid {
  grid-template-columns: repeat(3, minmax(0, 1fr));
  margin-top: 14px;
}
.sum-box {
  padding: 16px;
  border-radius: var(--r-sm);
  background: var(--surface-2);
  border: 1px solid var(--border);
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.sum-box b {
  font-size: 22px;
  letter-spacing: -0.02em;
  color: var(--ink);
}
.card-top {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
  margin-bottom: 14px;
}
.sec-h {
  font-size: 15.5px;
  font-weight: 700;
}
.punch-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 14px 16px;
  border-radius: var(--r-sm);
  background: var(--surface-2);
  border: 1px solid var(--border);
  flex-wrap: wrap;
}
.kv-list {
  display: flex;
  flex-direction: column;
}
.kv {
  display: flex;
  gap: 14px;
  padding: 10px 0;
  border-bottom: 1px solid var(--border);
  font-size: 13.5px;
}
.kv-k {
  width: 118px;
  flex-shrink: 0;
  color: var(--ink-faint);
  font-weight: 500;
}
.kv-v {
  flex: 1;
  color: var(--ink);
}

@media (max-width: 1023px) {
  .stat-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .att-grid, .summary-grid { grid-template-columns: 1fr; }
}
@media (max-width: 560px) {
  .stat-grid { grid-template-columns: 1fr; }
}
</style>
