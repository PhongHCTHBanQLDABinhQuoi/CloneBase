<template>
  <div>
    <PageHeader
      title="Đặt phòng &amp; Xe công tác"
      subtitle="Đăng ký sử dụng xe cơ quan, thiết bị dùng chung, kiểm tra trùng lịch tự động và duyệt điều xe"
      badge="booking"
    >
      <template #actions>
        <BaseButton variant="secondary" size="sm" :loading="loading" @click="loadAll">
          <AppIcon name="refresh" :size="15" />
          <span>Tải lại</span>
        </BaseButton>
        <BaseButton @click="openCreate">
          <AppIcon name="plus" :size="16" />
          <span>Đặt lịch sử dụng</span>
        </BaseButton>
      </template>
    </PageHeader>

    <div class="stat-grid">
      <StatTile label="Phiếu của tôi" :value="counts.mine ?? bookings.length" icon="pin" tone="accent" hint="Lịch sắp tới" />
      <StatTile label="Chờ tôi duyệt" :value="counts.approve ?? 0" icon="clock" tone="warn" hint="Điều phối tài nguyên" />
      <StatTile label="Tổng phiếu đặt" :value="bookings.length" icon="list" tone="info" hint="Theo phạm vi xem" />
      <StatTile label="Tài nguyên" :value="resources.length" icon="box" tone="ok" hint="Xe & thiết bị sẵn có" />
    </div>

    <SubNav v-model="activeTab" :tabs="navTabs" aria-label="Phân mục đặt lịch" />

    <FilterBar v-model="search" placeholder="Tìm mục đích sử dụng, tên tài nguyên, người đặt...">
      <NSelect v-if="activeTab !== 'resources'" v-model:value="statusFilter" :options="statusOptions" aria-label="Lọc trạng thái" class="filter-sel" />
    </FilterBar>

    <div v-if="loadError" class="error-banner" role="alert">
      <span><strong>Không tải được dữ liệu đặt lịch:</strong> {{ loadError }}</span>
      <BaseButton variant="secondary" size="sm" @click="loadTab">Thử lại</BaseButton>
    </div>

    <SkeletonBlock v-else-if="loading" :count="4" :height="58" />

    <EmptyState
      v-else-if="!filteredRows.length"
      icon="pin"
      :title="search || statusFilter !== 'all' ? 'Không có phiếu phù hợp' : 'Chưa có phiếu đặt lịch nào'"
      description="Tạo phiếu đặt xe hoặc thiết bị mới; hệ thống tự động kiểm tra trùng giờ."
    >
      <template #action>
        <div style="display: flex; gap: 8px; flex-wrap: wrap; justify-content: center">
          <BaseButton v-if="search || statusFilter !== 'all'" variant="secondary" size="sm" @click="resetFilters">Xóa bộ lọc</BaseButton>
          <BaseButton size="sm" @click="openCreate">Đặt lịch sử dụng</BaseButton>
        </div>
      </template>
    </EmptyState>

    <DataTable
      v-else
      :columns="activeColumns"
      :rows="filteredRows"
      :selected-key="detail?.id ?? null"
      @row-click="openDetail"
    >
      <template #cell-title="{ row }">
        <div class="cell-primary">{{ row.title || row.name }}</div>
        <div class="faint cell-sub">{{ row.resource_name || (row.kind === 'vehicle' ? 'Xe công tác' : 'Thiết bị') }}{{ row.requester_name ? ` · ${row.requester_name}` : '' }}</div>
      </template>
      <template #cell-start_at="{ value }"><span class="mono">{{ formatDateTime(value) }}</span></template>
      <template #cell-status="{ value }">
        <StatusChip :tone="statusTone(value)">{{ statusLabel(value) }}</StatusChip>
      </template>
    </DataTable>

    <DetailDrawer :open="drawerOpen" :title="detail?.title || detail?.name || 'Chi tiết đặt lịch'" @close="drawerOpen = false">
      <template #header>
        <div>
          <h3 style="font-size: 16.5px; font-weight: 700; margin: 0">{{ detail?.title || detail?.name || 'Chi tiết đặt lịch' }}</h3>
          <div v-if="detail" style="display: flex; align-items: center; gap: 8px; margin-top: 6px; flex-wrap: wrap">
            <span class="faint">{{ detail.resource_name || detail.kind || 'Tài nguyên' }}</span>
            <StatusChip v-if="detail.status" :tone="statusTone(detail.status)">{{ statusLabel(detail.status) }}</StatusChip>
          </div>
        </div>
      </template>

      <SkeletonBlock v-if="detailLoading" :count="3" :height="48" />
      <div v-else-if="detail" class="kv-list">
        <div v-if="detail.requester_name" class="kv"><span class="kv-k">Người đăng ký</span><span class="kv-v">{{ detail.requester_name }}</span></div>
        <div v-if="detail.start_at" class="kv"><span class="kv-k">Bắt đầu</span><span class="kv-v mono">{{ formatDateTime(detail.start_at) }}</span></div>
        <div v-if="detail.end_at" class="kv"><span class="kv-k">Kết thúc</span><span class="kv-v mono">{{ formatDateTime(detail.end_at) }}</span></div>
        <div v-if="detail.destination" class="kv"><span class="kv-k">Điểm đến</span><span class="kv-v">{{ detail.destination }}</span></div>
        <div v-if="detail.note" class="kv"><span class="kv-k">Ghi chú</span><span class="kv-v">{{ detail.note }}</span></div>
      </div>

      <template #footer>
        <template v-if="detail?.perm && activeTab !== 'resources'">
          <BaseButton v-if="detail.perm.decide" variant="ok" size="sm" :loading="acting" @click="bookingAct('approve')">
            <AppIcon name="check" :size="15" />
            <span>Duyệt phiếu</span>
          </BaseButton>
          <BaseButton v-if="detail.perm.decide" variant="warn" size="sm" :loading="acting" @click="bookingAct('reject')">Từ chối</BaseButton>
          <BaseButton v-if="detail.perm.return" variant="accent" size="sm" :loading="acting" @click="bookingAct('return')">Xác nhận trả</BaseButton>
          <BaseButton v-if="detail.perm.cancel" variant="danger" size="sm" :loading="acting" @click="bookingAct('cancel')">Hủy phiếu</BaseButton>
        </template>
      </template>
    </DetailDrawer>

    <BaseModal :open="createOpen" title="Đăng ký sử dụng xe / thiết bị" @close="createOpen = false">
      <form id="bk-create-form" @submit.prevent="submitCreate">
        <div class="field-group">
          <label for="bk-res">Tài nguyên sử dụng *</label>
          <NSelect v-model:value="form.resource_id" :options="resourceOptions" placeholder="Chọn xe hoặc thiết bị..." :input-props="{ id: 'bk-res' }" />
        </div>
        <div class="field-group">
          <label for="bk-title">Mục đích sử dụng *</label>
          <NInput v-model:value="form.title" placeholder="VD: Kiểm tra hiện trường công trình" :input-props="{ id: 'bk-title', required: true }" />
        </div>
        <div class="field-row">
          <div class="field-group">
            <label for="bk-date">Ngày sử dụng *</label>
            <NInput v-model:value="form.date" placeholder="" :input-props="{ id: 'bk-date', type: 'date', required: true }" />
          </div>
          <div class="field-group">
            <label for="bk-dest">Điểm đến (nếu đặt xe)</label>
            <NInput v-model:value="form.destination" placeholder="Địa điểm công tác..." :input-props="{ id: 'bk-dest' }" />
          </div>
        </div>
        <div class="field-row">
          <div class="field-group">
            <label for="bk-st">Giờ bắt đầu *</label>
            <NInput v-model:value="form.start_time" placeholder="" :input-props="{ id: 'bk-st', type: 'time', required: true }" />
          </div>
          <div class="field-group">
            <label for="bk-en">Giờ kết thúc *</label>
            <NInput v-model:value="form.end_time" placeholder="" :input-props="{ id: 'bk-en', type: 'time', required: true }" />
          </div>
        </div>
        <div class="field-group" style="margin-bottom: 0">
          <label for="bk-note">Ghi chú thêm</label>
          <NInput v-model:value="form.note" type="textarea" :autosize="{ minRows: 2, maxRows: 4 }" placeholder="Số người đi hoặc yêu cầu kỹ thuật..." :input-props="{ id: 'bk-note' }" />
        </div>
      </form>
      <template #footer>
        <BaseButton variant="ghost" @click="createOpen = false">Hủy</BaseButton>
        <BaseButton type="submit" form="bk-create-form" :loading="creating">Gửi đăng ký</BaseButton>
      </template>
    </BaseModal>
  </div>
