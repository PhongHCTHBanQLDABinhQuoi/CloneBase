<template>
  <div>
    <PageHeader
      title="Kho tệp &amp; Tài liệu"
      subtitle="Không gian lưu trữ dùng chung, cây thư mục đơn vị, khóa sửa đổi và chia sẻ quyền"
      badge="drive"
    >
      <template #actions>
        <BaseButton variant="secondary" size="sm" :loading="loading" @click="loadAll">
          <AppIcon name="refresh" :size="15" />
          <span>Tải lại</span>
        </BaseButton>
        <BaseButton v-if="canAddFolder" @click="folderModalOpen = true">
          <AppIcon name="plus" :size="16" />
          <span>Tạo thư mục</span>
        </BaseButton>
      </template>
    </PageHeader>

    <div class="stat-grid">
      <StatTile label="Mục hiển thị" :value="rows.length" icon="folder" tone="accent" hint="Trong thư mục hiện tại" />
      <StatTile label="Thư mục" :value="folderCount" icon="box" tone="info" hint="Phân cấp lưu trữ" />
      <StatTile label="Tài liệu / Tệp" :value="fileCount" icon="file" tone="ok" hint="Hồ sơ & biểu mẫu" />
      <StatTile label="Dung lượng dùng" :value="quotaText" icon="chart" tone="warn" hint="Theo hạn mức đơn vị" />
    </div>

    <SubNav v-model="activeTab" :tabs="navTabs" aria-label="Phân mục kho tệp" />

    <div v-if="activeTab === 'list' && breadcrumbs.length" class="drive-crumbs">
      <button type="button" class="crumb-btn" @click="goFolder(null)">Gốc thư mục</button>
      <template v-for="b in breadcrumbs" :key="b.id">
        <AppIcon name="chevronRight" :size="14" />
        <button type="button" class="crumb-btn" @click="goFolder(b.id, b.name)">{{ b.name }}</button>
      </template>
    </div>

    <FilterBar v-model="search" placeholder="Tìm tên tệp, thư mục, người tạo..." />

    <div v-if="loadError" class="error-banner" role="alert">
      <span><strong>Không tải được kho tệp:</strong> {{ loadError }}</span>
      <BaseButton variant="secondary" size="sm" @click="loadList">Thử lại</BaseButton>
    </div>

    <SkeletonBlock v-else-if="loading" :count="4" :height="58" />

    <EmptyState
      v-else-if="!filteredRows.length"
      icon="folder"
      :title="search ? 'Không tìm thấy mục phù hợp' : 'Thư mục hiện chưa có mục nào'"
      description="Bạn có thể tạo thư mục mới để phân loại tài liệu hoặc xóa từ khóa tìm kiếm."
    >
      <template #action>
        <div style="display: flex; gap: 8px; flex-wrap: wrap; justify-content: center">
          <BaseButton v-if="search" variant="secondary" size="sm" @click="search = ''">Xóa tìm kiếm</BaseButton>
          <BaseButton v-if="canAddFolder" size="sm" @click="folderModalOpen = true">Tạo thư mục</BaseButton>
        </div>
      </template>
    </EmptyState>

    <DataTable v-else :columns="columns" :rows="filteredRows" :selected-key="detail?.id ?? null" @row-click="onRowClick">
      <template #cell-name="{ row }">
        <div class="cell-flex">
          <AppIcon :name="row.is_folder || row.kind === 'folder' ? 'folder' : 'file'" :size="16" />
          <div>
            <div class="cell-primary">{{ row.name }}</div>
            <div class="faint">{{ row.is_folder || row.kind === 'folder' ? 'Thư mục' : (row.mime_type || 'Tài liệu') }}</div>
          </div>
        </div>
      </template>
      <template #cell-updated_at="{ value }"><span class="mono">{{ formatDate(value) }}</span></template>
      <template #cell-status="{ row }">
        <StatusChip :tone="isLocked(row) ? 'review' : 'done'">{{ isLocked(row) ? 'Đang khóa sửa' : 'Sẵn sàng' }}</StatusChip>
      </template>
    </DataTable>

    <DetailDrawer :open="drawerOpen" :title="detail?.name || 'Chi tiết tài liệu'" @close="drawerOpen = false">
      <template #header>
        <div>
          <h3 style="font-size: 16.5px; font-weight: 700; margin: 0">{{ detail?.name || 'Chi tiết tài liệu' }}</h3>
          <div v-if="detail" class="faint" style="margin-top: 4px">{{ detail.owner_name || 'Nội bộ' }} · {{ formatDate(detail.updated_at) }}</div>
        </div>
      </template>

      <SkeletonBlock v-if="detailLoading" :count="3" :height="48" />
      <div v-else-if="detail" class="kv-list">
        <div class="kv"><span class="kv-k">Loại</span><span class="kv-v">{{ detail.is_folder || detail.type === 'folder' ? 'Thư mục' : (detail.mime_type || detail.mime || 'Tệp tài liệu') }}</span></div>
        <div class="kv"><span class="kv-k">Chủ sở hữu</span><span class="kv-v">{{ detail.owner_name || '—' }}</span></div>
        <div class="kv"><span class="kv-k">Trạng thái khóa</span><span class="kv-v">{{ isLocked(detail) ? 'Đã khóa chỉnh sửa' : 'Bình thường' }}</span></div>
        <div v-if="detail.size_label" class="kv"><span class="kv-k">Kích thước</span><span class="kv-v tabular">{{ detail.size_label }}</span></div>
      </div>

      <template #footer>
        <template v-if="detail && (detail.can || detail.perm)">
          <BaseButton v-if="canLock && !isLocked(detail)" variant="warn" size="sm" :loading="acting" @click="fileAct('lock')">Khóa tệp</BaseButton>
          <BaseButton v-if="canLock && isLocked(detail)" variant="secondary" size="sm" :loading="acting" @click="fileAct('unlock')">Mở khóa</BaseButton>
          <BaseButton v-if="canTrash" variant="danger" size="sm" :loading="acting" @click="trashItem">Đưa vào thùng rác</BaseButton>
          <span v-if="!canLock && !canTrash" class="faint">Chỉ xem theo phạm vi quyền</span>
        </template>
      </template>
    </DetailDrawer>

    <BaseModal :open="folderModalOpen" title="Tạo thư mục mới" width="460px" @close="folderModalOpen = false">
      <form id="drive-folder-form" @submit.prevent="submitFolder">
        <div class="field-group" style="margin-bottom: 0">
          <label for="dr-fname">Tên thư mục *</label>
          <NInput v-model:value="folderName" placeholder="VD: Biểu mẫu thanh quyết toán 2026" :input-props="{ id: 'dr-fname', required: true }" />
        </div>
      </form>
      <template #footer>
        <BaseButton variant="ghost" @click="folderModalOpen = false">Hủy</BaseButton>
        <BaseButton type="submit" form="drive-folder-form" :loading="creating">Tạo thư mục</BaseButton>
      </template>
    </BaseModal>
  </div>
