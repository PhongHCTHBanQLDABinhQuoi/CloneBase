<template>
  <div class="stat-grid">
    <StatTile label="Số tài sản (theo lọc)" :value="data?.totals?.count ?? '—'" icon="box" tone="accent" />
    <StatTile label="Nguyên giá" :value="fmtMoney(data?.totals?.original_cost)" icon="banknote" tone="info" />
    <StatTile label="Hao mòn lũy kế" :value="fmtMoney(data?.totals?.accumulated)" icon="chart" tone="warn" />
    <StatTile :label="data ? `Giá trị còn lại (31/12/${data.year})` : 'Giá trị còn lại'" :value="fmtMoney(data?.totals?.remaining)" icon="check" tone="ok" />
  </div>

  <FilterBar :model-value="f.q" placeholder="Tìm mã, tên, số seri, quy cách, ghi chú..." @update:model-value="(v) => set('q', v)">
    <NSelect :value="f.status" :options="statusOpts" placeholder="Tình trạng" class="sel" aria-label="Tình trạng" @update:value="(v) => set('status', v)" />
    <NSelect :value="f.kind" :options="opts(meta.kind)" clearable placeholder="Phân loại" class="sel" aria-label="Phân loại" @update:value="(v) => set('kind', v)" />
    <NSelect :value="f.category_id" :options="withNone(rowOpts(meta.categories), 'Chưa phân loại')" clearable filterable placeholder="Loại tài sản" class="sel" aria-label="Loại tài sản" @update:value="(v) => set('category_id', v)" />
    <NSelect :value="f.department_id" :options="deptOpts" clearable filterable placeholder="Phòng sử dụng" class="sel" aria-label="Phòng sử dụng" @update:value="(v) => set('department_id', v)" />
    <NSelect :value="f.holder_id" :options="holderOpts" clearable filterable placeholder="Người sử dụng" class="sel" aria-label="Người sử dụng" @update:value="(v) => set('holder_id', v)" />
    <NSelect :value="f.location_id" :options="withNone(rowOpts(meta.locations), 'Chưa có địa điểm')" clearable filterable placeholder="Địa điểm" class="sel" aria-label="Địa điểm" @update:value="(v) => set('location_id', v)" />
    <NSelect :value="f.source_id" :options="withNone(rowOpts(meta.sources), 'Chưa rõ nguồn')" clearable placeholder="Nguồn" class="sel" aria-label="Nguồn" @update:value="(v) => set('source_id', v)" />
    <NSelect :value="f.scope" :options="scopeOpts" clearable placeholder="Phạm vi" class="sel" aria-label="Phạm vi" @update:value="(v) => set('scope', v)" />
    <NSelect :value="f.sort" :options="sortOpts" placeholder="Sắp xếp" class="sel" aria-label="Sắp xếp" @update:value="(v) => set('sort', v)" />
    <NCheckbox :checked="f.maintenance_due" @update:checked="(v) => set('maintenance_due', v)">Đến hạn bảo dưỡng</NCheckbox>
  </FilterBar>

  <div class="bar">
    <NInput v-model:value="code" class="scan" placeholder="Quét / nhập mã tài sản rồi Enter" :input-props="{ 'aria-label': 'Tra mã tài sản' }" @keydown.enter="lookup" />
    <BaseButton variant="secondary" size="sm" @click="lookup"><AppIcon name="search" :size="14" /><span>Tra mã</span></BaseButton>
    <span class="grow" />
    <template v-if="checked.length">
      <span class="muted">Đã chọn {{ checked.length }}</span>
      <template v-if="meta.perm?.manage">
        <BaseButton v-for="t in bulkTypes" :key="t" variant="secondary" size="sm" @click="bulk(t)">{{ meta.moveType?.[t] }}</BaseButton>
      </template>
      <BaseButton variant="ghost" size="sm" @click="checked = []">Bỏ chọn</BaseButton>
    </template>
    <NSelect v-model:value="labelColumns" :options="columnOpts" size="small" class="cols" aria-label="Số cột tem" />
    <NCheckbox v-model:checked="labelHolder">In tên người dùng</NCheckbox>
    <BaseButton variant="ghost" size="sm" @click="print"><AppIcon name="printer" :size="14" /><span>In tem QR</span></BaseButton>
    <BaseButton variant="ghost" size="sm" :loading="busy" @click="run(() => assetsApi.exportList(query()))"><AppIcon name="download" :size="14" /><span>CSV</span></BaseButton>
  </div>

  <StateView
    :state="state === 'ready' && !data?.items?.length ? 'empty' : state"
    :title="filtered ? 'Không có tài sản khớp bộ lọc' : 'Chưa có tài sản nào'"
    :message="error || (!filtered && meta.perm?.manage ? 'Dùng Ghi tăng tài sản, hoặc thẻ Nhập CSV để chuyển số liệu từ sổ sách cũ.' : '')"
    icon="box"
    @retry="load()"
  >
    <DataTable v-model:checked-keys="checked" :columns="cols" :rows="data?.items || []" checkable :pagination="false" @row-click="(r) => $emit('open', r.id)">
      <template #cell-name="{ row }">
        <div><b>{{ row.name }}</b><div class="faint">{{ [row.code, row.category_name, (row.kind === 'tool' || row.quantity > 1) && `${row.quantity} ${row.unit || ''}`, row.serial_no && `S/N ${row.serial_no}`].filter(Boolean).join(' · ') }}</div></div>
      </template>
      <template #cell-holder_name="{ row }">
        <div>{{ row.holder_name || (row.department_name ? '—' : 'Kho / chưa giao') }}<div class="faint">{{ row.department_name || '' }}</div></div>
      </template>
      <template #cell-original_cost="{ row }"><span class="tabular money">{{ fmtMoney(row.original_cost) }}</span></template>
      <template #cell-remaining="{ row }"><span class="tabular money">{{ row.rate ? fmtMoney(row.remaining) : '—' }}</span></template>
      <template #cell-status="{ row }">
        <StatusChip :tone="STATUS_TONE[row.status]">{{ row.status_label }}</StatusChip>
        <StatusChip v-if="row.pending_move_id" tone="review">Chờ nhận</StatusChip>
        <StatusChip v-if="row.maintenance_due" tone="review">Đến hạn bảo dưỡng</StatusChip>
      </template>
    </DataTable>
    <div class="pager">
      <NPagination :page="f.page" :page-size="f.size" :item-count="data?.total || 0" :page-sizes="[20, 50, 100]" show-size-picker @update:page="(v) => sync({ page: v })" @update:page-size="(v) => sync({ size: v, page: 1 })" />
    </div>
  </StateView>