</template>

<script setup>
import { computed, onMounted, reactive, ref, watch } from 'vue';
import { NInput, NSelect } from 'naive-ui';
import { api } from '@/api/client';
import { useAuthStore } from '@/stores/auth';
import { useToastStore } from '@/stores/toast';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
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

const activeTab = ref('bookings');
const search = ref('');
const statusFilter = ref('all');
const loading = ref(false);
const loadError = ref('');

const bookings = ref([]);
const resources = ref([]);
const counts = ref({});

const drawerOpen = ref(false);
const detailLoading = ref(false);
const detail = ref(null);
const acting = ref(false);

const createOpen = ref(false);
const creating = ref(false);
const form = reactive({ resource_id: null, title: '', date: '', start_time: '08:00', end_time: '11:30', destination: '', note: '' });

const navTabs = computed(() => [
  { key: 'bookings', label: 'Phiếu đặt lịch', count: bookings.value.length || null },
  { key: 'approve', label: 'Chờ tôi duyệt', count: counts.value.approve || null },
  { key: 'resources', label: 'Xe & Thiết bị' }
]);

const statusOptions = [
  { label: 'Mọi trạng thái', value: 'all' },
  { label: 'Chờ duyệt', value: 'pending' },
  { label: 'Đã duyệt', value: 'approved' },
  { label: 'Đã trả', value: 'returned' },
  { label: 'Từ chối', value: 'rejected' },
  { label: 'Đã hủy', value: 'cancelled' }
];

