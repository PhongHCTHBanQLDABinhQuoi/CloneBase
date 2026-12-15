<template>
  <div>
    <PageHeader
      title="Quản lý Tài sản"
      subtitle="Theo dõi tài sản công, trang thiết bị cấp phát, phiếu điều chuyển và kiểm kê định kỳ"
      badge="assets"
    >
      <template #actions>
        <BaseButton variant="secondary" size="sm" :loading="loading" @click="loadAll">
          <AppIcon name="refresh" :size="15" />
          <span>Tải lại</span>
        </BaseButton>
        <BaseButton v-if="canManage" @click="openCreate">
          <AppIcon name="plus" :size="16" />
          <span>Khai báo tài sản</span>
        </BaseButton>
      </template>
    </PageHeader>

    <div class="stat-grid">
      <StatTile label="Tổng tài sản" :value="assets.length" icon="box" tone="accent" hint="Trong sổ quản lý" />
      <StatTile label="Đang giao tôi giữ" :value="myAssets.length" icon="userCheck" tone="ok" hint="Trách nhiệm cá nhân" />
      <StatTile label="Phiếu điều chuyển" :value="moves.length" icon="send" tone="info" hint="Luân chuyển tài sản" />
      <StatTile label="Đợt kiểm kê" :value="audits.length" icon="check" tone="warn" hint="Đối soát thực tế" />
    </div>

    <SubNav v-model="activeTab" :tabs="navTabs" aria-label="Phân mục tài sản" />

    <FilterBar v-model="search" placeholder="Tìm mã tài sản, tên thiết bị, người giữ, vị trí...">
      <NSelect v-if="activeTab === 'all'" v-model:value="statusFilter" :options="statusOptions" aria-label="Lọc trạng thái" class="filter-sel" />
    </FilterBar>

    <div v-if="loadError" class="error-banner" role="alert">
      <span><strong>Không tải được dữ liệu tài sản:</strong> {{ loadError }}</span>
      <BaseButton variant="secondary" size="sm" @click="loadTab">Thử lại</BaseButton>
    </div>

    <SkeletonBlock v-else-if="loading" :count="4" :height="58" />

    <EmptyState
      v-else-if="!filteredRows.length"
      icon="box"
      :title="search || statusFilter !== 'all' ? 'Không tìm thấy tài sản phù hợp' : 'Chưa có dữ liệu trong mục này'"
      description="Khai báo tài sản mới hoặc chuyển mục để xem danh sách điều chuyển, kiểm kê."
    >
      <template #action>
        <div style="display: flex; gap: 8px; flex-wrap: wrap; justify-content: center">
          <BaseButton v-if="search || statusFilter !== 'all'" variant="secondary" size="sm" @click="resetFilters">Xóa bộ lọc</BaseButton>
          <BaseButton v-if="canManage" size="sm" @click="openCreate">Khai báo tài sản</BaseButton>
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
      <template #cell-name="{ row }">
        <div class="cell-primary">{{ row.name || row.title || `Mục #${row.id}` }}</div>
        <div class="faint cell-sub">{{ row.code || `#${row.id}` }}{{ row.category_name ? ` · ${row.category_name}` : '' }}</div>
      </template>
      <template #cell-status="{ value }">
        <StatusChip :tone="statusTone(value)">{{ statusLabel(value) }}</StatusChip>
      </template>
    </DataTable>

    <DetailDrawer :open="drawerOpen" :title="detail?.name || detail?.title || 'Chi tiết tài sản'" @close="drawerOpen = false">
      <template #header>
        <div>
          <h3 style="font-size: 16.5px; font-weight: 700; margin: 0">{{ detail?.name || detail?.title || 'Chi tiết tài sản' }}</h3>
          <div v-if="detail" style="display: flex; align-items: center; gap: 8px; margin-top: 6px; flex-wrap: wrap">
            <span class="mono">{{ detail.code || `#${detail.id}` }}</span>
            <StatusChip v-if="detail.status" :tone="statusTone(detail.status)">{{ statusLabel(detail.status) }}</StatusChip>
          </div>
        </div>
      </template>

      <SkeletonBlock v-if="detailLoading" :count="3" :height="48" />
      <div v-else-if="detail" class="kv-list">
        <div v-if="detail.kind_label" class="kv"><span class="kv-k">Phân loại</span><span class="kv-v">{{ detail.kind_label }}</span></div>
        <div v-if="detail.category_name" class="kv"><span class="kv-k">Nhóm tài sản</span><span class="kv-v">{{ detail.category_name }}</span></div>
        <div v-if="detail.holder_name" class="kv"><span class="kv-k">Người giữ</span><span class="kv-v">{{ detail.holder_name }}</span></div>
        <div v-if="detail.department_name" class="kv"><span class="kv-k">Đơn vị</span><span class="kv-v">{{ detail.department_name }}</span></div>
        <div v-if="detail.location_name" class="kv"><span class="kv-k">Vị trí đặt</span><span class="kv-v">{{ detail.location_name }}</span></div>
        <div v-if="detail.original_cost != null" class="kv"><span class="kv-k">Nguyên giá</span><span class="kv-v tabular">{{ formatMoney(detail.original_cost) }}</span></div>
        <div v-if="detail.remaining != null" class="kv"><span class="kv-k">Giá trị còn lại</span><span class="kv-v tabular">{{ formatMoney(detail.remaining) }}</span></div>
        <div v-if="detail.pending_move?.code" class="kv"><span class="kv-k">Phiếu chờ nhận</span><span class="kv-v mono">{{ detail.pending_move.code }}</span></div>
        <div v-if="detail.note || detail.description" class="kv"><span class="kv-k">Ghi chú</span><span class="kv-v">{{ detail.note || detail.description }}</span></div>
      </div>

      <template #footer>
        <template v-if="detail && activeTab !== 'moves' && activeTab !== 'audits'">
          <BaseButton v-if="detail.perm?.confirm && detail.pending_move?.id" variant="ok" size="sm" :loading="acting" @click="confirmPendingMove('confirm')">
            <AppIcon name="check" :size="15" />
            <span>Xác nhận nhận</span>
          </BaseButton>
          <BaseButton v-if="detail.perm?.confirm && detail.pending_move?.id" variant="danger" size="sm" :loading="acting" @click="confirmPendingMove('reject')">Từ chối nhận</BaseButton>
          <BaseButton v-if="detail.perm?.manage" variant="secondary" size="sm" :loading="acting" @click="openEdit(detail)">Chỉnh sửa</BaseButton>
          <BaseButton v-if="detail.perm?.manage" variant="danger" size="sm" :loading="acting" @click="confirmDeleteOpen = true">Xóa</BaseButton>
          <span v-if="!detail.perm?.confirm && !detail.perm?.manage" class="faint">Quản lý biến động tài sản theo phân quyền từ máy chủ</span>
        </template>
        <span v-else class="faint">Quản lý biến động tài sản theo phân quyền từ máy chủ</span>
      </template>
    </DetailDrawer>

    <BaseModal :open="confirmDeleteOpen" title="Xác nhận xóa tài sản" width="420px" @close="confirmDeleteOpen = false">
      <p style="margin: 0; color: var(--ink-soft)">Bạn có chắc muốn xóa tài sản <strong>{{ detail?.name }}</strong>? Chỉ xóa được tài sản chưa phát sinh biến động/khấu hao.</p>
      <template #footer>
        <BaseButton variant="ghost" @click="confirmDeleteOpen = false">Đóng</BaseButton>
        <BaseButton variant="danger" :loading="acting" @click="deleteAsset">Xóa tài sản</BaseButton>
      </template>
    </BaseModal>

    <BaseModal :open="createOpen" :title="editingId ? 'Chỉnh sửa thông tin tài sản' : 'Khai báo tài sản mới'" @close="closeForm">
      <form id="ast-create-form" @submit.prevent="submitCreate">
        <div class="field-group">
          <label for="as-name">Tên tài sản / Thiết bị *</label>
          <NInput v-model:value="form.name" placeholder="VD: Máy trạm văn phòng phòng KT-DA" :input-props="{ id: 'as-name', required: true }" />
        </div>
        <div class="field-row">
          <div class="field-group">
            <label for="as-cat">Nhóm tài sản *</label>
            <NSelect v-model:value="form.category_id" :options="catOptions" placeholder="Chọn nhóm..." :input-props="{ id: 'as-cat' }" />
          </div>
          <div class="field-group">
            <label for="as-code">Mã kiểm kê</label>
            <NInput v-model:value="form.code" placeholder="Để trống nếu cấp tự động" :input-props="{ id: 'as-code' }" />
          </div>
        </div>
        <div class="field-group" style="margin-bottom: 0">
          <label for="as-note">Thông số kỹ thuật / Ghi chú</label>
          <NInput v-model:value="form.note" type="textarea" :autosize="{ minRows: 3, maxRows: 5 }" placeholder="Cấu hình, số seri, tình trạng..." :input-props="{ id: 'as-note' }" />
        </div>
      </form>
      <template #footer>
        <BaseButton variant="ghost" @click="closeForm">Hủy</BaseButton>
        <BaseButton type="submit" form="ast-create-form" :loading="creating">{{ editingId ? 'Lưu thay đổi' : 'Lưu tài sản' }}</BaseButton>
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

