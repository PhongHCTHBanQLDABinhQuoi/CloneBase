<template>
  <FilterBar v-model="f.q" placeholder="Tìm số biên bản, tài sản, lý do, số quyết định..." @update:model-value="debounced">
    <NSelect v-model:value="f.type" :options="opts(meta.moveType)" clearable placeholder="Nghiệp vụ" class="sel" @update:value="load()" />
    <NSelect v-model:value="f.status" :options="statusOpts" clearable placeholder="Trạng thái" class="sel" @update:value="load()" />
    <NDatePicker v-model:formatted-value="f.from" type="date" value-format="yyyy-MM-dd" format="dd/MM/yyyy" clearable placeholder="Từ ngày" class="date" @update:formatted-value="load()" />
    <NDatePicker v-model:formatted-value="f.to" type="date" value-format="yyyy-MM-dd" format="dd/MM/yyyy" clearable placeholder="Đến ngày" class="date" @update:formatted-value="load()" />
    <NCheckbox v-model:checked="mine" @update:checked="load()">Liên quan tôi</NCheckbox>
    <BaseButton variant="ghost" size="sm" :loading="busy" @click="run(() => assetsApi.exportMoves(query()))"><AppIcon name="download" :size="14" /><span>CSV</span></BaseButton>
  </FilterBar>

  <TruncationNotice :truncated="trunc.truncated" :shown="data?.length || 0" :total="trunc.total" />
  <StateView :state="state === 'ready' && !data?.length ? 'empty' : state" title="Chưa có biên bản nào" icon="send" :message="error" @retry="load()">
    <DataTable :columns="cols" :rows="data || []" @row-click="(r) => $emit('open', r.id)">
      <template #cell-code="{ row }"><div><b>{{ row.code }}</b><div class="faint">{{ row.type_label }}</div></div></template>
      <template #cell-asset_names="{ row }"><div>{{ row.asset_names }}<div class="faint">{{ row.asset_codes }}</div></div></template>
      <template #cell-to="{ row }">{{ [row.to_user_name, row.to_dept_name, row.to_location_name].filter(Boolean).join(' · ') || '—' }}</template>
      <template #cell-move_date="{ row }">{{ fmtDate(row.move_date) }}</template>
      <template #cell-status="{ row }"><StatusChip :tone="MOVE_TONE[row.status]">{{ row.status_label }}</StatusChip></template>
    </DataTable>
  </StateView>
</template>

<script setup>
import { onBeforeUnmount, reactive, ref, watch } from 'vue';
import { NCheckbox, NDatePicker, NSelect } from 'naive-ui';
import FilterBar from '@/components/ui/FilterBar.vue';
import DataTable from '@/components/ui/DataTable.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import AppIcon from '@/components/ui/AppIcon.vue';
import StateView from '@/components/shared/StateView.vue';
import TruncationNotice from '@/components/shared/TruncationNotice.vue';
import { assetsApi } from '@/api/assets';
import { MOVE_TONE, fmtDate, opts, useAction, useLoader } from './assetsShared';

const props = defineProps({
  meta: { type: Object, required: true },
  version: { type: Number, default: 0 }
});
defineEmits(['open']);
const { busy, run } = useAction();

const f = reactive({ q: '', type: null, status: null, from: null, to: null });
const mine = ref(false);
const query = () => ({ ...f, scope: mine.value ? 'mine' : null });
const trunc = reactive({ total: null, truncated: false });
const { data, state, error, load } = useLoader(async () => {
  const r = await assetsApi.movesMeta(query());
  trunc.total = r.total;
  trunc.truncated = r.truncated;
  return r.data;
});
const statusOpts = [{ value: 'open', label: 'Đang mở' }, ...opts(props.meta.moveStatus)];
const cols = [
  { key: 'code', label: 'Biên bản' }, { key: 'asset_names', label: 'Tài sản', minWidth: 220 }, { key: 'to', label: 'Đến', sortable: false },
  { key: 'created_by_name', label: 'Người lập' }, { key: 'move_date', label: 'Ngày' }, { key: 'status', label: 'Trạng thái' }
];

let timer = null;
function debounced() {
  clearTimeout(timer);
  timer = setTimeout(() => load(), 350);
}
onBeforeUnmount(() => clearTimeout(timer));
watch(() => props.version, () => load(true));
load();
</script>

<style scoped>
.sel { width: 180px; }
.date { width: 140px; }
</style>
