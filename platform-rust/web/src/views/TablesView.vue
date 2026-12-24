<template>
  <div>
    <PageHeader
      title="Bảng dữ liệu đa chiều"
      subtitle="Quản lý sổ theo dõi tùy chỉnh, cột công thức, phân quyền thành viên và biểu mẫu thu thập dữ liệu"
      badge="tables"
    >
      <template #actions>
        <BaseButton variant="secondary" size="sm" :loading="loading" @click="loadAll">
          <AppIcon name="refresh" :size="15" />
          <span>Tải lại</span>
        </BaseButton>
        <BaseButton v-if="canCreateTable" @click="createOpen = true">
          <AppIcon name="plus" :size="16" />
          <span>Tạo bảng mới</span>
        </BaseButton>
      </template>
    </PageHeader>

    <div class="stat-grid">
      <StatTile label="Tổng số bảng" :value="tables.length" icon="table" tone="accent" hint="Đang có quyền truy cập" />
      <StatTile label="Tổng bản ghi" :value="totalRecords" icon="list" tone="info" hint="Trên tất cả các bảng" />
      <StatTile label="Biểu mẫu thu thập" :value="totalForms" icon="file" tone="ok" hint="Đang bật nhận dữ liệu" />
      <StatTile label="Bảng đang chọn" :value="selectedTable ? selectedTable.name : 'Chưa chọn'" icon="eye" tone="warn" hint="Xem dòng dữ liệu" />
    </div>

    <SubNav v-model="activeTab" :tabs="navTabs" aria-label="Phân mục bảng dữ liệu" />

    <template v-if="activeTab === 'records' && selectedTable">
      <FilterBar v-model="recordSearch" :placeholder="`Tìm bản ghi trong ${selectedTable.name}...`">
        <BaseButton v-if="canEditTable" size="sm" @click="openAddRecord">
          <AppIcon name="plus" :size="15" />
          <span>Thêm bản ghi</span>
        </BaseButton>
        <BaseButton size="sm" variant="secondary" @click="activeTab = 'tables'">Quay lại danh sách bảng</BaseButton>
      </FilterBar>
      <SkeletonBlock v-if="recLoading" :count="4" :height="54" />
      <EmptyState v-else-if="!filteredRecords.length" icon="table" title="Bảng chưa có bản ghi nào" description="Thêm dữ liệu mới hoặc chọn bảng khác từ danh sách.">
        <template #action>
          <BaseButton v-if="canEditTable" size="sm" @click="openAddRecord">Thêm bản ghi</BaseButton>
        </template>
      </EmptyState>
      <DataTable v-else :columns="recordColumns" :rows="filteredRecords" :clickable="canEditTable" @row-click="openEditRecord" />
    </template>

    <template v-else>
      <FilterBar v-model="search" placeholder="Tìm tên bảng, mô tả, người phụ trách..." />

      <div v-if="loadError" class="error-banner" role="alert">
        <span><strong>Không tải được danh sách bảng dữ liệu:</strong> {{ loadError }}</span>
        <BaseButton variant="secondary" size="sm" @click="loadAll">Thử lại</BaseButton>
      </div>

      <SkeletonBlock v-else-if="loading" :count="4" :height="58" />

      <EmptyState
        v-else-if="!filteredTables.length"
        icon="table"
        :title="search ? 'Không tìm thấy bảng dữ liệu phù hợp' : 'Chưa có bảng dữ liệu nào'"
        description="Tạo bảng dữ liệu mới để tổ chức sổ theo dõi chuyên môn."
      >
        <template #action>
          <div style="display: flex; gap: 8px; flex-wrap: wrap; justify-content: center">
            <BaseButton v-if="search" variant="secondary" size="sm" @click="search = ''">Xóa tìm kiếm</BaseButton>
            <BaseButton v-if="canCreateTable" size="sm" @click="createOpen = true">Tạo bảng mới</BaseButton>
          </div>
        </template>
      </EmptyState>

      <DataTable
        v-else
        :columns="tableCols"
        :rows="filteredTables"
        :selected-key="detail?.id ?? null"
        @row-click="openDetail"
      >
        <template #cell-name="{ row }">
          <div class="cell-primary">{{ row.name }}</div>
          <div class="faint cell-sub">{{ row.description || 'Bảng dữ liệu tùy chỉnh' }}</div>
        </template>
        <template #cell-my_role="{ value }">
          <StatusChip :tone="value === 'manager' ? 'accent' : 'done'">{{ roleLabel(value) }}</StatusChip>
        </template>
      </DataTable>
    </template>

    <DetailDrawer :open="drawerOpen" :title="detail?.name || 'Chi tiết bảng dữ liệu'" @close="drawerOpen = false">
      <template #header>
        <div>
          <h3 style="font-size: 16.5px; font-weight: 700; margin: 0">{{ detail?.name || 'Chi tiết bảng dữ liệu' }}</h3>
          <div v-if="detail" style="display: flex; align-items: center; gap: 8px; margin-top: 6px">
            <StatusChip :tone="detail.my_role === 'manager' ? 'accent' : 'done'">{{ roleLabel(detail.my_role) }}</StatusChip>
          </div>
        </div>
      </template>

      <SkeletonBlock v-if="detailLoading" :count="3" :height="48" />
      <div v-else-if="detail">
        <div class="kv-list">
          <div class="kv"><span class="kv-k">Chủ quản</span><span class="kv-v">{{ detail.owner_name || '—' }}</span></div>
          <div class="kv"><span class="kv-k">Số bản ghi</span><span class="kv-v tabular">{{ detail.record_count ?? 0 }}</span></div>
          <div class="kv"><span class="kv-k">Số cột</span><span class="kv-v tabular">{{ detail.column_count ?? detail.columns?.length ?? 0 }}</span></div>
          <div v-if="detail.description" class="kv"><span class="kv-k">Mô tả</span><span class="kv-v">{{ detail.description }}</span></div>
        </div>
      </div>

      <template #footer>
        <template v-if="detail">
          <BaseButton size="sm" @click="viewTableRecords(detail)">
            <AppIcon name="table" :size="15" />
            <span>Xem dữ liệu bảng</span>
          </BaseButton>
          <BaseButton v-if="detail.perm?.manage" variant="secondary" size="sm" @click="openEditTable(detail)">Chỉnh sửa</BaseButton>
          <BaseButton v-if="detail.perm?.manage" variant="danger" size="sm" @click="confirmDeleteTableOpen = true">Xóa bảng</BaseButton>
        </template>
      </template>
    </DetailDrawer>

    <BaseModal :open="confirmDeleteTableOpen" title="Xác nhận xóa bảng dữ liệu" width="420px" @close="confirmDeleteTableOpen = false">
      <p style="margin: 0; color: var(--ink-soft)">Bạn có chắc chắn muốn xóa bảng <strong>{{ detail?.name }}</strong>?</p>
      <template #footer>
        <BaseButton variant="ghost" @click="confirmDeleteTableOpen = false">Đóng</BaseButton>
        <BaseButton variant="danger" :loading="acting" @click="deleteTable">Xóa bảng</BaseButton>
      </template>
    </BaseModal>

    <BaseModal :open="createOpen" :title="editingTableId ? 'Chỉnh sửa thông tin bảng' : 'Tạo bảng dữ liệu mới'" @close="closeTableForm">
      <form id="tbl-create-form" @submit.prevent="submitCreate">
        <div class="field-group">
          <label for="tb-name">Tên bảng dữ liệu *</label>
          <NInput v-model:value="form.name" placeholder="VD: Sổ theo dõi hợp đồng tư vấn 2026" :input-props="{ id: 'tb-name', required: true }" />
        </div>
        <div class="field-group" style="margin-bottom: 0">
          <label for="tb-desc">Mô tả cấu trúc</label>
          <NInput v-model:value="form.description" type="textarea" :autosize="{ minRows: 3, maxRows: 5 }" placeholder="Mục đích sử dụng của bảng..." :input-props="{ id: 'tb-desc' }" />
        </div>
      </form>
      <template #footer>
        <BaseButton variant="ghost" @click="closeTableForm">Hủy</BaseButton>
        <BaseButton type="submit" form="tbl-create-form" :loading="creating">{{ editingTableId ? 'Lưu thay đổi' : 'Tạo bảng' }}</BaseButton>
      </template>
    </BaseModal>

    <BaseModal :open="addRecOpen" :title="`${editingRecordId ? 'Chỉnh sửa' : 'Thêm'} bản ghi — ${selectedTable?.name || ''}`" @close="closeRecordForm">
      <form id="tbl-rec-form" @submit.prevent="submitAddRecord">
        <div v-for="col in editableColumns" :key="col.id" class="field-group">
          <label :for="`rec-c${col.id}`">{{ col.name }}</label>
          <NInput
            :value="recForm[`c${col.id}`] ?? ''"
            @update:value="(v) => { recForm[`c${col.id}`] = v; }"
            :placeholder="`Nhập ${col.name.toLowerCase()}...`"
            :input-props="{ id: `rec-c${col.id}`, type: col.type === 'number' || col.type === 'currency' ? 'number' : col.type === 'date' ? 'date' : 'text' }"
          />
        </div>
        <div v-if="!editableColumns.length" class="faint">Bảng chưa khai báo cột nhập liệu.</div>
      </form>
      <template #footer>
        <BaseButton v-if="editingRecordId && canEditTable" variant="danger" :loading="addingRec" @click="deleteRecord">Xóa bản ghi</BaseButton>
        <BaseButton variant="ghost" @click="closeRecordForm">Hủy</BaseButton>
        <BaseButton type="submit" form="tbl-rec-form" :loading="addingRec" :disabled="!editableColumns.length">{{ editingRecordId ? 'Lưu thay đổi' : 'Lưu bản ghi' }}</BaseButton>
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

