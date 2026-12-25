<template>
  <div>
    <div class="ob-tiles">
      <StatTile :label="meta.perms?.manage ? 'Đang thực hiện' : 'Đang thực hiện tôi được xem'" :value="counts.all ?? '—'" icon="userCheck" />
      <StatTile label="Tôi phụ trách đầu mục" :value="counts.mine ?? '—'" icon="tasks" tone="info" />
      <StatTile label="Quy trình của tôi" :value="counts.me ?? '—'" icon="user" tone="ok" />
      <StatTile label="Nhân sự tôi quản lý" :value="counts.team ?? '—'" icon="users" tone="warn" />
    </div>

    <SubNav :model-value="scope" :tabs="scopeTabs" aria-label="Phạm vi quy trình" @update:model-value="(v) => setQuery({ scope: v === 'all' ? '' : v })" />

    <FilterBar v-model="search" placeholder="Tìm theo tên nhân sự, mẫu quy trình..." @update:model-value="onSearch">
      <NSelect :value="kind" :options="kindOptions" class="ob-sel" aria-label="Loại quy trình" @update:value="(v) => setQuery({ kind: v })" />
      <NSelect :value="status" :options="statusOptions" class="ob-sel" aria-label="Trạng thái" @update:value="(v) => setQuery({ status: v })" />
      <span v-if="!loading && !error" class="faint tabular ob-count">{{ rows.length }} quy trình</span>
      <BaseButton variant="ghost" size="sm" :loading="exporting" @click="exportCsv">
        <AppIcon name="download" :size="14" /><span>CSV</span>
      </BaseButton>
    </FilterBar>

    <StateView
      :state="state"
      icon="userCheck"
      :title="state === 'empty' ? emptyTitle : ''"
      :message="error"
      @retry="load"
    >
      <DataTable :columns="columns" :rows="rows" :scroll-x="920" @row-click="(r) => emit('open', r.id)">
        <template #cell-employee_name="{ row }">
          <div class="ob-user">
            <span class="ob-avatar" aria-hidden="true">{{ initials(row.employee_name) }}</span>
            <div><b>{{ row.employee_name || '—' }}</b><div class="faint">{{ row.department_name || '' }}</div></div>
          </div>
        </template>
        <template #cell-kind="{ row }">
          <StatusChip :tone="row.kind === 'offboard' ? 'warn' : 'info'">{{ meta.kinds?.[row.kind] || row.kind }}</StatusChip>
        </template>
        <template #cell-start_date="{ row }">{{ fmtDate(row.start_date) }}</template>
        <template #cell-end_date="{ row }">{{ fmtDate(row.end_date) }}</template>
        <template #cell-pct="{ row }">
          <div class="ob-bar">
            <span :style="{ width: `${row.pct || 0}%`, background: barColor(row) }" />
          </div>
          <div class="faint tabular">
            {{ row.pct ?? 0 }}% · {{ row.item_done }}/{{ row.item_total - row.item_skipped }}
            <span v-if="row.item_overdue && row.status === 'active'" class="ob-danger">· {{ row.item_overdue }} quá hạn</span>
          </div>
        </template>
        <template #cell-status="{ row }">
          <StatusChip :tone="procStatus(meta, row).tone">{{ procStatus(meta, row).label }}</StatusChip>
        </template>
      </DataTable>
      <p v-if="rows.length >= 500" class="faint">Danh sách giới hạn 500 quy trình, hãy lọc để thu hẹp.</p>
    </StateView>
  </div>
</template>

<script setup>
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { NSelect } from 'naive-ui';
import { onboardingApi } from '@/api/onboarding';
import { useToastStore } from '@/stores/toast';
import { useUrlQuery } from '@/composables/useUrlQuery';
import { fmtDate } from '@/utils/format';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import DataTable from '@/components/ui/DataTable.vue';
import FilterBar from '@/components/ui/FilterBar.vue';
import StatTile from '@/components/ui/StatTile.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import SubNav from '@/components/ui/SubNav.vue';
import StateView from '@/components/shared/StateView.vue';
import { errorState, procStatus, toOptions } from './onboardingShared';

const props = defineProps({ meta: { type: Object, required: true } });
const emit = defineEmits(['open']);
const toast = useToastStore();
const { setQuery, getParam } = useUrlQuery();

const SCOPES = ['all', 'mine', 'me', 'team'];
const scope = computed(() => (SCOPES.includes(getParam('scope')) ? getParam('scope') : 'all'));
const kind = computed(() => getParam('kind'));
const status = computed(() => getParam('status') || (scope.value === 'all' ? 'active' : 'any'));
const search = ref(getParam('q'));
const q = computed(() => getParam('q'));

