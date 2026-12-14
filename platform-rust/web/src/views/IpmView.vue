<template>
  <div>
    <PageHeader
      title="Quản lý dự án đầu tư"
      subtitle="Vỏ giao diện theo dõi kế hoạch vốn đầu tư công, tiến độ gói thầu xây lắp và tỷ lệ giải ngân (phi-PII)"
      badge="ipm"
    >
      <template #actions>
        <BaseButton variant="secondary" size="sm" :loading="loading" @click="loadTab">
          <AppIcon name="refresh" :size="15" />
          <span>Tải lại</span>
        </BaseButton>
      </template>
    </PageHeader>

    <div class="stat-grid">
      <StatTile label="Danh mục dự án" :value="projects.length" icon="kanban" tone="accent" hint="Kế hoạch đầu tư" />
      <StatTile label="Gói thầu theo dõi" :value="packages.length" icon="box" tone="info" hint="Xây lắp & tư vấn" />
      <StatTile label="Chế độ dữ liệu" :value="'Vỏ phi-PII'" icon="shield" tone="warn" hint="Chờ kích hoạt backend" />
      <StatTile label="Trạng thái API" :value="plannedNotice ? 'Chờ backend' : 'Sẵn sàng'" icon="check" :tone="plannedNotice ? 'warn' : 'ok'" hint="/api/ipm/*" />
    </div>

    <SubNav v-model="activeTab" :tabs="navTabs" aria-label="Phân mục dự án đầu tư" />

    <FilterBar v-model="search" placeholder="Tìm mã dự án, tên công trình, giai đoạn...">
      <NSelect v-model:value="statusFilter" :options="statusOptions" aria-label="Lọc trạng thái" class="filter-sel" />
    </FilterBar>

    <div v-if="plannedNotice" class="info-banner" role="status">
      <AppIcon name="alert" :size="16" />
      <div style="flex: 1">
        <strong>Phân hệ Quản lý dự án đầu tư đang chờ lộ trình backend:</strong>
        <span> Vỏ giao diện phi-PII đã sẵn sàng trên Naive UI.</span>
      </div>
    </div>

    <div v-else-if="loadError" class="error-banner" role="alert">
      <span><strong>Không tải được dữ liệu dự án đầu tư:</strong> {{ loadError }}</span>
      <BaseButton variant="secondary" size="sm" @click="loadTab">Thử lại</BaseButton>
    </div>

    <SkeletonBlock v-if="loading" :count="4" :height="58" />
    <EmptyState v-else-if="!plannedNotice && !loadError && !filteredRows.length" icon="kanban" title="Chưa có dự án đầu tư" description="Danh mục dự án và gói thầu giải ngân sẽ hiển thị khi backend kích hoạt." />

    <DataTable v-else-if="filteredRows.length" :columns="columns" :rows="filteredRows" :selected-key="detail?.id ?? null" @row-click="openDetail">
      <template #cell-title="{ row }">
        <div class="cell-primary">{{ row.title }}</div>
        <div class="faint cell-sub">{{ row.code || `#${row.id}` }} · {{ row.stage || 'Triển khai' }}</div>
      </template>
      <template #cell-status="{ value }">
        <StatusChip :tone="value === 'done' ? 'done' : 'doing'">{{ statusLabel(value) }}</StatusChip>
      </template>
    </DataTable>

    <DetailDrawer :open="drawerOpen" :title="detail?.title || 'Chi tiết dự án đầu tư'" @close="drawerOpen = false">
      <div v-if="detail" class="kv-list">
        <div class="kv"><span class="kv-k">Mã dự án</span><span class="kv-v mono">{{ detail.code || '—' }}</span></div>
        <div class="kv"><span class="kv-k">Giai đoạn</span><span class="kv-v">{{ detail.stage || '—' }}</span></div>
        <div class="kv"><span class="kv-k">Tiến độ giải ngân</span><span class="kv-v tabular">{{ detail.disbursement || '—' }}</span></div>
      </div>
      <template #footer>
        <span class="faint">Vỏ phi-PII — kết nối API khi module được bật</span>
      </template>
    </DetailDrawer>
  </div>
