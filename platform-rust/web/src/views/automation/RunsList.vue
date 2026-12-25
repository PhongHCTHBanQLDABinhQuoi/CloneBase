<template>
  <FilterBar :searchable="false">
    <NSelect v-model:value="f.status" :options="statusOptions" clearable placeholder="Mọi kết quả" style="width: 160px" @update:value="apply" />
    <template v-if="!ruleId">
      <NSelect v-model:value="f.rule_id" :options="rules.map((r) => ({ value: r.id, label: r.name }))" clearable filterable placeholder="Mọi luật" style="width: 220px" @update:value="apply" />
      <NSelect v-model:value="f.event" :options="meta.events.map((e) => ({ value: e.name, label: e.label }))" clearable filterable placeholder="Mọi sự kiện" style="width: 210px" @update:value="apply" />
    </template>
    <NDatePicker v-model:formatted-value="f.from" type="date" value-format="yyyy-MM-dd" format="dd/MM/yyyy" clearable placeholder="Từ ngày" style="width: 140px" @update:formatted-value="apply" />
    <NDatePicker v-model:formatted-value="f.to" type="date" value-format="yyyy-MM-dd" format="dd/MM/yyyy" clearable placeholder="Đến ngày" style="width: 140px" @update:formatted-value="apply" />
    <BaseButton variant="ghost" size="sm" @click="load"><AppIcon name="refresh" :size="14" /><span>Tải lại</span></BaseButton>
  </FilterBar>

  <div v-if="chips.length" class="au-chips">
    <StatusChip v-for="c in chips" :key="c.key" :tone="c.tone">{{ c.label }}: {{ c.n }}</StatusChip>
  </div>

  <StateView :state="viewState" icon="history" title="Chưa có lần chạy nào" :message="errorMsg" @retry="load">
    <DataTable :columns="cols" :rows="rows" :pagination="false" @row-click="(row) => $emit('open', row.id)">
      <template #cell-started_at="{ row }"><span class="tabular">{{ fmtDateTime(row.started_at) }}</span></template>
      <template #cell-event_label="{ row }">
        <div>{{ row.event_label }}<div v-if="row.depth" class="faint">Chuỗi cấp {{ row.depth }}</div></div>
      </template>
      <template #cell-status="{ row }">
        <StatusChip :tone="runStatus(row.status).tone">{{ runStatus(row.status).label }}</StatusChip>
        <div v-if="row.retried_at" class="faint">Đã chạy lại</div>
      </template>
      <template #cell-trigger="{ row }">
        <div>{{ TRIGGER[row.trigger] || row.trigger }}<div class="faint">{{ row.run_as_name || '' }}</div></div>
      </template>
      <template #cell-duration_ms="{ value }"><span class="tabular">{{ value == null ? '—' : `${fmtNumber(value)} ms` }}</span></template>
    </DataTable>
    <div v-if="total > size" class="au-pager">
      <NPagination :page="page" :page-size="size" :item-count="total" @update:page="onPage" />
    </div>
  </StateView>
</template>

<script setup>
import { computed, onMounted, reactive, ref, watch } from 'vue';
import { NDatePicker, NPagination, NSelect } from 'naive-ui';
import { automationApi } from '@/api/automation';
import { useUrlState } from '@/composables/useUrlState';
import { fmtDateTime, fmtNumber } from '@/utils/format';
import FilterBar from '@/components/ui/FilterBar.vue';
import DataTable from '@/components/ui/DataTable.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import AppIcon from '@/components/ui/AppIcon.vue';
import StateView from '@/components/shared/StateView.vue';
import { RUN_STATUS, runStatus, TRIGGER } from './meta';

const props = defineProps({
  meta: { type: Object, required: true },
  rules: { type: Array, default: () => [] },
  ruleId: { type: Number, default: null }
});
defineEmits(['open']);

const size = 30;
const { state: urlState, sync } = useUrlState(
  { rstatus: '', rrule: '', revent: '', rfrom: '', rto: '', rpage: 1 },
  {
    types: { rstatus: 'string', rrule: 'string', revent: 'string', rfrom: 'date', rto: 'date', rpage: 'number' },
    validators: { rpage: (v) => v >= 1 }
  }
);
const page = ref(props.ruleId ? 1 : (urlState.rpage || 1));
const total = ref(0);
const rows = ref([]);
const counts = ref({});
const loading = ref(true);
const errorMsg = ref('');
const f = reactive({
  status: props.ruleId ? null : (urlState.rstatus || null),
  rule_id: props.ruleId ? null : (urlState.rrule ? Number(urlState.rrule) || null : null),
  event: props.ruleId ? null : (urlState.revent || null),
  from: props.ruleId ? null : (urlState.rfrom || null),
  to: props.ruleId ? null : (urlState.rto || null)
});
let seq = 0;

const statusOptions = Object.entries(RUN_STATUS).map(([value, m]) => ({ value, label: m.label }));
const chips = computed(() => Object.entries(RUN_STATUS).filter(([k]) => counts.value[k]).map(([key, m]) => ({ key, ...m, n: counts.value[key] })));
const viewState = computed(() => (loading.value ? 'loading' : errorMsg.value ? 'error' : !rows.value.length ? 'empty' : 'ready'));
const cols = computed(() => [
  { key: 'started_at', label: 'Thời điểm', width: 140 },
  ...(props.ruleId ? [] : [{ key: 'rule_name', label: 'Luật', minWidth: 170 }]),
  { key: 'event_label', label: 'Sự kiện', width: 180 },
  { key: 'status', label: 'Kết quả', width: 120 },
  { key: 'reason', label: 'Lý do, lỗi', minWidth: 180 },
  { key: 'trigger', label: 'Kích hoạt', width: 140 },
  { key: 'duration_ms', label: 'Thời gian', width: 90, align: 'right' }
]);

async function load() {
  const my = ++seq;
  loading.value = true;
  errorMsg.value = '';
  try {
    const r = await automationApi.runs({ ...f, rule_id: props.ruleId || f.rule_id, page: page.value, size });
    if (my !== seq) return;
    rows.value = r?.rows || [];
    total.value = r?.total || 0;
    counts.value = r?.counts || {};
  } catch (e) {
    if (my === seq) errorMsg.value = e.message;
  } finally {
    if (my === seq) loading.value = false;
  }
}
function syncUrl() {
  if (props.ruleId) return;
  sync({
    rstatus: f.status || '',
    rrule: f.rule_id ? String(f.rule_id) : '',
    revent: f.event || '',
    rfrom: f.from || '',
    rto: f.to || '',
    rpage: page.value > 1 ? page.value : 1
  });
}
function apply() { page.value = 1; syncUrl(); load(); }
function onPage(p) { page.value = p; syncUrl(); load(); }

watch(() => props.ruleId, apply);
onMounted(load);
</script>

<style scoped>
.au-chips { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 10px; }
.au-pager { display: flex; justify-content: flex-end; margin-top: 12px; }
</style>
