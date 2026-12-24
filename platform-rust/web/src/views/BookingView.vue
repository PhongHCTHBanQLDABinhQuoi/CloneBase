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
        <BaseButton v-if="activeTab === 'resources' && canManageResources" @click="openResourceCreate">
          <AppIcon name="plus" :size="16" />
          <span>Thêm tài nguyên</span>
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
      <StatTile label="Tài nguyên" :value="resources.length" icon="box" tone="ok" hint="Xe &amp; thiết bị sẵn có" />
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
        <div class="faint cell-sub">{{ row.resource_name || row.kind_label || (row.resource_kind === 'vehicle' ? 'Xe công tác' : 'Tài nguyên') }}{{ row.requester_name ? ` · ${row.requester_name}` : '' }}</div>
      </template>
      <template #cell-kind="{ row }">
        <span>{{ row.label || (row.kind === 'vehicle' ? 'Xe công tác' : row.kind === 'room' ? 'Phòng họp' : 'Thiết bị') }}</span>
      </template>
      <template #cell-start_at="{ value }"><span class="mono">{{ formatDateTime(value) }}</span></template>
      <template #cell-status="{ row, value }">
        <StatusChip :tone="statusTone(value, row.active)">{{ statusLabel(value, row.active) }}</StatusChip>
      </template>
    </DataTable>

    <DetailDrawer :open="drawerOpen" :title="detail?.title || detail?.name || 'Chi tiết đặt lịch'" @close="drawerOpen = false">
      <template #header>
        <div>
          <h3 style="font-size: 16.5px; font-weight: 700; margin: 0">{{ detail?.title || detail?.name || 'Chi tiết đặt lịch' }}</h3>
          <div v-if="detail" style="display: flex; align-items: center; gap: 8px; margin-top: 6px; flex-wrap: wrap">
            <span class="faint">{{ detail.resource?.label || detail.resource_name || detail.kind_label || 'Tài nguyên' }}</span>
            <StatusChip v-if="detail.status || detail.active != null" :tone="statusTone(detail.status, detail.active)">{{ statusLabel(detail.status, detail.active) }}</StatusChip>
          </div>
        </div>
      </template>

      <SkeletonBlock v-if="detailLoading" :count="3" :height="48" />
      <div v-else-if="detail">
        <div class="kv-list">
          <div v-if="detail.requester_name" class="kv"><span class="kv-k">Người đăng ký</span><span class="kv-v">{{ detail.requester_name }}</span></div>
          <div v-if="detail.kind_label" class="kv"><span class="kv-k">Loại tài nguyên</span><span class="kv-v">{{ detail.kind_label }}</span></div>
          <div v-if="detail.start_at" class="kv"><span class="kv-k">Bắt đầu</span><span class="kv-v mono">{{ formatDateTime(detail.start_at) }}</span></div>
          <div v-if="detail.end_at" class="kv"><span class="kv-k">Kết thúc</span><span class="kv-v mono">{{ formatDateTime(detail.end_at) }}</span></div>
          <div v-if="detail.destination" class="kv"><span class="kv-k">Điểm đến</span><span class="kv-v">{{ detail.destination }}</span></div>
          <div v-if="detail.decision_note" class="kv"><span class="kv-k">Ý kiến duyệt</span><span class="kv-v">{{ detail.decision_note }}</span></div>
          <div v-if="detail.cancel_reason" class="kv"><span class="kv-k">Lý do hủy</span><span class="kv-v">{{ detail.cancel_reason }}</span></div>
          <div v-if="detail.note" class="kv"><span class="kv-k">Ghi chú</span><span class="kv-v">{{ detail.note }}</span></div>
          <div v-if="detail.plate_no" class="kv"><span class="kv-k">Biển số</span><span class="kv-v mono">{{ detail.plate_no }}</span></div>
          <div v-if="detail.location" class="kv"><span class="kv-k">Vị trí / Nơi để</span><span class="kv-v">{{ detail.location }}</span></div>
        </div>

        <div v-if="detail.conflicts?.items?.length" style="margin-top: 16px">
          <div class="sec-kicker">Cảnh báo trùng lịch</div>
          <div class="bk-list">
            <div v-for="(cf, idx) in detail.conflicts.items" :key="idx" class="bk-item">
              <strong>{{ cf.title }}</strong>
              <div class="faint mono">{{ formatDateTime(cf.start_at) }} – {{ formatDateTime(cf.end_at) }}</div>
            </div>
          </div>
        </div>
      </div>

      <template #footer>
        <template v-if="detail && activeTab !== 'resources'">
          <BaseButton v-if="detailCan.approve" variant="ok" size="sm" :loading="acting" @click="bookingAct('approve')">
            <AppIcon name="check" :size="15" />
            <span>Duyệt phiếu</span>
          </BaseButton>
          <BaseButton v-if="detailCan.approve" variant="warn" size="sm" :loading="acting" @click="openActionPrompt('reject')">Từ chối</BaseButton>
          <BaseButton v-if="detailCan.edit" variant="secondary" size="sm" :loading="acting" @click="openEdit(detail)">Chỉnh sửa</BaseButton>
          <BaseButton v-if="detailCan.return" variant="accent" size="sm" :loading="acting" @click="openActionPrompt('return')">Xác nhận trả</BaseButton>
          <BaseButton v-if="detailCan.cancel" variant="danger" size="sm" :loading="acting" @click="openActionPrompt('cancel')">Hủy phiếu</BaseButton>
          <span v-if="!detailCan.approve && !detailCan.edit && !detailCan.return && !detailCan.cancel" class="faint">Thao tác hiển thị theo quyền từ máy chủ</span>
        </template>
        <template v-else-if="detail && activeTab === 'resources' && canManageResources && detail.kind !== 'room'">
          <BaseButton variant="secondary" size="sm" :loading="acting" @click="openResourceEdit(detail)">Chỉnh sửa</BaseButton>
          <BaseButton variant="danger" size="sm" :loading="acting" @click="resDeleteOpen = true">Xóa tài nguyên</BaseButton>
        </template>
      </template>
    </DetailDrawer>

    <BaseModal :open="resDeleteOpen" title="Xác nhận xóa tài nguyên" width="420px" @close="resDeleteOpen = false">
      <p style="margin: 0; color: var(--ink-soft)">Bạn có chắc muốn xóa tài nguyên <strong>{{ detail?.name }}</strong>?</p>
      <template #footer>
        <BaseButton variant="ghost" @click="resDeleteOpen = false">Đóng</BaseButton>
        <BaseButton variant="danger" :loading="acting" @click="deleteResource">Xóa tài nguyên</BaseButton>
      </template>
    </BaseModal>

    <BaseModal :open="resModalOpen" :title="resEditingId ? 'Cập nhật xe / thiết bị' : 'Thêm xe / thiết bị'" @close="resModalOpen = false">
      <form id="bk-res-form" @submit.prevent="submitResource">
        <div class="field-row">
          <div class="field-group">
            <label for="bkr-kind">Loại tài nguyên *</label>
            <NSelect v-model:value="resForm.kind" :disabled="!!resEditingId" :options="[{ label: 'Xe công tác', value: 'vehicle' }, { label: 'Thiết bị dùng chung', value: 'equipment' }]" :input-props="{ id: 'bkr-kind' }" />
          </div>
          <div class="field-group">
            <label for="bkr-name">Tên tài nguyên *</label>
            <NInput v-model:value="resForm.name" placeholder="VD: Xe 7 chỗ BKS 51A..." :input-props="{ id: 'bkr-name', required: true }" />
          </div>
        </div>
        <div class="field-row">
          <div class="field-group">
            <label for="bkr-plate">Biển số (nếu là xe)</label>
            <NInput v-model:value="resForm.plate_no" placeholder="VD: 51A-12345" :input-props="{ id: 'bkr-plate' }" />
          </div>
          <div class="field-group">
            <label for="bkr-loc">Vị trí / Nơi để</label>
            <NInput v-model:value="resForm.location" placeholder="VD: Bãi xe trụ sở" :input-props="{ id: 'bkr-loc' }" />
          </div>
        </div>
        <div class="field-group" style="margin-bottom: 0">
          <label for="bkr-desc">Mô tả</label>
          <NInput v-model:value="resForm.description" type="textarea" :autosize="{ minRows: 2, maxRows: 4 }" :input-props="{ id: 'bkr-desc' }" />
        </div>
      </form>
      <template #footer>
        <BaseButton variant="ghost" @click="resModalOpen = false">Hủy</BaseButton>
        <BaseButton type="submit" form="bk-res-form" :loading="acting">{{ resEditingId ? 'Lưu thay đổi' : 'Thêm tài nguyên' }}</BaseButton>
      </template>
    </BaseModal>

    <BaseModal :open="actionModal.open" :title="actionModalTitle" width="440px" @close="actionModal.open = false">
      <div class="field-group" style="margin-bottom: 0">
        <label for="bk-act-reason">{{ actionModalLabel }}</label>
        <NInput
          v-model:value="actionModal.text"
          type="textarea"
          :autosize="{ minRows: 3, maxRows: 5 }"
          placeholder="Nhập nội dung xác nhận..."
          :input-props="{ id: 'bk-act-reason' }"
        />
      </div>
      <template #footer>
        <BaseButton variant="ghost" @click="actionModal.open = false">Đóng</BaseButton>
        <BaseButton :variant="actionModal.act === 'return' ? 'accent' : 'danger'" :loading="acting" @click="confirmActionPrompt">Xác nhận</BaseButton>
      </template>
    </BaseModal>

    <BaseModal :open="createOpen" :title="editingId ? 'Chỉnh sửa phiếu đặt lịch' : 'Đăng ký sử dụng xe / thiết bị'" @close="closeForm">
      <form id="bk-create-form" @submit.prevent="submitCreate">
        <div class="field-group">
          <label for="bk-res">Tài nguyên sử dụng *</label>
          <NSelect v-model:value="form.resource_id" :options="editResourceOptions" placeholder="Chọn xe hoặc thiết bị..." :input-props="{ id: 'bk-res' }" />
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
        <BaseButton variant="ghost" @click="closeForm">Hủy</BaseButton>
        <BaseButton type="submit" form="bk-create-form" :loading="creating">{{ editingId ? 'Lưu thay đổi' : 'Gửi đăng ký' }}</BaseButton>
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
const meta = ref({ perms: {} });