const bookingCols = [
  { key: 'title', label: 'Nội dung / Tài nguyên' },
  { key: 'start_at', label: 'Thời gian' },
  { key: 'status', label: 'Trạng thái' }
];

const resCols = [
  { key: 'name', label: 'Tên xe / Thiết bị' },
  { key: 'kind', label: 'Loại' },
  { key: 'status', label: 'Tình trạng' }
];

const activeColumns = computed(() => (activeTab.value === 'resources' ? resCols : bookingCols));
const resourceOptions = computed(() => resources.value.map((r) => ({ label: r.name, value: r.id })));

const filteredRows = computed(() => {
  const list = activeTab.value === 'resources' ? resources.value : bookings.value;
  const q = search.value.trim().toLowerCase();
  return list.filter((r) => {
    if (activeTab.value !== 'resources' && statusFilter.value !== 'all' && r.status !== statusFilter.value) return false;
    if (!q) return true;
    return JSON.stringify(r).toLowerCase().includes(q);
  });
});

function statusLabel(s) {
  return ({ pending: 'Chờ duyệt', approved: 'Đã duyệt', returned: 'Đã trả', rejected: 'Từ chối', cancelled: 'Đã hủy', active: 'Sẵn sàng' })[s] || s || 'Sẵn sàng';
}
function statusTone(s) {
  return ({ pending: 'review', approved: 'done', returned: 'done', rejected: 'danger', cancelled: 'cancelled' })[s] || 'done';
}
function formatDateTime(s) {
  if (!s) return '—';
  const p = String(s).slice(0, 10).split('-');
  const d = p.length === 3 ? `${p[2]}/${p[1]}/${p[0]}` : String(s);
  return String(s).length > 10 ? `${d} ${String(s).slice(11, 16)}` : d;
}
function resetFilters() {
  search.value = '';
  statusFilter.value = 'all';
}

function loadSample() {
  counts.value = { mine: 1, approve: 1 };
  resources.value = [{ id: 1, name: 'Xe công tác 7 chỗ (mẫu)', kind: 'vehicle', status: 'active' }];
  bookings.value = [
    { id: 1, title: 'Kiểm tra hiện trường công trình khu phố (mẫu)', resource_kind: 'vehicle', resource_name: 'Xe công tác 7 chỗ', requester_name: 'Nhân sự mẫu B', start_at: '2026-12-16 08:00', end_at: '2026-12-16 11:30', destination: 'Phường Bình Quới', status: 'pending', perm: { decide: true, cancel: false } }
  ];
}

