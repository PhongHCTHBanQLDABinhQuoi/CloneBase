<template>
  <div>
    <PageHeader
      title="Tiền lương &amp; Phụ cấp"
      subtitle="Vỏ giao diện bảng tính lương kỳ, danh mục khoản phụ cấp và đối soát công (phi-PII, chờ backend)"
      badge="payroll"
    >
      <template #actions>
        <BaseButton variant="secondary" size="sm" :loading="loading" @click="loadTab">
          <AppIcon name="refresh" :size="15" />
          <span>Tải lại</span>
        </BaseButton>
      </template>
    </PageHeader>

    <div class="stat-grid">
      <StatTile label="Kỳ chi trả" :value="runs.length" icon="banknote" tone="accent" hint="Bảng tổng hợp kỳ" />
      <StatTile label="Khoản mục lương" :value="components.length" icon="list" tone="info" hint="Cấu hình ngạch/phụ cấp" />
      <StatTile label="Chế độ dữ liệu" :value="'Vỏ phi-PII'" icon="shield" tone="warn" hint="Chờ kích hoạt bảo mật" />
      <StatTile label="Trạng thái API" :value="plannedNotice ? 'Chờ backend' : 'Sẵn sàng'" icon="clock" :tone="plannedNotice ? 'warn' : 'ok'" hint="/api/payroll/*" />
    </div>

    <SubNav v-model="activeTab" :tabs="navTabs" aria-label="Phân mục tiền lương" />

    <FilterBar v-model="search" placeholder="Tìm kỳ lương, khoản mục, ghi chú...">
      <NSelect v-model:value="statusFilter" :options="statusOptions" aria-label="Lọc trạng thái" class="filter-sel" />
    </FilterBar>

    <div v-if="plannedNotice" class="info-banner" role="status">
      <AppIcon name="alert" :size="16" />
      <div style="flex: 1">
        <strong>Phân hệ Tiền lương (PII nặng) chỉ kích hoạt sau khi HCTH phê duyệt:</strong>
        <span> Vỏ giao diện phi-PII đã sẵn sàng; không hiển thị hoặc lưu số liệu lương cá nhân thật ở client.</span>
      </div>
    </div>

    <div v-else-if="loadError" class="error-banner" role="alert">
      <span><strong>Không tải được dữ liệu tiền lương:</strong> {{ loadError }}</span>
      <BaseButton variant="secondary" size="sm" @click="loadTab">Thử lại</BaseButton>
    </div>

    <SkeletonBlock v-if="loading" :count="4" :height="58" />

    <EmptyState
      v-else-if="!plannedNotice && !loadError && !filteredRows.length"
      icon="banknote"
      title="Chưa có dữ liệu kỳ lương"
      description="Số liệu bảng lương chỉ hiển thị khi phân hệ được kích hoạt và theo phân quyền."
    />

    <DataTable v-else-if="filteredRows.length" :columns="columns" :rows="filteredRows" :selected-key="detail?.id ?? null" @row-click="openDetail">
      <template #cell-title="{ row }">
        <div class="cell-primary">{{ row.title }}</div>
        <div class="faint cell-sub">{{ row.scope_label || 'Cấu hình chung' }}</div>
      </template>
      <template #cell-status="{ value }">
        <StatusChip :tone="value === 'done' || value === 'active' ? 'done' : 'review'">{{ statusLabel(value) }}</StatusChip>
      </template>
    </DataTable>

    <DetailDrawer :open="drawerOpen" :title="detail?.title || 'Chi tiết kỳ lương'" @close="drawerOpen = false">
      <template #header>
        <div>
          <h3 style="font-size: 16.5px; font-weight: 700; margin: 0">{{ detail?.title || 'Chi tiết kỳ lương' }}</h3>
          <div v-if="detail" style="margin-top: 6px">
            <StatusChip :tone="detail.status === 'active' ? 'done' : 'review'">{{ statusLabel(detail.status) }}</StatusChip>
          </div>
        </div>
      </template>
      <div v-if="detail" class="kv-list">
        <div class="kv"><span class="kv-k">Kỳ áp dụng</span><span class="kv-v mono">{{ detail.period || '—' }}</span></div>
        <div class="kv"><span class="kv-k">Phạm vi</span><span class="kv-v">{{ detail.scope_label || '—' }}</span></div>
      </div>
      <template #footer>
        <span class="faint">Dữ liệu nhạy cảm chỉ được phép tải theo quyền backend</span>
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
const activeTab = ref('runs');
const search = ref('');
const statusFilter = ref('all');
const loading = ref(false);
const loadError = ref('');
const plannedNotice = ref(false);

const runs = ref([]);
const components = ref([]);
const drawerOpen = ref(false);
const detail = ref(null);

const navTabs = [
  { key: 'runs', label: 'Kỳ chi trả lương' },
  { key: 'components', label: 'Khoản mục lương' }
];
const statusOptions = [
  { label: 'Mọi trạng thái', value: 'all' },
  { label: 'Đang đối soát', value: 'review' },
  { label: 'Hoạt động', value: 'active' }
];
const columns = [
  { key: 'title', label: 'Kỳ lương / Khoản mục' },
  { key: 'period', label: 'Kỳ áp dụng' },
  { key: 'status', label: 'Trạng thái' }
];

const filteredRows = computed(() => {
  const list = activeTab.value === 'components' ? components.value : runs.value;
  const q = search.value.trim().toLowerCase();
  return list.filter((r) => {
    if (statusFilter.value !== 'all' && r.status !== statusFilter.value) return false;
    return !q || JSON.stringify(r).toLowerCase().includes(q);
  });
});

function statusLabel(s) { return ({ review: 'Đang đối soát', active: 'Đang áp dụng', done: 'Đã chốt' })[s] || s || '—'; }

function loadSample() {
  runs.value = [{ id: 1, title: 'Bảng dự toán lương kỳ 12/2026 (vỏ mẫu phi-PII)', scope_label: 'Không chứa số liệu cá nhân thật', period: '2026-12', status: 'review' }];
  components.value = [{ id: 10, title: 'Lương ngạch bậc + Phụ cấp chức vụ (mẫu)', scope_label: 'Cấu hình chung hệ thống', period: '2026', status: 'active' }];
}

async function loadTab() {
  loadError.value = '';
  plannedNotice.value = false;
  loading.value = true;
  if (auth.previewMode) { loadSample(); loading.value = false; return; }
  try {
    const ep = activeTab.value === 'components' ? '/api/payroll/components' : '/api/payroll/runs';
    const res = await api.get(ep);
    const list = Array.isArray(res) ? res : (res?.runs || res?.components || res?.items || []);
    if (activeTab.value === 'components') components.value = list;
    else runs.value = list;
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
