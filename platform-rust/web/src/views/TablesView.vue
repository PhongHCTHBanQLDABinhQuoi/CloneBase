<template>
  <div>
    <TableWorkspace v-if="tableId" :table-id="tableId" :meta="meta" @back="back" />

    <template v-else>
      <PageHeader title="Bảng dữ liệu" subtitle="Sổ theo dõi tùy chỉnh, cột công thức, liên kết bảng, phân quyền và biểu mẫu thu thập" badge="tables">
        <template #actions>
          <BaseButton variant="secondary" size="sm" :loading="loading" @click="loadList"><AppIcon name="refresh" :size="15" /><span>Tải lại</span></BaseButton>
          <BaseButton v-if="meta.perms?.settings" variant="secondary" size="sm" @click="settingsOpen = true"><AppIcon name="settings" :size="15" /><span>Cấu hình</span></BaseButton>
          <BaseButton v-if="meta.perms?.create" @click="createOpen = true"><AppIcon name="plus" :size="16" /><span>Tạo bảng mới</span></BaseButton>
        </template>
      </PageHeader>

      <div class="stat-grid">
        <StatTile label="Bảng được xem" :value="tables.length" icon="table" tone="accent" />
        <StatTile label="Tổng bản ghi" :value="sum('record_count')" icon="list" tone="info" />
        <StatTile label="Biểu mẫu đang mở" :value="sum('form_count')" icon="file" tone="ok" />
      </div>

      <FilterBar v-model="search" placeholder="Tìm tên bảng, mô tả, người quản lý..." />
      <StateView :state="listState" icon="table" :title="search ? 'Không tìm thấy bảng phù hợp' : 'Chưa có bảng dữ liệu'" :message="error" @retry="loadList">
        <DataTable :columns="columns" :rows="filtered" @row-click="(r) => open(r.id)">
          <template #cell-name="{ row }">
            <div class="name">{{ row.name }}</div>
            <div class="faint">{{ row.description }}</div>
          </template>
          <template #cell-my_role="{ value }">
            <StatusChip :tone="value === 'manager' ? 'accent' : 'done'">{{ ROLE_LABELS[value] || '—' }}</StatusChip>
          </template>
          <template #cell-updated_at="{ value }">{{ fmtDateTime(value) }}</template>
        </DataTable>
      </StateView>

      <TableFormModal :open="createOpen" @close="createOpen = false" @saved="onCreated" />
      <SettingsModal :open="settingsOpen" @close="settingsOpen = false" @saved="loadMeta" />
    </template>
  </div>
</template>

<script setup>
import { computed, onMounted, ref, watch } from 'vue';
import { tablesApi } from '@/api/tables';
import { useDirectoryStore } from '@/stores/directory';
import { useToastStore } from '@/stores/toast';
import { useUrlQuery } from '@/composables/useUrlQuery';
import { fmtDateTime, normText } from '@/utils/format';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import DataTable from '@/components/ui/DataTable.vue';
import FilterBar from '@/components/ui/FilterBar.vue';
import PageHeader from '@/components/ui/PageHeader.vue';
import StatTile from '@/components/ui/StatTile.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import StateView from '@/components/shared/StateView.vue';
import TableWorkspace from './tables/TableWorkspace.vue';
import TableFormModal from './tables/TableFormModal.vue';
import SettingsModal from './tables/SettingsModal.vue';
import { ROLE_LABELS } from './tables/helpers';

const dir = useDirectoryStore();
const toast = useToastStore();
const { setQuery, getParam } = useUrlQuery();

const tableId = computed(() => Number(getParam('table')) || null);
const meta = ref({});
const tables = ref([]);
const loading = ref(true);
const error = ref('');
const search = ref('');
const createOpen = ref(false);
const settingsOpen = ref(false);

const columns = [
  { key: 'name', label: 'Tên bảng', minWidth: 240 },
  { key: 'owner_name', label: 'Người quản lý', width: 170 },
  { key: 'record_count', label: 'Bản ghi', align: 'right', width: 95 },
  { key: 'column_count', label: 'Cột', align: 'right', width: 70 },
  { key: 'form_count', label: 'Biểu mẫu đang mở', align: 'right', width: 130 },
  { key: 'updated_at', label: 'Cập nhật', width: 150 },
  { key: 'my_role', label: 'Quyền của tôi', width: 130 }
];
const filtered = computed(() => {
  const q = normText(search.value.trim());
  if (!q) return tables.value;
  return tables.value.filter((t) => normText(`${t.name} ${t.description || ''} ${t.owner_name || ''}`).includes(q));
});
const listState = computed(() => (loading.value ? 'loading' : error.value ? 'error' : filtered.value.length ? 'ready' : 'empty'));
const sum = (k) => tables.value.reduce((s, t) => s + Number(t[k] || 0), 0);

async function loadMeta() {
  try {
    meta.value = await tablesApi.meta();
  } catch (e) {
    toast.push(e.message, 'danger');
  }
}
async function loadList() {
  loading.value = true;
  error.value = '';
  try {
    tables.value = await tablesApi.list();
  } catch (e) {
    error.value = e.message;
    tables.value = [];
  }
  loading.value = false;
}
// Bộ lọc trên địa chỉ thuộc riêng một bảng → đổi bảng thì xóa sạch.
const CLEAR = { tab: '', record: '', view: '', q: '', mode: '', match: '', f: '', sort: '', group_col: '', date_col: '', cover_col: '' };
const open = (id) => setQuery({ ...CLEAR, table: id }, { replace: false });
const back = () => setQuery({ ...CLEAR, table: '' }, { replace: false });
function onCreated(id) {
  createOpen.value = false;
  open(id);
}

watch(tableId, (id) => { if (!id) loadList(); });
onMounted(() => {
  dir.load();
  loadMeta();
  if (!tableId.value) loadList();
});
</script>

<style scoped>
.stat-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 14px; margin-bottom: 18px; }
.name { font-weight: 600; color: var(--ink); }
@media (max-width: 640px) { .stat-grid { grid-template-columns: 1fr; } }
</style>
