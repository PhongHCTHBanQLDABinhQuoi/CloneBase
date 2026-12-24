<template>
  <div class="stat-grid">
    <StatTile label="Số tài sản (theo lọc)" :value="data?.totals?.count ?? '—'" icon="box" tone="accent" />
    <StatTile label="Nguyên giá" :value="fmtMoney(data?.totals?.original_cost)" icon="banknote" tone="info" />
    <StatTile label="Hao mòn lũy kế" :value="fmtMoney(data?.totals?.accumulated)" icon="chart" tone="warn" />
    <StatTile label="Giá trị còn lại" :value="fmtMoney(data?.totals?.remaining)" icon="check" tone="ok" />
  </div>

  <FilterBar v-model="f.q" placeholder="Tìm mã, tên, số seri, quy cách..." @update:model-value="debounced">
    <NSelect v-model:value="f.status" :options="statusOpts" class="sel" aria-label="Tình trạng" @update:value="apply" />
    <NSelect v-model:value="f.kind" :options="opts(meta.kind)" clearable placeholder="Phân loại" class="sel" @update:value="apply" />
    <NSelect v-model:value="f.category_id" :options="rowOpts(meta.categories)" clearable filterable placeholder="Loại tài sản" class="sel" @update:value="apply" />
    <DeptSelect v-model="f.department_id" placeholder="Phòng" class="sel" @update:model-value="apply" />
    <UserSelect v-model="f.holder_id" placeholder="Người sử dụng" class="sel" @update:model-value="apply" />
    <NSelect v-model:value="f.location_id" :options="rowOpts(meta.locations)" clearable filterable placeholder="Địa điểm" class="sel" @update:value="apply" />
    <NSelect v-model:value="f.source_id" :options="rowOpts(meta.sources)" clearable placeholder="Nguồn" class="sel" @update:value="apply" />
    <NSelect v-model:value="f.scope" :options="scopeOpts" clearable placeholder="Phạm vi" class="sel" @update:value="apply" />
    <NSelect v-model:value="f.sort" :options="sortOpts" class="sel" aria-label="Sắp xếp" @update:value="apply" />
    <NCheckbox v-model:checked="f.maintenance_due" @update:checked="apply">Đến hạn bảo dưỡng</NCheckbox>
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
    <BaseButton variant="ghost" size="sm" @click="print"><AppIcon name="printer" :size="14" /><span>In tem QR</span></BaseButton>
    <BaseButton variant="ghost" size="sm" :loading="busy" @click="run(() => assetsApi.exportList(query()))"><AppIcon name="download" :size="14" /><span>CSV</span></BaseButton>
  </div>

  <StateView :state="state === 'ready' && !data?.items?.length ? 'empty' : state" title="Không có tài sản phù hợp" icon="box" :message="error" @retry="load()">
    <DataTable v-model:checked-keys="checked" :columns="cols" :rows="data?.items || []" checkable :pagination="false" @row-click="(r) => $emit('open', r.id)">
      <template #cell-name="{ row }">
        <div><b>{{ row.name }}</b><div class="faint">{{ row.code }} · {{ row.category_name || '' }}</div></div>
      </template>
      <template #cell-holder_name="{ row }">
        <div>{{ row.holder_name || '—' }}<div class="faint">{{ row.department_name || '' }}</div></div>
      </template>
      <template #cell-original_cost="{ row }"><span class="tabular">{{ fmtMoney(row.original_cost) }}</span></template>
      <template #cell-remaining="{ row }"><span class="tabular">{{ fmtMoney(row.remaining) }}</span></template>
      <template #cell-status="{ row }">
        <StatusChip :tone="STATUS_TONE[row.status]">{{ row.status_label }}</StatusChip>
        <StatusChip v-if="row.maintenance_due" tone="review">Đến hạn BD</StatusChip>
      </template>
    </DataTable>
    <div class="pager">
      <NPagination v-model:page="page" v-model:page-size="size" :item-count="data?.total || 0" :page-sizes="[20, 50, 100]" show-size-picker @update:page="load()" @update:page-size="apply" />
    </div>
  </StateView>
</template>

<script setup>
import { onBeforeUnmount, reactive, ref, watch } from 'vue';
import { NCheckbox, NInput, NPagination, NSelect } from 'naive-ui';
import StatTile from '@/components/ui/StatTile.vue';
import FilterBar from '@/components/ui/FilterBar.vue';
import DataTable from '@/components/ui/DataTable.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import AppIcon from '@/components/ui/AppIcon.vue';
import StateView from '@/components/shared/StateView.vue';
import DeptSelect from '@/components/shared/DeptSelect.vue';
import UserSelect from '@/components/shared/UserSelect.vue';
import { assetsApi } from '@/api/assets';
import { STATUS_TONE, fmtMoney, opts, printLabels, rowOpts, useAction, useLoader } from './assetsShared';

const props = defineProps({
  meta: { type: Object, required: true },
  version: { type: Number, default: 0 }
});
const emit = defineEmits(['open', 'move']);
const { busy, run, toast } = useAction();

const f = reactive({ q: '', status: 'active', kind: null, category_id: null, department_id: null, holder_id: null, location_id: null, source_id: null, scope: null, sort: 'code', maintenance_due: false });
const page = ref(1);
const size = ref(50);
const checked = ref([]);
const code = ref('');
const seen = new Map();

function query() {
  return { ...f, maintenance_due: f.maintenance_due ? 1 : null };
}
const { data, state, error, load } = useLoader(() => assetsApi.list({ ...query(), page: page.value, size: size.value }));
watch(data, (d) => (d?.items || []).forEach((a) => seen.set(a.id, a)));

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

let timer = null;
function apply() {
  page.value = 1;
  load();
}
function debounced() {
  clearTimeout(timer);
  timer = setTimeout(apply, 350);
}
onBeforeUnmount(() => clearTimeout(timer));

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
  printLabels(() => assetsApi.labels(checked.value.length ? { ids: checked.value.join(',') } : query()), toast);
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
.grow { flex: 1; }
.pager { display: flex; justify-content: flex-end; margin-top: 12px; }
@media (max-width: 1023px) { .stat-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
@media (max-width: 560px) { .stat-grid { grid-template-columns: 1fr; } .sel, .scan { width: 100%; } }
</style>