const activeTab = ref('tables');
const search = ref('');
const recordSearch = ref('');
const loading = ref(false);
const recLoading = ref(false);
const loadError = ref('');

const tables = ref([]);
const selectedTable = ref(null);
const records = ref([]);
const metaPerms = ref({});

const drawerOpen = ref(false);
const detailLoading = ref(false);
const detail = ref(null);
const acting = ref(false);
const confirmDeleteTableOpen = ref(false);
const createOpen = ref(false);
const editingTableId = ref(null);
const creating = ref(false);
const form = reactive({ name: '', description: '' });

const addRecOpen = ref(false);
const editingRecordId = ref(null);
const addingRec = ref(false);
const recForm = reactive({});

const canCreateTable = computed(() => !!(auth.previewMode || metaPerms.value?.create));
const canEditTable = computed(() => !!(auth.previewMode || selectedTable.value?.perm?.edit));
const editableColumns = computed(() => (selectedTable.value?.columns || []).filter((c) => !['formula', 'file', 'link', 'user'].includes(c.type)));

const navTabs = computed(() => {
  const tabs = [{ key: 'tables', label: 'Danh sách bảng', count: tables.value.length || null }];
  if (selectedTable.value) tabs.push({ key: 'records', label: `Dữ liệu: ${selectedTable.value.name}` });
  return tabs;
});

