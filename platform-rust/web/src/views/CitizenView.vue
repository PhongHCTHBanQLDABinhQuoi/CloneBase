<template>
  <div>
    <PageHeader
      title="Một cửa công dân"
      subtitle="Vỏ giao diện tiếp nhận, theo dõi hạn giải quyết thủ tục hành chính và phản ánh kiến nghị (phi-PII)"
      badge="citizen"
    >
      <template #actions>
        <BaseButton variant="secondary" size="sm" :loading="loading" @click="loadTab">
          <AppIcon name="refresh" :size="15" />
          <span>Tải lại</span>
        </BaseButton>
      </template>
    </PageHeader>

    <div class="stat-grid">
      <StatTile label="Hồ sơ tiếp nhận" :value="tickets.length" icon="landmark" tone="accent" hint="Trong kỳ theo dõi" />
      <StatTile label="Cảnh báo hạn SLA" :value="slaList.length" icon="clock" tone="warn" hint="Sắp đến hạn trả" />
      <StatTile label="Chế độ dữ liệu" :value="'Vỏ phi-PII'" icon="shield" tone="info" hint="Không dữ liệu dân cư" />
      <StatTile label="Trạng thái API" :value="plannedNotice ? 'Chờ backend' : 'Sẵn sàng'" icon="check" :tone="plannedNotice ? 'warn' : 'ok'" hint="/api/citizen/*" />
    </div>

    <SubNav v-model="activeTab" :tabs="navTabs" aria-label="Phân mục một cửa" />

    <FilterBar v-model="search" placeholder="Tìm mã hồ sơ, thủ tục, kênh tiếp nhận...">
      <NSelect v-model:value="statusFilter" :options="statusOptions" aria-label="Lọc trạng thái" class="filter-sel" />
    </FilterBar>

    <div v-if="plannedNotice" class="info-banner" role="status">
      <AppIcon name="alert" :size="16" />
      <div style="flex: 1">
        <strong>Phân hệ Một cửa công dân (PII) đang chờ lộ trình backend:</strong>
        <span> Vỏ giao diện phi-PII đã sẵn sàng trên Naive UI.</span>
      </div>
    </div>

    <div v-else-if="loadError" class="error-banner" role="alert">
      <span><strong>Không tải được dữ liệu một cửa:</strong> {{ loadError }}</span>
      <BaseButton variant="secondary" size="sm" @click="loadTab">Thử lại</BaseButton>
    </div>

    <SkeletonBlock v-if="loading" :count="4" :height="58" />
    <EmptyState v-else-if="!plannedNotice && !loadError && !filteredRows.length" icon="landmark" title="Chưa có hồ sơ tiếp nhận" description="Hồ sơ tiếp nhận qua bộ phận một cửa sẽ hiển thị tại đây." />

    <DataTable v-else-if="filteredRows.length" :columns="columns" :rows="filteredRows" :selected-key="detail?.id ?? null" @row-click="openDetail">
      <template #cell-title="{ row }">
        <div class="cell-primary">{{ row.title }}</div>
        <div class="faint cell-sub">{{ row.code || `#${row.id}` }} · {{ row.channel || 'Cổng dịch vụ' }}</div>
      </template>
      <template #cell-due_date="{ value }"><span class="mono">{{ formatDate(value) }}</span></template>
      <template #cell-status="{ value }">
        <StatusChip :tone="value === 'done' ? 'done' : 'review'">{{ statusLabel(value) }}</StatusChip>
      </template>
    </DataTable>

    <DetailDrawer :open="drawerOpen" :title="detail?.title || 'Chi tiết hồ sơ'" @close="drawerOpen = false">
      <div v-if="detail" class="kv-list">
        <div class="kv"><span class="kv-k">Mã tiếp nhận</span><span class="kv-v mono">{{ detail.code || '—' }}</span></div>
        <div class="kv"><span class="kv-k">Kênh nộp</span><span class="kv-v">{{ detail.channel || '—' }}</span></div>
        <div class="kv"><span class="kv-k">Hạn trả kết quả</span><span class="kv-v mono">{{ formatDate(detail.due_date) }}</span></div>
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
const activeTab = ref('tickets');
const search = ref('');
const statusFilter = ref('all');
const loading = ref(false);
const loadError = ref('');
const plannedNotice = ref(false);
const tickets = ref([]);
const slaList = ref([]);
const drawerOpen = ref(false);
const detail = ref(null);

const navTabs = [
  { key: 'tickets', label: 'Hồ sơ tiếp nhận' },
  { key: 'sla', label: 'Cảnh báo hạn giải quyết' }
];
const statusOptions = [
  { label: 'Mọi trạng thái', value: 'all' },
  { label: 'Đang giải quyết', value: 'review' },
  { label: 'Đã trả kết quả', value: 'done' }
];
const columns = [
  { key: 'title', label: 'Mã hồ sơ / Thủ tục' },
  { key: 'due_date', label: 'Hẹn trả' },
  { key: 'status', label: 'Trạng thái' }
];

const filteredRows = computed(() => {
  const list = activeTab.value === 'sla' ? slaList.value : tickets.value;
  const q = search.value.trim().toLowerCase();
  return list.filter((r) => {
    if (statusFilter.value !== 'all' && r.status !== statusFilter.value) return false;
    return !q || JSON.stringify(r).toLowerCase().includes(q);
  });
});

function statusLabel(s) { return ({ review: 'Đang giải quyết', done: 'Đã trả kết quả' })[s] || s || '—'; }
function formatDate(s) { if (!s) return '—'; const p = String(s).slice(0, 10).split('-'); return p.length === 3 ? `${p[2]}/${p[1]}/${p[0]}` : s; }

function loadSample() {
  tickets.value = [{ id: 1, code: 'MC-2026-000', title: 'Kiểm tra hồ sơ đấu nối hạ tầng (vỏ mẫu phi-PII)', channel: 'Cổng dịch vụ', due_date: '2026-12-18', status: 'review' }];
  slaList.value = [];
}

async function loadTab() {
  loadError.value = '';
  plannedNotice.value = false;
  loading.value = true;
  if (auth.previewMode) { loadSample(); loading.value = false; return; }
  try {
    const ep = activeTab.value === 'sla' ? '/api/citizen/sla' : '/api/citizen/tickets';
    const res = await api.get(ep);
    const list = Array.isArray(res) ? res : (res?.tickets || res?.items || []);
    if (activeTab.value === 'sla') slaList.value = list;
    else tickets.value = list;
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
.kv-k { width: 120px; flex-shrink: 0; color: var(--ink-faint); font-weight: 500; }
.kv-v { flex: 1; color: var(--ink); }
@media (max-width: 1023px) { .stat-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
@media (max-width: 560px) { .stat-grid { grid-template-columns: 1fr; } .filter-sel { width: 100%; } }
</style>