const drawerOpen = ref(false);
const detailLoading = ref(false);
const detail = ref(null);
const acting = ref(false);
const actionModal = reactive({ open: false, act: 'reject', text: '' });

const createOpen = ref(false);
const editingId = ref(null);
const editingKind = ref(null);
const creating = ref(false);
const form = reactive({ resource_id: null, title: '', date: '', start_time: '08:00', end_time: '11:30', destination: '', note: '' });

const resModalOpen = ref(false);
const resEditingId = ref(null);
const resDeleteOpen = ref(false);
const resForm = reactive({ kind: 'vehicle', name: '', plate_no: '', location: '', description: '' });

const canApproveTab = computed(() => !!(auth.previewMode || meta.value?.perms?.manage || meta.value?.perms?.approver || Number(counts.value.approve || 0) > 0));
const canManageResources = computed(() => !!(auth.previewMode || meta.value?.perms?.manage));

const navTabs = computed(() => {
  const tabs = [{ key: 'bookings', label: 'Phiếu đặt lịch', count: bookings.value.length || null }];
  if (canApproveTab.value) tabs.push({ key: 'approve', label: 'Chờ tôi duyệt', count: counts.value.approve || null });
  tabs.push({ key: 'resources', label: 'Xe & Thiết bị' });
  return tabs;
});