</template>

<script setup>
import { computed, onMounted, ref, watch } from 'vue';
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

const activeTab = ref('list');
const search = ref('');
const loading = ref(false);
const loadError = ref('');
const rows = ref([]);
const quotaInfo = ref(null);
const currentFolderId = ref(null);
const breadcrumbs = ref([]);
const canAddFolder = ref(true);

const drawerOpen = ref(false);
const detailLoading = ref(false);
const detail = ref(null);
const acting = ref(false);
const folderModalOpen = ref(false);
const folderName = ref('');
const creating = ref(false);

const navTabs = [
  { key: 'list', label: 'Kho tệp' },
  { key: 'spaces', label: 'Không gian chung' },
  { key: 'shares', label: 'Được chia sẻ' }
];

const columns = [
  { key: 'name', label: 'Tên tệp / thư mục' },
  { key: 'owner_name', label: 'Người tạo' },
  { key: 'updated_at', label: 'Cập nhật' },
  { key: 'status', label: 'Trạng thái' }
];

const filteredRows = computed(() => {
  const q = search.value.trim().toLowerCase();
  if (!q) return rows.value;
  return rows.value.filter((r) => `${r.name || ''} ${r.owner_name || ''}`.toLowerCase().includes(q));
});

const folderCount = computed(() => rows.value.filter((r) => r.is_folder || r.kind === 'folder').length);
const fileCount = computed(() => rows.value.length - folderCount.value);
const quotaText = computed(() => quotaInfo.value?.used_label || 'Bình thường');