const tableCols = [
  { key: 'name', label: 'Tên bảng dữ liệu' },
  { key: 'owner_name', label: 'Chủ quản' },
  { key: 'record_count', label: 'Bản ghi', align: 'right', width: '95px' },
  { key: 'my_role', label: 'Quyền của tôi' }
];

const recordColumns = computed(() => {
  const cols = selectedTable.value?.columns || [];
  if (!cols.length) return [{ key: 'seq', label: 'STT', width: '75px' }, { key: 'label', label: 'Bản ghi' }];
  return cols.slice(0, 6).map((c) => ({ key: `c${c.id}`, label: c.name }));
});

const totalRecords = computed(() => tables.value.reduce((s, t) => s + Number(t.record_count || 0), 0));
const totalForms = computed(() => tables.value.reduce((s, t) => s + Number(t.form_count || 0), 0));

const filteredTables = computed(() => {
  const q = search.value.trim().toLowerCase();
  if (!q) return tables.value;
  return tables.value.filter((t) => `${t.name || ''} ${t.description || ''} ${t.owner_name || ''}`.toLowerCase().includes(q));
});

const filteredRecords = computed(() => {
  const q = recordSearch.value.trim().toLowerCase();
  if (!q) return records.value;
  return records.value.filter((r) => JSON.stringify(r).toLowerCase().includes(q));
});

function roleLabel(r) {
  return ({ manager: 'Quản lý', editor: 'Biên tập', viewer: 'Xem' })[r] || 'Xem';
}

function loadSample() {
  metaPerms.value = { create: true, forms: true };
  tables.value = [
    {
      id: 1,
      name: 'Sổ theo dõi tiến độ gói thầu 2026 (mẫu)',
      description: 'Theo dõi giai đoạn, giá trị và đơn vị tư vấn',
      owner_name: 'Phòng KT-DA',
      record_count: 2,
      column_count: 3,
      form_count: 1,
      my_role: 'manager',
      perm: { view: true, edit: true, manage: true },
      columns: [
        { id: 1, name: 'Tên gói thầu', type: 'text' },
        { id: 2, name: 'Đơn vị phụ trách', type: 'text' },
        { id: 3, name: 'Tình trạng', type: 'text' }
      ]
    }
  ];
}