</template>

<script setup>
import { computed, ref, watch } from 'vue';
import { NCheckbox, NInput, NPagination, NSelect } from 'naive-ui';
import StatTile from '@/components/ui/StatTile.vue';
import FilterBar from '@/components/ui/FilterBar.vue';
import DataTable from '@/components/ui/DataTable.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import AppIcon from '@/components/ui/AppIcon.vue';
import StateView from '@/components/shared/StateView.vue';
import { assetsApi } from '@/api/assets';
import { useUrlState } from '@/composables/useUrlState';
import { useDirectoryStore } from '@/stores/directory';
import { STATUS_TONE, fmtMoney, idOrNone, onFilterChange, opts, printLabels, rowOpts, useAction, useLoader } from './assetsShared';

const props = defineProps({
  meta: { type: Object, required: true },
  version: { type: Number, default: 0 }
});
const emit = defineEmits(['open', 'move']);
const { busy, run, toast } = useAction();
const dir = useDirectoryStore();
dir.load();

// Bộ lọc nằm trên địa chỉ: tải lại hoặc gửi liên kết vẫn đúng.
const DEFAULTS = { q: '', status: 'active', kind: null, category_id: null, department_id: null, holder_id: null, location_id: null, source_id: null, scope: null, sort: 'code', maintenance_due: false, page: 1, size: 50 };
const { state: f, sync } = useUrlState(DEFAULTS, {
  types: { maintenance_due: 'boolean' },
  validators: { category_id: idOrNone, department_id: idOrNone, location_id: idOrNone, source_id: idOrNone, holder_id: idOrNone, size: [20, 50, 100] }
});
const set = (key, value) => sync({ [key]: value, page: 1 });
const num = (v) => (v && v !== 'none' ? Number(v) : v);
// Select trả số, địa chỉ trả chuỗi — quy về số để hiện đúng nhãn.
for (const k of ['category_id', 'department_id', 'holder_id', 'location_id', 'source_id']) {
  watch(() => f[k], (v) => { if (typeof v === 'string' && v !== 'none' && v) f[k] = Number(v); }, { immediate: true });
}