function isLocked(row) {
  return !!(row?.locked || row?.lock?.locked || row?.locked_by);
}

const canLock = computed(() => !!(detail.value?.perm?.lock || (detail.value?.can?.edit && !(detail.value?.is_folder || detail.value?.type === 'folder'))));
const canTrash = computed(() => !!(detail.value?.perm?.trash || detail.value?.can?.edit || detail.value?.can?.manage));

function formatDate(s) {
  if (!s) return '—';
  const p = String(s).slice(0, 10).split('-');
  return p.length === 3 ? `${p[2]}/${p[1]}/${p[0]}` : s;
}

function loadSample() {
  quotaInfo.value = { used_label: '124 MB / 10 GB' };
  if (activeTab.value === 'spaces') {
    rows.value = [{ id: 10, name: 'Không gian Ban QLDA Bình Quới', is_folder: true, owner_name: 'Hệ thống', updated_at: '2026-12-01' }];
    return;
  }
  if (activeTab.value === 'shares') {
    rows.value = [];
    return;
  }
  rows.value = [
    { id: 1, name: 'Hồ sơ hành chính mẫu 2026', is_folder: true, owner_name: 'Phòng HC-TH', updated_at: '2026-12-12', locked: false, perm: { lock: true } },
    { id: 2, name: 'Quy-trinh-van-hanh-NĐ30.pdf', is_folder: false, mime_type: 'PDF · 1.4 MB', size_label: '1.4 MB', owner_name: 'Tổ Văn thư', updated_at: '2026-12-10', locked: false, perm: { lock: true, trash: false } }
  ];
}

async function loadList() {
  loadError.value = '';
  loading.value = true;
  if (auth.previewMode) { loadSample(); loading.value = false; return; }
  try {
    let ep = '/api/drive/list';
    if (activeTab.value === 'spaces') ep = '/api/drive/spaces';
    else if (activeTab.value === 'shares') ep = '/api/drive/shares';
    else if (currentFolderId.value) ep = `/api/drive/list?folder_id=${encodeURIComponent(currentFolderId.value)}`;
    const res = await api.get(ep);
    if (res && (Array.isArray(res.folders) || Array.isArray(res.files))) {
      const flds = (res.folders || []).map((f) => ({ ...f, is_folder: true, kind: 'folder' }));
      const fls = (res.files || []).map((f) => ({ ...f, is_folder: false }));
      rows.value = [...flds, ...fls];
      if (typeof res.can_add === 'boolean') canAddFolder.value = res.can_add;
    } else {
      rows.value = Array.isArray(res) ? res : (res?.items || res?.spaces || res?.shares || []);
    }
  } catch (e) {
    loadError.value = e?.message || 'Không tải được kho tệp';
    rows.value = [];
  } finally {
    loading.value = false;
  }
}

async function loadAll() {
  if (auth.previewMode) { loadSample(); return; }
  api.get('/api/drive/quota').then((q) => { quotaInfo.value = q; }).catch(() => {});
  await loadList();
}