const statusOptions = [
  { label: 'Mọi trạng thái', value: 'all' },
  { label: 'Chờ duyệt', value: 'pending' },
  { label: 'Đã duyệt', value: 'approved' },
  { label: 'Đã hoàn tất / trả', value: 'completed' },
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
  { key: 'kind', label: 'Chi tiết' },
  { key: 'status', label: 'Tình trạng' }
];

const activeColumns = computed(() => (activeTab.value === 'resources' ? resCols : bookingCols));
const editResourceOptions = computed(() => {
  const list = editingKind.value ? resources.value.filter((r) => r.kind === editingKind.value) : resources.value;
  return list.map((r) => ({ label: r.label || r.name, value: r.id }));
});
const detailCan = computed(() => {
  if (!detail.value) return {};
  if (detail.value.can) return detail.value.can;
  return {
    approve: !!detail.value.perm?.decide,
    edit: !!detail.value.perm?.edit,
    return: !!detail.value.perm?.return,
    cancel: !!detail.value.perm?.cancel
  };
});

const actionModalTitle = computed(() => ({
  reject: 'Từ chối phiếu đặt lịch',
  cancel: 'Hủy phiếu đặt lịch',
  return: 'Xác nhận trả tài nguyên'
})[actionModal.act] || 'Xác nhận');