const rows = ref([]);
const counts = ref({});
const loading = ref(true);
const error = ref('');
const failState = ref('error');
const exporting = ref(false);
let seq = 0;
let timer = null;

const state = computed(() => (loading.value ? 'loading' : error.value ? failState.value : rows.value.length ? 'ready' : 'empty'));
const emptyTitle = computed(() => ({
  mine: 'Bạn không có đầu mục hội nhập, nghỉ việc nào đang phụ trách',
  me: 'Bạn chưa có quy trình hội nhập hoặc nghỉ việc nào',
  team: 'Nhân sự bạn quản lý chưa có quy trình nào phù hợp'
}[scope.value] || 'Chưa có quy trình phù hợp'));
const scopeTabs = computed(() => [
  { key: 'all', label: props.meta.perms?.manage ? 'Tất cả' : 'Tôi được xem', count: counts.value.all },
  { key: 'mine', label: 'Đầu mục tôi phụ trách', count: counts.value.mine },
  { key: 'me', label: 'Của tôi', count: counts.value.me },
  ...((props.meta.perms?.manage || (counts.value.team || 0) > 0) ? [{ key: 'team', label: 'Nhân sự tôi quản lý', count: counts.value.team }] : [])
]);
function initials(name) {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '?';
  return parts.length === 1 ? parts[0].slice(0, 2).toUpperCase() : (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}
function barColor(row) {
  if (row.status === 'done' || row.pct >= 100) return 'var(--ok)';
  if (row.item_overdue && row.status === 'active') return 'var(--danger)';
  return 'var(--accent)';
}
const kindOptions = computed(() => [{ value: '', label: 'Hội nhập và nghỉ việc' }, ...toOptions(props.meta.kinds)]);
const statusOptions = computed(() => [{ value: 'any', label: 'Mọi trạng thái' }, ...toOptions(props.meta.proc_status)]);
const columns = [
  { key: 'employee_name', label: 'Nhân sự', minWidth: 180 },
  { key: 'kind', label: 'Loại', width: 130 },
  { key: 'template_name', label: 'Mẫu quy trình', minWidth: 180 },
  { key: 'start_date', label: 'Bắt đầu', width: 105 },
  { key: 'end_date', label: 'Hạn dự kiến', width: 115 },
  { key: 'pct', label: 'Tiến độ', width: 170 },
  { key: 'status', label: 'Trạng thái', width: 130 }
];

function filter() {
  return { scope: scope.value === 'all' ? '' : scope.value, kind: kind.value, status: status.value, q: q.value };
}
async function load() {
  const my = ++seq;
  loading.value = true;
  error.value = '';
  onboardingApi.counts().then((c) => { if (my === seq) counts.value = c || {}; }).catch(() => {});
  try {
    const r = await onboardingApi.processes(filter());
    if (my === seq) rows.value = Array.isArray(r) ? r : [];
  } catch (e) {
    if (my === seq) { error.value = e.message; failState.value = errorState(e); }
  } finally {
    if (my === seq) loading.value = false;
  }
}
function onSearch() {
  clearTimeout(timer);
  timer = setTimeout(() => setQuery({ q: search.value.trim() }), 300);
}
async function exportCsv() {
  exporting.value = true;
  try { await onboardingApi.exportCsv(filter()); }
  catch (e) { toast.push(e.message, 'danger'); }
  finally { exporting.value = false; }
}

watch([scope, kind, status, q], load, { immediate: true });
onBeforeUnmount(() => { clearTimeout(timer); seq++; });
</script>

<style scoped>
.ob-tiles { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 12px; margin-bottom: 14px; }
.ob-sel { width: 200px; }
.ob-bar { height: 6px; border-radius: var(--r-pill); background: var(--surface-3); overflow: hidden; }
.ob-bar span { display: block; height: 100%; background: var(--accent); }
.ob-danger { color: var(--danger); }
.ob-count { font-size: 12.5px; white-space: nowrap; }
.ob-user { display: flex; align-items: center; gap: 8px; }
.ob-avatar { width: 28px; height: 28px; border-radius: 50%; background: var(--accent-soft); color: var(--accent-strong); display: grid; place-items: center; font-size: 11px; font-weight: 700; flex-shrink: 0; }
@media (max-width: 900px) { .ob-tiles { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
@media (max-width: 560px) { .ob-sel { width: 100%; } }
</style>