function goFolder(id, name) {
  currentFolderId.value = id;
  if (!id) breadcrumbs.value = [];
  else {
    const idx = breadcrumbs.value.findIndex((b) => b.id === id);
    if (idx >= 0) breadcrumbs.value = breadcrumbs.value.slice(0, idx + 1);
    else breadcrumbs.value.push({ id, name });
  }
  loadList();
}

async function onRowClick(row) {
  if ((row.is_folder || row.kind === 'folder' || row.type === 'folder') && activeTab.value === 'list' && !auth.previewMode) {
    goFolder(row.id, row.name);
    return;
  }
  detail.value = row;
  drawerOpen.value = true;
  if (auth.previewMode || row.is_folder || row.kind === 'folder' || row.type === 'folder') return;
  detailLoading.value = true;
  try {
    const res = await api.get(`/api/drive/files/${row.id}`);
    if (res) detail.value = { ...row, ...res, locked: !!(res.lock?.locked || res.locked || res.locked_by) };
  } catch {
    detail.value = row;
  } finally {
    detailLoading.value = false;
  }
}

async function fileAct(act) {
  if (!detail.value || auth.previewMode) {
    if (auth.previewMode && detail.value) { detail.value.locked = act === 'lock'; toast.push('Chế độ xem mẫu: đã cập nhật.', 'ok'); }
    return;
  }
  acting.value = true;
  try {
    await api.post(`/api/drive/files/${detail.value.id}/${act}`, {});
    toast.push('Đã cập nhật trạng thái tệp', 'ok');
    drawerOpen.value = false;
    await loadList();
  } catch (e) {
    toast.push(e?.message || 'Không thực hiện được', 'danger');
  } finally {
    acting.value = false;
  }
}

async function trashItem() {
  if (!detail.value || auth.previewMode) return;
  acting.value = true;
  try {
    await api.post('/api/drive/trash', { ids: [detail.value.id] });
    toast.push('Đã chuyển vào thùng rác', 'ok');
    drawerOpen.value = false;
    await loadList();
  } catch (e) {
    toast.push(e?.message || 'Không xóa được', 'danger');
  } finally {
    acting.value = false;
  }
}

async function submitFolder() {
  if (auth.previewMode) { folderModalOpen.value = false; toast.push('Chế độ xem mẫu: đã đóng.'); return; }
  if (!folderName.value.trim()) return;
  creating.value = true;
  try {
    await api.post('/api/drive/folders', { name: folderName.value.trim(), parent_id: currentFolderId.value });
    toast.push('Đã tạo thư mục', 'ok');
    folderModalOpen.value = false;
    folderName.value = '';
    await loadList();
  } catch (e) {
    toast.push(e?.message || 'Không tạo được thư mục', 'danger');
  } finally {
    creating.value = false;
  }
}

watch(activeTab, () => {
  currentFolderId.value = null;
  breadcrumbs.value = [];
  loadList();
});

onMounted(loadAll);
</script>

<style scoped>
.stat-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 14px; margin-bottom: 18px; }
.drive-crumbs { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; margin-bottom: 12px; font-size: 13px; color: var(--ink-soft); }
.crumb-btn { border: 0; background: transparent; padding: 3px 6px; border-radius: 6px; color: var(--accent-strong); font-weight: 600; }
.crumb-btn:hover { background: var(--accent-soft); }
.cell-flex { display: flex; align-items: center; gap: 10px; }
.cell-primary { font-weight: 600; color: var(--ink); }
.kv-list { display: flex; flex-direction: column; }
.kv { display: flex; gap: 14px; padding: 10px 0; border-bottom: 1px solid var(--border); font-size: 13.5px; }
.kv-k { width: 126px; flex-shrink: 0; color: var(--ink-faint); font-weight: 500; }
.kv-v { flex: 1; color: var(--ink); }
@media (max-width: 1023px) { .stat-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
@media (max-width: 560px) { .stat-grid { grid-template-columns: 1fr; } }
</style>