const checked = ref([]);
const code = ref('');
const labelColumns = ref(3);
const labelHolder = ref(true);
const columnOpts = [2, 3, 4].map((n) => ({ value: n, label: `${n} cột tem` }));
const seen = new Map();

function query() {
  const { page, size, ...rest } = f;
  return { ...rest, category_id: num(rest.category_id), holder_id: num(rest.holder_id), department_id: num(rest.department_id), location_id: num(rest.location_id), source_id: num(rest.source_id), maintenance_due: rest.maintenance_due ? 1 : null };
}
const { data, state, error, load } = useLoader(() => assetsApi.list({ ...query(), page: f.page, size: f.size }));
watch(data, (d) => (d?.items || []).forEach((a) => seen.set(a.id, a)));
const filtered = computed(() => Object.entries(DEFAULTS).some(([k, v]) => !['page', 'size', 'sort'].includes(k) && f[k] !== v && f[k] !== ''));

const withNone = (list, label) => [{ value: 'none', label }, ...list];
const deptOpts = computed(() => withNone(dir.depts.map((d) => ({ value: Number(d.id), label: d.name })), 'Kho / chưa giao phòng'));
const holderOpts = computed(() => withNone(dir.activeUsers.map((u) => ({ value: Number(u.id), label: u.department_name ? `${u.full_name} (${u.department_name})` : u.full_name })), 'Chưa giao người'));
const statusOpts = [{ value: 'active', label: 'Đang trên sổ' }, { value: 'all', label: 'Mọi tình trạng' }, ...opts(props.meta.status)];
const scopeOpts = [{ value: 'mine', label: 'Tôi đang giữ' }, { value: 'dept', label: 'Phòng tôi quản lý' }];
const sortOpts = [
  { value: 'code', label: 'Theo mã' }, { value: 'name', label: 'Theo tên' }, { value: 'cost', label: 'Nguyên giá giảm dần' },
  { value: 'in_use', label: 'Mới đưa vào sử dụng' }, { value: 'created', label: 'Mới ghi tăng' }, { value: 'dept', label: 'Theo phòng' }
];
const bulkTypes = ['allocate', 'transfer', 'revoke', 'repair', 'dispose'];
const cols = [
  { key: 'name', label: 'Tài sản', minWidth: 220, sortable: false },
  { key: 'holder_name', label: 'Người / phòng', sortable: false },
  { key: 'location_name', label: 'Địa điểm', sortable: false },
  { key: 'original_cost', label: 'Nguyên giá', align: 'right', sortable: false },
  { key: 'remaining', label: 'Còn lại', align: 'right', sortable: false },
  { key: 'status', label: 'Tình trạng', sortable: false }
];

onFilterChange(() => ({ ...f }), load);

async function lookup() {
  if (!code.value.trim()) return;
  const res = await run(() => assetsApi.lookup(code.value.trim()));
  if (res?.id) {
    code.value = '';
    emit('open', res.id);
  }
}
function bulk(type) {
  emit('move', type, checked.value.map((id) => seen.get(id)).filter(Boolean));
}
function print() {
  printLabels(() => assetsApi.labels(checked.value.length ? { ids: checked.value.join(',') } : query()), toast, { columns: labelColumns.value, showHolder: labelHolder.value });
}

watch(() => props.version, () => {
  checked.value = [];
  load(true);
});
load();
</script>

<style scoped>
.stat-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 14px; margin-bottom: 16px; }
.sel { width: 170px; }
.bar { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; margin-bottom: 10px; }
.scan { width: 280px; }
.cols { width: 120px; }
.grow { flex: 1; }
.money { white-space: nowrap; }
.pager { display: flex; justify-content: flex-end; margin-top: 12px; }
@media (max-width: 1023px) { .stat-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
@media (max-width: 560px) { .stat-grid { grid-template-columns: 1fr; } .sel, .scan { width: 100%; } }
</style>