function formatCellValue(v, linksForCol) {
  if (Array.isArray(linksForCol) && linksForCol.length) {
    return linksForCol.map((x) => x.label || `#${x.id}`).join(', ');
  }
  if (v === null || v === undefined || v === '') return '—';
  if (typeof v === 'boolean') return v ? 'Có' : 'Không';
  if (Array.isArray(v)) return v.join(', ');
  return String(v);
}

async function loadAll() {
  loadError.value = '';
  loading.value = true;
  if (auth.previewMode) {
    loadSample();
    loading.value = false;
    return;
  }
  api.get('/api/tables/meta').then((m) => { if (m?.perms) metaPerms.value = m.perms; }).catch(() => {});
  try {
    const res = await api.get('/api/tables');
    tables.value = Array.isArray(res) ? res : (res?.tables || res?.items || []);
  } catch (e) {
    loadError.value = e?.message || 'Không tải được bảng dữ liệu';
    tables.value = [];
  } finally {
    loading.value = false;
  }
}

async function openDetail(row) {
  drawerOpen.value = true;
  if (auth.previewMode) {
    detail.value = row;
    return;
  }
  detailLoading.value = true;
  try {
    detail.value = await api.get(`/api/tables/${row.id}`);
  } catch {
    detail.value = row;
  } finally {
    detailLoading.value = false;
  }
}

async function viewTableRecords(tbl) {
  selectedTable.value = tbl;
  drawerOpen.value = false;
  activeTab.value = 'records';
  if (auth.previewMode) {
    records.value = [
      { id: 1, c1: 'Gói TV-01: Khảo sát địa hình (mẫu)', c2: 'Phòng KT-DA', c3: 'Đang triển khai', _raw: { c1: 'Gói TV-01: Khảo sát địa hình (mẫu)', c2: 'Phòng KT-DA', c3: 'Đang triển khai' } },
      { id: 2, c1: 'Gói XL-02: Cải tạo hệ thống thoát nước (mẫu)', c2: 'Tổ Giám sát', c3: 'Hoàn thành', _raw: { c1: 'Gói XL-02: Cải tạo hệ thống thoát nước (mẫu)', c2: 'Tổ Giám sát', c3: 'Hoàn thành' } }
    ];
    return;
  }
  recLoading.value = true;
  try {
    if (!tbl.columns || !tbl.perm) {
      const fullTbl = await api.get(`/api/tables/${tbl.id}`).catch(() => null);
      if (fullTbl) selectedTable.value = fullTbl;
    }
    const res = await api.get(`/api/tables/${tbl.id}/records`);
    const list = Array.isArray(res) ? res : (res?.records || res?.rows || res?.items || []);
    records.value = list.map((r) => {
      const dataObj = r.data || r.values || r.cells || {};
      const flat = { id: r.id, seq: r.seq, label: r.label || `Bản ghi ${r.seq || r.id}`, _raw: dataObj };
      const linksObj = r.links || {};
      for (const col of (selectedTable.value?.columns || [])) {
        const k = `c${col.id}`;
        flat[k] = formatCellValue(dataObj[k], linksObj[k]);
      }
      if (!selectedTable.value?.columns?.length && typeof dataObj === 'object') {
        for (const [k, v] of Object.entries(dataObj)) flat[k] = formatCellValue(v);
      }
      return flat;
    });
  } catch (e) {
    toast.push(e?.status === 401 ? 'Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại.' : (e?.message || 'Không tải được dữ liệu dòng'), 'danger');
    records.value = [];
  } finally {
    recLoading.value = false;
  }
}

function openEditTable(tbl) {
  editingTableId.value = tbl.id;
  form.name = tbl.name || '';
  form.description = tbl.description || '';
  createOpen.value = true;
}

function closeTableForm() {
  createOpen.value = false;
  editingTableId.value = null;
}

function openAddRecord() {
  editingRecordId.value = null;
  for (const k of Object.keys(recForm)) delete recForm[k];
  addRecOpen.value = true;
}

function openEditRecord(row) {
  if (!canEditTable.value) return;
  editingRecordId.value = row.id;
  for (const k of Object.keys(recForm)) delete recForm[k];
  const raw = row._raw || {};
  for (const col of editableColumns.value) {
    const k = `c${col.id}`;
    recForm[k] = raw[k] != null ? String(raw[k]) : '';
  }
  addRecOpen.value = true;
}