const activeTab = ref('all');
const search = ref('');
const statusFilter = ref('all');
const loading = ref(false);
const loadError = ref('');

const assets = ref([]);
const myAssets = ref([]);
const moves = ref([]);
const audits = ref([]);
const categories = ref([]);
const metaPerm = ref({});

const drawerOpen = ref(false);
const detailLoading = ref(false);
const detail = ref(null);
const acting = ref(false);
const confirmDeleteOpen = ref(false);
const createOpen = ref(false);
const editingId = ref(null);
const creating = ref(false);
const form = reactive({ name: '', code: '', category_id: null, note: '' });

const canManage = computed(() => !!(auth.previewMode || metaPerm.value?.manage));

const navTabs = computed(() => [
  { key: 'all', label: 'Tất cả tài sản', count: assets.value.length || null },
  { key: 'mine', label: 'Đang giữ', count: myAssets.value.length || null },
  { key: 'moves', label: 'Điều chuyển' },
  { key: 'audits', label: 'Kiểm kê' }
]);

const statusOptions = [
  { label: 'Mọi trạng thái', value: 'all' },
  { label: 'Đang sử dụng', value: 'in_use' },
  { label: 'Lưu kho', value: 'in_stock' },
  { label: 'Bảo trì', value: 'maintenance' },
  { label: 'Thanh lý', value: 'disposed' }
];