async function loadTab() {
  loadError.value = '';
  loading.value = true;
  if (auth.previewMode) {
    loadSample();
    loading.value = false;
    return;
  }
  try {
    if (activeTab.value === 'resources') {
      const res = await api.get('/api/booking/resources');
      resources.value = Array.isArray(res) ? res : (res?.resources || res?.items || []);
    } else {
      const qs = activeTab.value === 'approve' ? '?scope=approve' : '';
      const res = await api.get(`/api/booking/bookings${qs}`);
      bookings.value = Array.isArray(res) ? res : (res?.bookings || res?.items || []);
    }
  } catch (e) {
    loadError.value = e?.message || 'Không tải được dữ liệu đặt lịch';
  } finally {
    loading.value = false;
  }
}

async function loadAll() {
  if (auth.previewMode) {
    loadSample();
    return;
  }
  api.get('/api/booking/counts').then((c) => { if (c) counts.value = c; }).catch(() => {});
  api.get('/api/booking/resources').then((r) => { resources.value = Array.isArray(r) ? r : (r?.resources || r?.items || []); }).catch(() => {});
  await loadTab();
}

async function openDetail(row) {
  drawerOpen.value = true;
  if (auth.previewMode || activeTab.value === 'resources') {
    detail.value = row;
    return;
  }
  detailLoading.value = true;
  try {
    detail.value = await api.get(`/api/booking/bookings/${row.id}`);
  } catch {
    detail.value = row;
  } finally {
    detailLoading.value = false;
  }
}

function openCreate() {
  createOpen.value = true;
  if (!form.resource_id && resources.value.length) form.resource_id = resources.value[0].id;
}

async function submitCreate() {
  if (auth.previewMode) {
    createOpen.value = false;
    toast.push('Chế độ xem mẫu: đã đóng.', 'ok');
    return;
  }
  if (!form.resource_id || !form.title.trim() || !form.date) return;
  const resObj = resources.value.find((r) => r.id === form.resource_id);
  creating.value = true;
  try {
    await api.post('/api/booking/bookings', {
      resource_kind: resObj?.kind || 'vehicle',
      resource_id: form.resource_id,
      title: form.title.trim(),
      start_at: `${form.date} ${form.start_time || '08:00'}:00`,
      end_at: `${form.date} ${form.end_time || '11:30'}:00`,
      destination: form.destination || undefined,
      note: form.note || undefined
    });
    toast.push('Đã gửi phiếu đặt lịch', 'ok');
    createOpen.value = false;
    form.title = '';
    form.note = '';
    await loadAll();
  } catch (e) {
    toast.push(e?.message || 'Không tạo được phiếu đặt lịch', 'danger');
  } finally {
    creating.value = false;
  }
}

async function bookingAct(act) {
  if (!detail.value?.id) return;
  if (auth.previewMode) {
    drawerOpen.value = false;
    toast.push('Chế độ xem mẫu: đã cập nhật phiếu.', 'ok');
    return;
  }
  acting.value = true;
  try {
    await api.post(`/api/booking/bookings/${detail.value.id}/${act}`, {});
    toast.push('Đã cập nhật phiếu đặt lịch', 'ok');
    drawerOpen.value = false;
    await loadAll();
  } catch (e) {
    toast.push(e?.message || 'Thao tác thất bại', 'danger');
  } finally {
    acting.value = false;
  }
}

watch(activeTab, loadTab);
onMounted(loadAll);
</script>

<style scoped>
.stat-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 14px; margin-bottom: 18px; }
.filter-sel { width: 190px; }
.cell-primary { font-weight: 600; color: var(--ink); }
.cell-sub { margin-top: 2px; }
.kv-list { display: flex; flex-direction: column; }
.kv { display: flex; gap: 14px; padding: 10px 0; border-bottom: 1px solid var(--border); font-size: 13.5px; }
.kv-k { width: 120px; flex-shrink: 0; color: var(--ink-faint); font-weight: 500; }
.kv-v { flex: 1; color: var(--ink); }
@media (max-width: 1023px) { .stat-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
@media (max-width: 560px) { .stat-grid { grid-template-columns: 1fr; } .filter-sel { width: 100%; } }
</style>
