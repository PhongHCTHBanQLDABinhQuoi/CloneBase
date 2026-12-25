<template>
  <div>
    <PageHeader :title="cfg.title" :subtitle="cfg.subtitle" :badge="cfg.id">
      <template #actions>
        <BaseButton variant="secondary" size="sm" :loading="loading" @click="loadCurrent">
          <AppIcon name="refresh" :size="15" />
          <span>Tải lại</span>
        </BaseButton>
        <BaseButton v-if="cfg.primaryLabel" @click="openCreate">
          <AppIcon name="plus" :size="16" />
          <span>{{ cfg.primaryLabel }}</span>
        </BaseButton>
      </template>
    </PageHeader>

    <div class="stat-grid">
      <StatTile label="Tổng bản ghi" :value="rows.length" :icon="cfg.icon" tone="accent" :hint="activeTabLabel" />
      <StatTile label="Đang hoạt động / mở" :value="activeCount" icon="check" tone="ok" hint="Theo danh sách hiện tại" />
      <StatTile label="Chờ xử lý / duyệt" :value="pendingCount" icon="clock" tone="warn" hint="Cần theo dõi" />
      <StatTile label="Phạm vi API" :value="cfg.plannedApi ? 'Sẵn vỏ UI' : 'Kết nối thật'" icon="shield" :tone="cfg.plannedApi ? 'info' : 'accent'" :hint="activeTabEndpoint" />
    </div>

    <SubNav v-if="navTabs.length > 1" v-model="activeTab" :tabs="navTabs" :aria-label="`Phân mục ${cfg.title}`" />

    <FilterBar v-model="search" :placeholder="`Tìm trong ${cfg.title.toLowerCase()}...`">
      <NSelect
        v-model:value="statusFilter"
        :options="statusOptions"
        aria-label="Lọc trạng thái"
        class="filter-sel"
      />
    </FilterBar>

    <div v-if="plannedNotice" class="info-banner" role="status">
      <AppIcon name="alert" :size="16" />
      <div style="flex: 1">
        <strong>Phân hệ đang chờ backend hoàn thiện tuyến API:</strong>
        <span> Giao diện và cấu trúc biểu mẫu của <b>{{ cfg.title }}</b> đã sẵn sàng; endpoint <code>{{ activeTabEndpoint }}</code> chưa kích hoạt trên máy chủ hiện tại.</span>
      </div>
      <a href="/app" class="banner-link">Kiểm tra bản /app</a>
    </div>

    <div v-else-if="loadError" class="error-banner" role="alert">
      <span><strong>Không tải được dữ liệu {{ cfg.title.toLowerCase() }}:</strong> {{ loadError }}</span>
      <BaseButton variant="secondary" size="sm" @click="loadCurrent">Thử lại</BaseButton>
    </div>

    <SkeletonBlock v-if="loading" :count="4" :height="58" />

    <EmptyState
      v-else-if="!plannedNotice && !loadError && !filteredRows.length"
      :icon="cfg.icon"
      :title="search || statusFilter !== 'all' ? 'Không tìm thấy bản ghi phù hợp' : `Chưa có dữ liệu trong ${activeTabLabel.toLowerCase()}`"
      :description="cfg.primaryLabel ? 'Bạn có thể nhấn nút tạo mới hoặc đổi điều kiện lọc.' : 'Dữ liệu phát sinh từ backend sẽ tự động hiển thị tại đây.'"
    >
      <template #action>
        <div style="display: flex; gap: 8px; flex-wrap: wrap; justify-content: center">
          <BaseButton v-if="search || statusFilter !== 'all'" variant="secondary" size="sm" @click="resetFilters">Xóa bộ lọc</BaseButton>
          <BaseButton v-if="cfg.primaryLabel" size="sm" @click="openCreate">
            <AppIcon name="plus" :size="15" />
            <span>{{ cfg.primaryLabel }}</span>
          </BaseButton>
        </div>
      </template>
    </EmptyState>

    <DataTable
      v-else-if="filteredRows.length"
      :columns="tableColumns"
      :rows="filteredRows"
      :selected-key="detail?.id ?? null"
      @row-click="openDetail"
    >
      <template v-for="col in tableColumns" :key="col.key" #[`cell-${col.key}`]="{ row, value }">
        <template v-if="col.type === 'status'">
          <StatusChip :tone="statusTone(value)">{{ statusLabel(value) }}</StatusChip>
        </template>
        <template v-else-if="col.format === 'date'">
          <span class="mono">{{ formatDate(value) }}</span>
        </template>
        <template v-else-if="col.subKey">
          <div class="cell-primary">{{ value ?? '—' }}</div>
          <div v-if="row[col.subKey]" class="faint cell-sub">{{ row[col.subKey] }}</div>
        </template>
        <template v-else>
          <span :class="{ tabular: col.align === 'right' }">{{ value ?? '—' }}</span>
        </template>
      </template>
    </DataTable>

    <!-- Ngăn chi tiết bản ghi -->
    <DetailDrawer :open="drawerOpen" :title="detailTitle" @close="drawerOpen = false">
      <template #header>
        <div>
          <h3 style="font-size: 17px; font-weight: 700; margin: 0">{{ detailTitle }}</h3>
          <div v-if="detail?.status" style="display: flex; align-items: center; gap: 8px; margin-top: 6px">
            <StatusChip :tone="statusTone(detail.status)">{{ statusLabel(detail.status) }}</StatusChip>
          </div>
        </div>
      </template>

      <SkeletonBlock v-if="detailLoading" :count="3" :height="44" />
      <div v-else-if="detail" class="kv-list">
        <div v-for="f in cfg.detailFields" :key="f.key" class="kv">
          <span class="kv-k">{{ f.label }}</span>
          <span class="kv-v">{{ f.format === 'date' ? formatDate(detail[f.key]) : (detail[f.key] ?? '—') }}</span>
        </div>
      </div>

      <template #footer>
        <template v-if="visibleActions.length">
          <BaseButton
            v-for="act in visibleActions"
            :key="act.label"
            :variant="act.tone || 'secondary'"
            size="sm"
            :loading="acting"
            @click="runAction(act)"
          >
            <AppIcon v-if="act.icon" :name="act.icon" :size="15" />
            <span>{{ act.label }}</span>
          </BaseButton>
        </template>
        <span v-else class="faint">Thao tác hiển thị theo cờ quyền từ backend</span>
      </template>
    </DetailDrawer>

    <!-- Modal Tạo mới -->
    <BaseModal v-if="cfg.primaryLabel" :open="createOpen" :title="cfg.primaryLabel" @close="createOpen = false">
      <form id="ws-create-form" @submit.prevent="submitCreate">
        <div v-for="f in cfg.createFields" :key="f.key" class="field-group">
          <label :for="`cf-${f.key}`">{{ f.label }}</label>
          <NSelect
            v-if="f.type === 'select'"
            v-model:value="formState[f.key]"
            :options="f.options || []"
            :input-props="{ id: `cf-${f.key}` }"
          />
          <NInput
            v-else-if="f.type === 'textarea'"
            v-model:value="formState[f.key]"
            type="textarea"
            :autosize="{ minRows: 3, maxRows: 5 }"
            :placeholder="f.placeholder || ''"
            :input-props="{ id: `cf-${f.key}`, required: !!f.required }"
          />
          <NInput
            v-else
            v-model:value="formState[f.key]"
            :placeholder="f.type === 'date' ? '' : (f.placeholder || '')"
            :input-props="{ id: `cf-${f.key}`, type: f.type === 'date' ? 'date' : 'text', required: !!f.required }"
          />
        </div>
      </form>
      <template #footer>
        <BaseButton variant="ghost" @click="createOpen = false">Hủy</BaseButton>
        <BaseButton type="submit" form="ws-create-form" :loading="creating">Lưu &amp; Gửi</BaseButton>
      </template>
    </BaseModal>
  </div>