function closeRecordForm() {
  addRecOpen.value = false;
  editingRecordId.value = null;
}

async function submitAddRecord() {
  if (!selectedTable.value?.id) return;
  if (auth.previewMode) {
    closeRecordForm();
    toast.push('Chế độ xem mẫu: đã đóng.', 'ok');
    return;
  }
  addingRec.value = true;
  try {
    const payload = {};
    for (const col of editableColumns.value) {
      const k = `c${col.id}`;
      const val = recForm[k];
      if (val !== undefined && val !== '') payload[k] = col.type === 'number' || col.type === 'currency' ? Number(val) : val;
    }
    if (editingRecordId.value) {
      await api.put(`/api/tables/${selectedTable.value.id}/records/${editingRecordId.value}`, { data: payload });
      toast.push('Đã cập nhật bản ghi', 'ok');
    } else {
      await api.post(`/api/tables/${selectedTable.value.id}/records`, { data: payload });
      toast.push('Đã thêm bản ghi mới', 'ok');
    }
    closeRecordForm();
    await viewTableRecords(selectedTable.value);
    await loadAll();
  } catch (e) {
    toast.push(e?.status === 401 ? 'Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại.' : (e?.message || 'Không lưu được bản ghi'), 'danger');
  } finally {
    addingRec.value = false;
  }
}

async function deleteRecord() {
  if (!selectedTable.value?.id || !editingRecordId.value) return;
  if (auth.previewMode) {
    closeRecordForm();
    return;
  }
  addingRec.value = true;
  try {
    await api.del(`/api/tables/${selectedTable.value.id}/records/${editingRecordId.value}`);
    toast.push('Đã xóa bản ghi', 'ok');
    closeRecordForm();
    await viewTableRecords(selectedTable.value);
    await loadAll();
  } catch (e) {
    toast.push(e?.status === 401 ? 'Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại.' : (e?.message || 'Không xóa được bản ghi'), 'danger');
  } finally {
    addingRec.value = false;
  }
}

async function submitCreate() {
  if (auth.previewMode) {
    closeTableForm();
    toast.push('Chế độ xem mẫu: đã đóng.', 'ok');
    return;
  }
  if (!form.name.trim()) return;
  creating.value = true;
  try {
    const payload = { name: form.name.trim(), description: form.description || undefined };
    if (editingTableId.value) {
      await api.put(`/api/tables/${editingTableId.value}`, payload);
      toast.push('Đã cập nhật bảng dữ liệu', 'ok');
      drawerOpen.value = false;
    } else {
      await api.post('/api/tables', payload);
      toast.push('Đã tạo bảng dữ liệu mới', 'ok');
    }
    closeTableForm();
    form.name = '';
    form.description = '';
    await loadAll();
  } catch (e) {
    toast.push(e?.status === 401 ? 'Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại.' : (e?.message || 'Không lưu được bảng'), 'danger');
  } finally {
    creating.value = false;
  }
}

async function deleteTable() {
  if (!detail.value?.id) return;
  if (auth.previewMode) {
    confirmDeleteTableOpen.value = false;
    drawerOpen.value = false;
    return;
  }
  acting.value = true;
  try {
    await api.del(`/api/tables/${detail.value.id}`);
    toast.push('Đã xóa bảng dữ liệu', 'ok');
    confirmDeleteTableOpen.value = false;
    drawerOpen.value = false;
    if (selectedTable.value?.id === detail.value.id) {
      selectedTable.value = null;
      activeTab.value = 'tables';
    }
    await loadAll();
  } catch (e) {
    toast.push(e?.status === 401 ? 'Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại.' : (e?.message || 'Không xóa được bảng'), 'danger');
  } finally {
    acting.value = false;
  }
}

onMounted(loadAll);
</script>

<style scoped>
.stat-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 14px; margin-bottom: 18px; }
.cell-primary { font-weight: 600; color: var(--ink); }
.cell-sub { margin-top: 2px; }
.kv-list { display: flex; flex-direction: column; }
.kv { display: flex; gap: 14px; padding: 10px 0; border-bottom: 1px solid var(--border); font-size: 13.5px; }
.kv-k { width: 120px; flex-shrink: 0; color: var(--ink-faint); font-weight: 500; }
.kv-v { flex: 1; color: var(--ink); }
@media (max-width: 1023px) { .stat-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
@media (max-width: 560px) { .stat-grid { grid-template-columns: 1fr; } }
</style>