const actionModalLabel = computed(() => ({
  reject: 'Lý do từ chối *',
  cancel: 'Lý do hủy phiếu *',
  return: 'Ghi chú tình trạng khi trả (tùy chọn)'
})[actionModal.act] || 'Ghi chú');

const filteredRows = computed(() => {
  const list = activeTab.value === 'resources' ? resources.value : bookings.value;
  const q = search.value.trim().toLowerCase();
  return list.filter((r) => {
    if (activeTab.value !== 'resources' && statusFilter.value !== 'all' && r.status !== statusFilter.value) return false;
    if (!q) return true;
    return JSON.stringify(r).toLowerCase().includes(q);
  });
});

function statusLabel(s, active) {
  if (s == null && active != null) return active ? 'Sẵn sàng' : 'Tạm ngừng';
  return ({ pending: 'Chờ duyệt', approved: 'Đã duyệt', completed: 'Đã hoàn tất', returned: 'Đã trả', rejected: 'Từ chối', cancelled: 'Đã hủy', active: 'Sẵn sàng' })[s] || s || 'Sẵn sàng';
}
function statusTone(s, active) {
  if (s == null && active != null) return active ? 'done' : 'cancelled';
  return ({ pending: 'review', approved: 'done', completed: 'done', returned: 'done', rejected: 'danger', cancelled: 'cancelled' })[s] || 'done';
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
  meta.value = { perms: { manage: true, approver: true } };
  counts.value = { mine: 1, approve: 1 };
  resources.value = [{ id: 1, name: 'Xe công tác 7 chỗ (mẫu)', label: 'Xe công tác 7 chỗ (mẫu)', kind: 'vehicle', active: 1 }];
  bookings.value = [
    { id: 1, title: 'Kiểm tra hiện trường công trình khu phố (mẫu)', resource_kind: 'vehicle', resource_id: 1, resource_name: 'Xe công tác 7 chỗ', requester_name: 'Nhân sự mẫu B', start_at: '2026-12-16 08:00', end_at: '2026-12-16 11:30', destination: 'Phường Bình Quới', status: 'pending', can: { approve: true, edit: true, cancel: true, return: false } }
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
  api.get('/api/booking/meta').then((m) => { if (m) meta.value = m; }).catch(() => {});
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
  editingId.value = null;
  editingKind.value = null;
  form.title = '';
  form.date = '';
  form.start_time = '08:00';
  form.end_time = '11:30';
  form.destination = '';
  form.note = '';
  form.resource_id = resources.value[0]?.id || null;
  createOpen.value = true;
}

function openEdit(row) {
  editingId.value = row.id;
  editingKind.value = row.resource_kind || null;
  form.resource_id = row.resource_id ?? null;
  form.title = row.title || '';
  form.date = row.start_at ? String(row.start_at).slice(0, 10) : '';
  form.start_time = row.start_at && String(row.start_at).length >= 16 ? String(row.start_at).slice(11, 16) : '08:00';
  form.end_time = row.end_at && String(row.end_at).length >= 16 ? String(row.end_at).slice(11, 16) : '11:30';
  form.destination = row.destination || '';
  form.note = row.note || '';
  createOpen.value = true;
}

function closeForm() {
  createOpen.value = false;
  editingId.value = null;
  editingKind.value = null;
}

async function submitCreate() {
  if (auth.previewMode) {
    closeForm();
    toast.push('Chế độ xem mẫu: đã đóng.', 'ok');
    return;
  }
  if (!form.resource_id || !form.title.trim() || !form.date) return;
  const resObj = resources.value.find((r) => r.id === form.resource_id);
  creating.value = true;
  try {
    const payload = {
      resource_id: form.resource_id,
      title: form.title.trim(),
      start_at: `${form.date} ${form.start_time || '08:00'}:00`,
      end_at: `${form.date} ${form.end_time || '11:30'}:00`,
      destination: form.destination || undefined,
      note: form.note || undefined
    };
    if (editingId.value) {
      await api.put(`/api/booking/bookings/${editingId.value}`, payload);
      toast.push('Đã cập nhật phiếu đặt lịch', 'ok');
      drawerOpen.value = false;
    } else {
      await api.post('/api/booking/bookings', { resource_kind: resObj?.kind || 'vehicle', ...payload });
      toast.push('Đã gửi phiếu đặt lịch', 'ok');
    }
    closeForm();
    await loadAll();
  } catch (e) {
    toast.push(e?.status === 401 ? 'Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại.' : (e?.message || 'Không lưu được phiếu đặt lịch'), 'danger');
  } finally {
    creating.value = false;
  }
}

function openResourceCreate() {
  resEditingId.value = null;
  resForm.kind = 'vehicle';
  resForm.name = '';
  resForm.plate_no = '';
  resForm.location = '';
  resForm.description = '';
  resModalOpen.value = true;
}

function openResourceEdit(row) {
  resEditingId.value = row.id;
  resForm.kind = row.kind || 'vehicle';
  resForm.name = row.name || '';
  resForm.plate_no = row.plate_no || '';
  resForm.location = row.location || '';
  resForm.description = row.description || '';
  resModalOpen.value = true;
}

async function submitResource() {
  if (auth.previewMode) {
    resModalOpen.value = false;
    toast.push('Chế độ xem mẫu: đã đóng.', 'ok');
    return;
  }
  if (!resForm.name.trim()) return;
  acting.value = true;
  try {
    const payload = {
      kind: resForm.kind,
      name: resForm.name.trim(),
      plate_no: resForm.plate_no || undefined,
      location: resForm.location || undefined,
      description: resForm.description || undefined
    };
    if (resEditingId.value) {
      await api.put(`/api/booking/resources/${resEditingId.value}`, payload);
      toast.push('Đã cập nhật tài nguyên', 'ok');
      drawerOpen.value = false;
    } else {
      await api.post('/api/booking/resources', payload);
      toast.push('Đã thêm tài nguyên mới', 'ok');
    }
    resModalOpen.value = false;
    await loadAll();
  } catch (e) {
    toast.push(e?.status === 401 ? 'Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại.' : (e?.message || 'Không lưu được tài nguyên'), 'danger');
  } finally {
    acting.value = false;
  }
}

async function deleteResource() {
  if (!detail.value?.id) return;
  if (auth.previewMode) {
    resDeleteOpen.value = false;
    drawerOpen.value = false;
    return;
  }
  acting.value = true;
  try {
    await api.del(`/api/booking/resources/${detail.value.id}`);
    toast.push('Đã xóa tài nguyên', 'ok');
    resDeleteOpen.value = false;
    drawerOpen.value = false;
    await loadAll();
  } catch (e) {
    toast.push(e?.status === 401 ? 'Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại.' : (e?.message || 'Không xóa được tài nguyên'), 'danger');
  } finally {
    acting.value = false;
  }
}

function openActionPrompt(act) {
  actionModal.act = act;
  actionModal.text = '';
  actionModal.open = true;
}

async function confirmActionPrompt() {
  const txt = actionModal.text.trim();
  if ((actionModal.act === 'reject' || actionModal.act === 'cancel') && !txt) {
    toast.push('Vui lòng nhập lý do thực hiện.', 'danger');
    return;
  }
  const payload = actionModal.act === 'cancel' ? { reason: txt } : (txt ? { note: txt } : {});
  await bookingAct(actionModal.act, payload);
  actionModal.open = false;
}

async function bookingAct(act, body = {}) {
  if (!detail.value?.id) return;
  if (auth.previewMode) {
    drawerOpen.value = false;
    toast.push('Chế độ xem mẫu: đã cập nhật phiếu.', 'ok');
    return;
  }
  acting.value = true;
  try {
    await api.post(`/api/booking/bookings/${detail.value.id}/${act}`, body);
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
.sec-kicker { font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.06em; color: var(--ink-faint); margin-bottom: 8px; }
.bk-list { display: flex; flex-direction: column; gap: 8px; }
.bk-item { padding: 10px 12px; border-radius: var(--r-sm); background: var(--surface-2); border: 1px solid var(--border); font-size: 13px; }
@media (max-width: 1023px) { .stat-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
@media (max-width: 560px) { .stat-grid { grid-template-columns: 1fr; } .filter-sel { width: 100%; } }
</style>