</template>

<script setup>
import { computed, reactive, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import { NInput, NSelect } from 'naive-ui';
import { api } from '@/api/client';
import { WORKSPACE_MODULES } from '@/config/modulesRegistry';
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

const route = useRoute();
const auth = useAuthStore();
const toast = useToastStore();

const moduleId = computed(() => route.meta?.moduleId || 'news');
const cfg = computed(() => WORKSPACE_MODULES[moduleId.value] || WORKSPACE_MODULES.news);

const activeTab = ref('');
const search = ref('');
const statusFilter = ref('all');
const loading = ref(false);
const loadError = ref('');
const plannedNotice = ref(false);
const rows = ref([]);

const drawerOpen = ref(false);
const detailLoading = ref(false);
const detail = ref(null);
const acting = ref(false);

const createOpen = ref(false);
const creating = ref(false);
const formState = reactive({});

const navTabs = computed(() => (cfg.value.tabs || []).map((t) => ({ key: t.key, label: t.label })));
const currentTabDef = computed(() => cfg.value.tabs?.find((t) => t.key === activeTab.value) || cfg.value.tabs?.[0]);
const activeTabLabel = computed(() => currentTabDef.value?.label || cfg.value.title);
const activeTabEndpoint = computed(() => currentTabDef.value?.endpoint || '—');
const tableColumns = computed(() => cfg.value.columns || []);

const statusOptions = [
  { label: 'Mọi trạng thái', value: 'all' },
  { label: 'Đang mở / Hoạt động', value: 'active' },
  { label: 'Đang thực hiện', value: 'doing' },
  { label: 'Chờ xử lý / duyệt', value: 'pending' },
  { label: 'Hoàn tất', value: 'done' }
];

const filteredRows = computed(() => {
  const q = search.value.trim().toLowerCase();
  return rows.value.filter((r) => {
    if (statusFilter.value !== 'all') {
      const s = String(r.status || '').toLowerCase();
      if (statusFilter.value === 'pending' && !['pending', 'review'].includes(s)) return false;
      else if (statusFilter.value === 'active' && !['active', 'scheduled', 'published', 'pinned'].includes(s)) return false;
      else if (!['pending', 'active'].includes(statusFilter.value) && s !== statusFilter.value) return false;
    }
    if (!q) return true;
    return JSON.stringify(r).toLowerCase().includes(q);
  });
});

const activeCount = computed(() => rows.value.filter((r) => ['active', 'doing', 'scheduled', 'published', 'pinned'].includes(String(r.status || '').toLowerCase())).length);
const pendingCount = computed(() => rows.value.filter((r) => ['pending', 'review'].includes(String(r.status || '').toLowerCase())).length);

const detailTitle = computed(() => {
  const d = detail.value;
  if (!d) return `Chi tiết ${cfg.value.title.toLowerCase()}`;
  return d.title || d.name || d.full_name || d.code || `Chi tiết #${d.id || ''}`;
});

const visibleActions = computed(() => {
  const perm = detail.value?.perm;
  if (!perm || !cfg.value.actions?.length) return [];
  return cfg.value.actions.filter((a) => !a.perm || !!perm[a.perm]);
});

const STATUS_MAP = {
  active: ['Hoạt động', 'done'],
  published: ['Đã đăng', 'done'],
  pinned: ['Ghim nổi bật', 'accent'],
  scheduled: ['Đã lên lịch', 'info'],
  doing: ['Đang xử lý', 'doing'],
  pending: ['Chờ duyệt', 'review'],
  review: ['Chờ xử lý', 'review'],
  done: ['Hoàn tất', 'done'],
  approved: ['Đã duyệt', 'done'],
  rejected: ['Từ chối', 'danger'],
  cancelled: ['Đã hủy', 'cancelled']
};

function statusLabel(s) {
  const k = String(s || '').toLowerCase();
  return (STATUS_MAP[k] && STATUS_MAP[k][0]) || (s || '—');
}
function statusTone(s) {
  const k = String(s || '').toLowerCase();
  return (STATUS_MAP[k] && STATUS_MAP[k][1]) || 'todo';
}
function formatDate(s) {
  if (!s) return '—';
  const str = String(s).slice(0, 10);
  const p = str.split('-');
  return p.length === 3 ? `${p[2]}/${p[1]}/${p[0]}` : str;
}

function extractRows(res, listKeys = []) {
  if (Array.isArray(res)) return res;
  if (!res || typeof res !== 'object') return [];
  for (const k of listKeys) {
    if (Array.isArray(res[k])) return res[k];
  }
  if (Array.isArray(res.items)) return res.items;
  return res.id ? [res] : [];
}

function resetFilters() {
  search.value = '';
  statusFilter.value = 'all';
}

async function loadCurrent() {
  const tab = currentTabDef.value;
  if (!tab) return;
  loadError.value = '';
  plannedNotice.value = false;
  loading.value = true;
  if (auth.previewMode) {
    const sample = cfg.value.sampleRows?.[tab.key];
    rows.value = Array.isArray(sample) ? sample : [];
    // Phân hệ không khai báo dữ liệu mẫu (vd: Quản trị) thì báo "chờ API", không bịa bản ghi.
    if (!sample && cfg.value.plannedApi) plannedNotice.value = true;
    loading.value = false;
    return;
  }
  try {
    const res = await api.get(tab.endpoint);
    rows.value = extractRows(res, tab.listKeys);
  } catch (e) {
    rows.value = [];
    if (cfg.value.plannedApi && (e?.status === 404 || e?.status === 501 || e?.status === 502)) {
      plannedNotice.value = true;
    } else {
      loadError.value = e?.message || 'Lỗi tải dữ liệu';
    }
  } finally {
    loading.value = false;
  }
}

async function openDetail(row) {
  drawerOpen.value = true;
  if (auth.previewMode || !cfg.value.detailEndpoint || !row?.id) {
    detail.value = row;
    return;
  }
  detailLoading.value = true;
  detail.value = null;
  try {
    const ep = cfg.value.detailEndpoint.replace('{id}', encodeURIComponent(row.id));
    detail.value = await api.get(ep);
  } catch {
    detail.value = row;
  } finally {
    detailLoading.value = false;
  }
}

function openCreate() {
  for (const k of Object.keys(formState)) delete formState[k];
  for (const f of cfg.value.createFields || []) {
    formState[f.key] = f.default ?? '';
  }
  createOpen.value = true;
}

async function submitCreate() {
  if (auth.previewMode) {
    toast.push('Chế độ xem mẫu: đã đóng hộp thoại.');
    createOpen.value = false;
    return;
  }
  creating.value = true;
  try {
    await api.post(cfg.value.createEndpoint, { ...formState });
    toast.push('Đã lưu dữ liệu thành công', 'ok');
    createOpen.value = false;
    await loadCurrent();
  } catch (e) {
    toast.push(e?.message || 'Không thể lưu biểu mẫu', 'danger');
  } finally {
    creating.value = false;
  }
}

async function runAction(act) {
  if (!detail.value) return;
  if (auth.previewMode) {
    toast.push(`Chế độ xem mẫu: đã mô phỏng "${act.label}".`, 'ok');
    drawerOpen.value = false;
    return;
  }
  acting.value = true;
  try {
    const ep = act.endpoint.replace('{id}', encodeURIComponent(detail.value.id));
    await api.post(ep, act.body || {});
    toast.push(`Đã thực hiện: ${act.label}`, 'ok');
    drawerOpen.value = false;
    await loadCurrent();
  } catch (e) {
    toast.push(e?.message || 'Thao tác không thành công', 'danger');
  } finally {
    acting.value = false;
  }
}

watch(
  moduleId,
  () => {
    activeTab.value = cfg.value.tabs?.[0]?.key || '';
    search.value = '';
    statusFilter.value = 'all';
    drawerOpen.value = false;
    createOpen.value = false;
    loadCurrent();
  },
  { immediate: true }
);

watch(activeTab, () => {
  loadCurrent();
});
</script>

<style scoped>
.stat-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 14px;
  margin-bottom: 18px;
}
.filter-sel {
  width: 200px;
}
.cell-primary {
  font-weight: 600;
  color: var(--ink);
}
.cell-sub {
  margin-top: 2px;
}
.info-banner {
  padding: 13px 16px;
  border-radius: var(--r);
  border: 1px solid var(--info-border);
  border-left: 4px solid var(--info);
  background: var(--info-soft);
  color: var(--info);
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
  margin-bottom: 16px;
  font-size: 13.5px;
}
.banner-link {
  padding: 5px 11px;
  border-radius: var(--r-sm);
  border: 1px solid var(--info-border);
  background: var(--surface);
  color: var(--ink);
  font-size: 12.5px;
  font-weight: 600;
}
.kv-list {
  display: flex;
  flex-direction: column;
}
.kv {
  display: flex;
  gap: 14px;
  padding: 10px 0;
  border-bottom: 1px solid var(--border);
  font-size: 13.5px;
}
.kv-k {
  width: 120px;
  flex-shrink: 0;
  color: var(--ink-faint);
  font-weight: 500;
}
.kv-v {
  flex: 1;
  color: var(--ink);
  white-space: pre-wrap;
}
@media (max-width: 1023px) {
  .stat-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
@media (max-width: 560px) {
  .stat-grid { grid-template-columns: 1fr; }
  .filter-sel { width: 100%; }
}
</style>