</template>

<script setup>
import { computed, onMounted, ref, watch } from 'vue';
import { NSelect } from 'naive-ui';
import { api } from '@/api/client';
import { useAuthStore } from '@/stores/auth';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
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
const activeTab = ref('projects');
const search = ref('');
const statusFilter = ref('all');
const loading = ref(false);
const loadError = ref('');
const plannedNotice = ref(false);
const projects = ref([]);
const packages = ref([]);
const drawerOpen = ref(false);
const detail = ref(null);

const navTabs = [
  { key: 'projects', label: 'Danh mục dự án' },
  { key: 'packages', label: 'Gói thầu & Giải ngân' }
];
const statusOptions = [
  { label: 'Mọi trạng thái', value: 'all' },
  { label: 'Đang thi công', value: 'doing' },
  { label: 'Hoàn thành', value: 'done' }
];
const columns = [
  { key: 'title', label: 'Mã dự án / Tên công trình' },
  { key: 'disbursement', label: 'Giải ngân', align: 'right', width: '120px' },
  { key: 'status', label: 'Trạng thái' }
];

const filteredRows = computed(() => {
  const list = activeTab.value === 'packages' ? packages.value : projects.value;
  const q = search.value.trim().toLowerCase();
  return list.filter((r) => {
    if (statusFilter.value !== 'all' && r.status !== statusFilter.value) return false;
    return !q || JSON.stringify(r).toLowerCase().includes(q);
  });
});

function statusLabel(s) { return ({ doing: 'Đang thực hiện', done: 'Quyết toán' })[s] || s || '—'; }

function loadSample() {
  projects.value = [{ id: 1, code: 'DA-2026-01', title: 'Nâng cấp hạ tầng kỹ thuật khu dân cư (vỏ mẫu phi-PII)', stage: 'Thi công xây lắp', disbursement: '68%', status: 'doing' }];
  packages.value = [];
}

async function loadTab() {
  loadError.value = '';
  plannedNotice.value = false;
  loading.value = true;
  if (auth.previewMode) { loadSample(); loading.value = false; return; }
  try {
    const ep = activeTab.value === 'packages' ? '/api/ipm/packages' : '/api/ipm/projects';
    const res = await api.get(ep);
    const list = Array.isArray(res) ? res : (res?.projects || res?.packages || res?.items || []);
    if (activeTab.value === 'packages') packages.value = list;
    else projects.value = list;
  } catch (e) {
    if ([404, 501, 502].includes(e?.status)) plannedNotice.value = true;
    else loadError.value = e?.message || 'Lỗi tải dữ liệu';
  } finally {
    loading.value = false;
  }
}

function openDetail(row) { detail.value = row; drawerOpen.value = true; }
watch(activeTab, loadTab);
onMounted(loadTab);
</script>

<style scoped>
.stat-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 14px; margin-bottom: 18px; }
.filter-sel { width: 190px; }
.cell-primary { font-weight: 600; color: var(--ink); }
.cell-sub { margin-top: 2px; }
.info-banner { padding: 13px 16px; border-radius: var(--r); border: 1px solid var(--info-border); border-left: 4px solid var(--info); background: var(--info-soft); color: var(--info); display: flex; align-items: center; gap: 12px; flex-wrap: wrap; margin-bottom: 16px; font-size: 13.5px; }
.kv-list { display: flex; flex-direction: column; }
.kv { display: flex; gap: 14px; padding: 10px 0; border-bottom: 1px solid var(--border); font-size: 13.5px; }
.kv-k { width: 130px; flex-shrink: 0; color: var(--ink-faint); font-weight: 500; }
.kv-v { flex: 1; color: var(--ink); }
@media (max-width: 1023px) { .stat-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
@media (max-width: 560px) { .stat-grid { grid-template-columns: 1fr; } .filter-sel { width: 100%; } }
</style>