const assetCols = [
  { key: 'name', label: 'Tài sản / Nhóm' },
  { key: 'holder_name', label: 'Người / Phòng giữ' },
  { key: 'location_name', label: 'Vị trí' },
  { key: 'status', label: 'Trạng thái' }
];

const moveCols = [
  { key: 'code', label: 'Mã phiếu' },
  { key: 'name', label: 'Nội dung điều chuyển' },
  { key: 'status', label: 'Trạng thái' }
];

const activeColumns = computed(() => (activeTab.value === 'moves' || activeTab.value === 'audits' ? moveCols : assetCols));
const catOptions = computed(() => categories.value.map((c) => ({ label: c.name, value: c.id })));

const filteredRows = computed(() => {
  const list = activeTab.value === 'mine' ? myAssets.value : (activeTab.value === 'moves' ? moves.value : (activeTab.value === 'audits' ? audits.value : assets.value));
  const q = search.value.trim().toLowerCase();
  return list.filter((r) => {
    if (activeTab.value === 'all' && statusFilter.value !== 'all' && r.status !== statusFilter.value) return false;
    if (!q) return true;
    return JSON.stringify(r).toLowerCase().includes(q);
  });
});

function statusLabel(s) {
  return ({ in_use: 'Đang dùng', unused: 'Chưa sử dụng', active: 'Đang dùng', in_stock: 'Lưu kho', broken: 'Hỏng', repairing: 'Đang sửa chữa', maintenance: 'Bảo trì', pending_disposal: 'Chờ thanh lý', disposed: 'Đã thanh lý', lost: 'Mất', completed: 'Hoàn tất', done: 'Hoàn tất', pending: 'Chờ xác nhận', in_progress: 'Đang thực hiện', cancelled: 'Đã hủy' })[s] || s || 'Đang dùng';
}
function statusTone(s) {
  return ({ in_use: 'done', active: 'done', completed: 'done', done: 'done', in_stock: 'info', unused: 'info', maintenance: 'warn', repairing: 'warn', broken: 'danger', pending: 'review', in_progress: 'review', pending_disposal: 'warn', disposed: 'cancelled', lost: 'danger', cancelled: 'cancelled' })[s] || 'done';
}
function formatMoney(v) {
  if (v == null || v === '') return '—';
  return `${Number(v).toLocaleString('vi-VN')} đ`;
}
function resetFilters() {
  search.value = '';
  statusFilter.value = 'all';
}

function loadSample() {
  metaPerm.value = { manage: true, report: true };
  categories.value = [{ id: 1, name: 'Thiết bị CNTT' }];
  assets.value = [
    { id: 1, code: 'TS-0012', name: 'Máy in laser đa năng phòng HC-TH (mẫu)', category_id: 1, category_name: 'Thiết bị CNTT', holder_name: 'Phòng HC-TH', location_name: 'Tầng 1', status: 'in_use', perm: { manage: true } }
  ];
  myAssets.value = [
    { id: 2, code: 'TS-0045', name: 'Máy tính xách tay công vụ (mẫu)', category_id: 1, category_name: 'Thiết bị CNTT', holder_name: 'Chế độ xem mẫu', location_name: 'Cá nhân', status: 'in_use', perm: { manage: true } }
  ];
  moves.value = [];
  audits.value = [];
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
    if (activeTab.value === 'mine') {
      const res = await api.get('/api/assets/mine');
      myAssets.value = Array.isArray(res) ? res : (res?.items || res?.assets || []);
    } else if (activeTab.value === 'moves') {
      const res = await api.get('/api/assets/moves');
      moves.value = Array.isArray(res) ? res : (res?.items || res?.moves || []);
    } else if (activeTab.value === 'audits') {
      const res = await api.get('/api/assets/audits');
      audits.value = Array.isArray(res) ? res : (res?.items || res?.audits || []);
    } else {
      const res = await api.get('/api/assets');
      assets.value = Array.isArray(res) ? res : (res?.items || res?.assets || []);
    }
  } catch (e) {
    loadError.value = e?.message || 'Không tải được dữ liệu tài sản';
  } finally {
    loading.value = false;
  }
}

