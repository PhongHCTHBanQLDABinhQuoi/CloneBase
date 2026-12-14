<template>
  <div>
    <PageHeader
      title="Giải phóng mặt bằng"
      subtitle="Vỏ giao diện theo dõi dự án thu hồi đất, tiến độ bàn giao mặt bằng và giải quyết kiến nghị (phi-PII)"
      badge="gpmb"
    >
      <template #actions>
        <BaseButton variant="secondary" size="sm" :loading="loading" @click="loadTab">
          <AppIcon name="refresh" :size="15" />
          <span>Tải lại</span>
        </BaseButton>
      </template>
    </PageHeader>

    <div class="stat-grid">
      <StatTile label="Dự án GPMB" :value="projects.length" icon="hardhat" tone="accent" hint="Đang theo dõi" />
      <StatTile label="Tiến độ bàn giao" :value="parcels.length" icon="chart" tone="info" hint="Hồ sơ thửa/hạng mục" />
      <StatTile label="Chế độ dữ liệu" :value="'Vỏ phi-PII'" icon="shield" tone="warn" hint="Không dữ liệu hộ dân" />
      <StatTile label="Trạng thái API" :value="plannedNotice ? 'Chờ backend' : 'Sẵn sàng'" icon="check" :tone="plannedNotice ? 'warn' : 'ok'" hint="/api/gpmb/*" />
    </div>

    <SubNav v-model="activeTab" :tabs="navTabs" aria-label="Phân mục giải phóng mặt bằng" />

    <FilterBar v-model="search" placeholder="Tìm mã dự án, hạng mục, khu vực...">
      <NSelect v-model:value="statusFilter" :options="statusOptions" aria-label="Lọc trạng thái" class="filter-sel" />
    </FilterBar>

    <div v-if="plannedNotice" class="info-banner" role="status">
      <AppIcon name="alert" :size="16" />
      <div style="flex: 1">
        <strong>Phân hệ Giải phóng mặt bằng (PII) đang chờ lộ trình backend:</strong>
        <span> Vỏ giao diện phi-PII đã hoàn thiện trên Naive UI.</span>
      </div>
    </div>

    <div v-else-if="loadError" class="error-banner" role="alert">
      <span><strong>Không tải được dữ liệu GPMB:</strong> {{ loadError }}</span>
      <BaseButton variant="secondary" size="sm" @click="loadTab">Thử lại</BaseButton>
    </div>

    <SkeletonBlock v-if="loading" :count="4" :height="58" />
    <EmptyState v-else-if="!plannedNotice && !loadError && !filteredRows.length" icon="hardhat" title="Chưa có dự án GPMB" description="Danh mục dự án giải phóng mặt bằng sẽ hiển thị khi backend kích hoạt." />

    <DataTable v-else-if="filteredRows.length" :columns="columns" :rows="filteredRows" :selected-key="detail?.id ?? null" @row-click="openDetail">
      <template #cell-title="{ row }">
        <div class="cell-primary">{{ row.title }}</div>
        <div class="faint cell-sub">{{ row.code || `#${row.id}` }} · {{ row.area_label || 'Khu vực' }}</div>
      </template>
      <template #cell-status="{ value }">
        <StatusChip :tone="value === 'done' ? 'done' : 'doing'">{{ statusLabel(value) }}</StatusChip>
      </template>
    </DataTable>

    <DetailDrawer :open="drawerOpen" :title="detail?.title || 'Chi tiết hạng mục GPMB'" @close="drawerOpen = false">
      <div v-if="detail" class="kv-list">
        <div class="kv"><span class="kv-k">Mã hạng mục</span><span class="kv-v mono">{{ detail.code || '—' }}</span></div>
        <div class="kv"><span class="kv-k">Khu vực</span><span class="kv-v">{{ detail.area_label || '—' }}</span></div>
        <div class="kv"><span class="kv-k">Tiến độ bàn giao</span><span class="kv-v tabular">{{ detail.progress || '—' }}</span></div>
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
const parcels = ref([]);
const drawerOpen = ref(false);
const detail = ref(null);

const navTabs = [
  { key: 'projects', label: 'Dự án GPMB' },
  { key: 'parcels', label: 'Tiến độ bàn giao' }
];
const statusOptions = [
  { label: 'Mọi trạng thái', value: 'all' },
  { label: 'Đang triển khai', value: 'doing' },
  { label: 'Hoàn tất', value: 'done' }
];
const columns = [
  { key: 'title', label: 'Hạng mục công trình' },
  { key: 'progress', label: 'Tỷ lệ bàn giao', align: 'right', width: '140px' },
  { key: 'status', label: 'Trạng thái' }
];

const filteredRows = computed(() => {
  const list = activeTab.value === 'parcels' ? parcels.value : projects.value;
  const q = search.value.trim().toLowerCase();
  return list.filter((r) => {
    if (statusFilter.value !== 'all' && r.status !== statusFilter.value) return false;
    return !q || JSON.stringify(r).toLowerCase().includes(q);
  });
});

function statusLabel(s) { return ({ doing: 'Đang triển khai', done: 'Hoàn thành' })[s] || s || '—'; }

function loadSample() {
  projects.value = [{ id: 1, code: 'GPMB-01', title: 'Mở rộng tuyến hẻm dân sinh khu phố (vỏ mẫu phi-PII)', area_label: 'Khu vực A', progress: '82% mặt bằng', status: 'doing' }];
  parcels.value = [];
}

async function loadTab() {
  loadError.value = '';
  plannedNotice.value = false;
  loading.value = true;
  if (auth.previewMode) { loadSample(); loading.value = false; return; }
  try {
    const ep = activeTab.value === 'parcels' ? '/api/gpmb/parcels' : '/api/gpmb/projects';
    const res = await api.get(ep);
    const list = Array.isArray(res) ? res : (res?.projects || res?.parcels || res?.items || []);
    if (activeTab.value === 'parcels') parcels.value = list;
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