async function loadAll() {
  if (auth.previewMode) {
    loadSample();
    return;
  }
  api.get('/api/assets/meta').then((m) => { if (m?.perm) metaPerm.value = m.perm; }).catch(() => {});
  api.get('/api/assets/categories').then((c) => {
    categories.value = Array.isArray(c) ? c : (c?.categories || c?.items || []);
    if (!form.category_id && categories.value.length) form.category_id = categories.value[0].id;
  }).catch(() => {});
  api.get('/api/assets/mine').then((r) => { myAssets.value = Array.isArray(r) ? r : (r?.items || r?.assets || []); }).catch(() => {});
  await loadTab();
}

function openCreate() {
  editingId.value = null;
  form.name = '';
  form.code = '';
  form.note = '';
  form.category_id = categories.value[0]?.id || null;
  createOpen.value = true;
}

function openEdit(row) {
  editingId.value = row.id;
  form.name = row.name || '';
  form.code = row.code || '';
  form.category_id = row.category_id ?? (categories.value[0]?.id || null);
  form.note = row.note || row.description || '';
  createOpen.value = true;
}

function closeForm() {
  createOpen.value = false;
  editingId.value = null;
}

async function confirmPendingMove(action) {
  const mid = detail.value?.pending_move?.id;
  if (!mid || auth.previewMode) return;
  acting.value = true;
  try {
    await api.post(`/api/assets/moves/${mid}/${action}`, {});
    toast.push(action === 'confirm' ? 'Đã xác nhận nhận tài sản' : 'Đã từ chối bàn giao', 'ok');
    drawerOpen.value = false;
    await loadAll();
  } catch (e) {
    toast.push(e?.message || 'Thao tác thất bại', 'danger');
  } finally {
    acting.value = false;
  }
}

async function openDetail(row) {
  drawerOpen.value = true;
  if (auth.previewMode || activeTab.value === 'moves' || activeTab.value === 'audits') {
    detail.value = row;
    return;
  }
  detailLoading.value = true;
  try {
    detail.value = await api.get(`/api/assets/${row.id}`);
  } catch {
    detail.value = row;
  } finally {
    detailLoading.value = false;
  }
}

async function submitCreate() {
  if (auth.previewMode) {
    closeForm();
    toast.push('Chế độ xem mẫu: đã đóng.', 'ok');
    return;
  }
  if (!form.name.trim() || !form.category_id) {
    toast.push('Vui lòng nhập tên tài sản và chọn nhóm tài sản.', 'danger');
    return;
  }
  creating.value = true;
  try {
    const payload = {
      name: form.name.trim(),
      code: form.code || undefined,
      category_id: form.category_id,
      note: form.note || undefined
    };
    if (editingId.value) {
      await api.put(`/api/assets/${editingId.value}`, payload);
      toast.push('Đã cập nhật thông tin tài sản', 'ok');
      drawerOpen.value = false;
    } else {
      await api.post('/api/assets', payload);
      toast.push('Đã khai báo tài sản mới', 'ok');
    }
    closeForm();
    await loadAll();
  } catch (e) {
    toast.push(e?.status === 401 ? 'Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại.' : (e?.message || 'Không lưu được tài sản'), 'danger');
  } finally {
    creating.value = false;
  }
}

async function deleteAsset() {
  if (!detail.value?.id) return;
  if (auth.previewMode) {
    confirmDeleteOpen.value = false;
    drawerOpen.value = false;
    toast.push('Chế độ xem mẫu: đã mô phỏng xóa.', 'ok');
    return;
  }
  acting.value = true;
  try {
    await api.del(`/api/assets/${detail.value.id}`);
    toast.push('Đã xóa tài sản', 'ok');
    confirmDeleteOpen.value = false;
    drawerOpen.value = false;
    await loadAll();
  } catch (e) {
    toast.push(e?.status === 401 ? 'Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại.' : (e?.message || 'Không xóa được tài sản'), 'danger');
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
.kv-k { width: 126px; flex-shrink: 0; color: var(--ink-faint); font-weight: 500; }
.kv-v { flex: 1; color: var(--ink); }
@media (max-width: 1023px) { .stat-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
@media (max-width: 560px) { .stat-grid { grid-template-columns: 1fr; } .filter-sel { width: 100%; } }
</style>
