<template>
  <div>
    <SubNav v-model="type" :tabs="types" aria-label="Loại báo cáo" />

    <FilterBar :searchable="false">
      <NSelect v-if="type !== 'catalog'" v-model:value="year" :options="yearOptions" aria-label="Năm" class="ipm-filter-sel" />
      <NSelect v-if="type === 'disbursement'" v-model:value="month" :options="monthOptions" aria-label="Đến tháng" class="ipm-filter-sel" />
      <NSelect v-if="type === 'monitoring'" v-model:value="period" :options="periodOptions" aria-label="Kỳ báo cáo" class="ipm-filter-sel" />
      <NSelect v-if="type === 'catalog'" v-model:value="phase" :options="phaseOptions" aria-label="Giai đoạn" class="ipm-filter-sel" />
      <NSelect v-if="type !== 'disbursement'" v-model:value="status" :options="statusOptions" aria-label="Trạng thái" class="ipm-filter-sel" />
      <NSelect v-model:value="unit" :options="unitOptions" aria-label="Đơn vị tiền" class="ipm-filter-sel" />
      <BaseButton variant="secondary" size="sm" @click="ipm.exportReport(type, query)">
        <AppIcon name="external" :size="15" />
        <span>Xuất Excel</span>
      </BaseButton>
    </FilterBar>
    <p v-if="type === 'disbursement' && unit" class="faint">Bảng trên màn hình tính bằng đồng; đơn vị triệu đồng áp dụng cho tệp Excel.</p>

    <StateView v-if="loading" state="loading" />
    <StateView v-else-if="error" state="error" :message="error" @retry="load" />

    <template v-else-if="data && type === 'disbursement'">
      <p class="faint">Đến tháng {{ data.month }}/{{ data.year }} · chỉ tiêu lũy kế {{ fmtPct(data.target) }} · tổng kế hoạch {{ fmtMoney(data.total.plan) }} · đã giải ngân {{ fmtMoney(data.total.disbursed) }} ({{ fmtPct(data.total.rate) }})</p>
      <EmptyState v-if="!data.sources.length" icon="banknote" title="Chưa có kế hoạch vốn hay giải ngân trong năm" />
      <template v-else>
        <h3 class="ipm-card-title ipm-report-h">Theo nguồn vốn</h3>
        <DataTable :columns="sourceColumns" :rows="data.sources" row-key="stt" :clickable="false" :scroll-x="1100">
          <template v-for="k in MONEY" :key="k" #[`cell-${k}`]="{ row }"><span class="ipm-money">{{ fmtMoney(row[k], false) }}</span></template>
          <template #cell-rate="{ row }">{{ fmtPct(row.rate) }}</template>
        </DataTable>
        <h3 class="ipm-card-title ipm-report-h">Chi tiết theo dự án</h3>
        <DataTable :columns="detailColumns" :rows="data.detail" row-key="stt" :clickable="false" :scroll-x="1200">
          <template v-for="k in MONEY" :key="k" #[`cell-${k}`]="{ row }"><span class="ipm-money">{{ fmtMoney(row[k], false) }}</span></template>
          <template #cell-rate="{ row }">{{ fmtPct(row.rate) }}</template>
          <template #cell-late="{ row }"><StatusChip v-if="row.late" tone="danger">{{ row.late }}</StatusChip><span v-else class="faint">—</span></template>
        </DataTable>
      </template>
    </template>

    <template v-else-if="data">
      <EmptyState v-if="!data.rows.length" icon="kanban" title="Không có dự án phù hợp điều kiện" />
      <DataTable v-else :columns="columns" :rows="data.rows" row-key="id" :clickable="false" :scroll-x="columns.length * 170">
        <template v-for="c in data.columns" :key="c.key" #[`cell-${c.key}`]="{ row }">
          <span :class="{ 'ipm-money': c.type === 'number' }">{{ cell(c.key, row[c.key]) }}</span>
        </template>
        <template #cell-_act="{ row }">
          <BaseButton variant="ghost" size="sm" @click="ipm.actions.editNotes(row, data.period_key)">Ghi vướng mắc</BaseButton>
        </template>
      </DataTable>
    </template>
  </div>
</template>

<script setup>
import { computed, inject, ref, watch } from 'vue';
import { NSelect } from 'naive-ui';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import DataTable from '@/components/ui/DataTable.vue';
import EmptyState from '@/components/ui/EmptyState.vue';
import FilterBar from '@/components/ui/FilterBar.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import SubNav from '@/components/ui/SubNav.vue';
import StateView from '@/components/shared/StateView.vue';
import { ipmApi } from '@/api/ipm';
import { catalogOptions, enumOptions, errText, fmtMoney, fmtPct, todayStr } from './ipmUtil';

const ipm = inject('ipmCtx');

const MONEY = ['initial', 'adjust', 'supplement', 'plan', 'disbursed', 'remain'];
const MONEY_COLS = ['total', 'capital_prior', 'capital_year', 'disb_period', 'disb_year', 'disb_cum'];
const PCT_COLS = ['disb_rate', 'progress'];

const types = computed(() => [
  { key: 'catalog', label: 'Danh mục dự án' },
  { key: 'monitoring', label: 'Giám sát, đánh giá đầu tư' },
  ...(ipm.perms.value.finance ? [{ key: 'disbursement', label: 'Giải ngân theo nguồn' }] : [])
]);
const type = ref('catalog');

const today = todayStr(ipm.meta.value);
const thisYear = Number(today.slice(0, 4));
const year = ref(thisYear);
const month = ref(Number(today.slice(5, 7)));
const period = ref('Y');
const phase = ref('');
const status = ref('');
const unit = ref('');

const yearOptions = [1, 0, -1, -2, -3].map((d) => ({ label: `Năm ${thisYear + d}`, value: thisYear + d }));
const monthOptions = Array.from({ length: 12 }, (_, i) => ({ label: `Đến tháng ${i + 1}`, value: i + 1 }));
const periodOptions = [{ label: 'Cả năm', value: 'Y' }, { label: '6 tháng đầu năm', value: 'H1' }];
const unitOptions = [{ label: 'Đơn vị: đồng', value: '' }, { label: 'Đơn vị: triệu đồng', value: '1000000' }];
const phaseOptions = computed(() => [{ label: 'Mọi giai đoạn', value: '' }, ...enumOptions(ipm.meta.value, 'phases')]);
// Báo cáo giám sát: để trống = mọi dự án trừ "Dừng thực hiện".
const statusOptions = computed(() => [
  { label: type.value === 'monitoring' ? 'Trừ dừng thực hiện' : 'Mọi trạng thái', value: '' },
  ...(type.value === 'catalog' ? [{ label: 'Chưa kết thúc', value: 'open' }] : []),
  ...enumOptions(ipm.meta.value, 'statuses')
]);

const query = computed(() => {
  if (type.value === 'catalog') return { phase: phase.value, status: status.value, unit: unit.value };
  if (type.value === 'monitoring') return { year: year.value, period: period.value, status: status.value, unit: unit.value };
  return { year: year.value, month: month.value, unit: unit.value };
});

const data = ref(null);
const loading = ref(false);
const error = ref('');
let seq = 0;

async function load() {
  seq += 1;
  const my = seq;
  loading.value = true;
  error.value = '';
  try {
    const r = await ipmApi.report(type.value, query.value);
    if (my === seq) data.value = r;
  } catch (e) {
    if (my === seq) {
      data.value = null;
      error.value = errText(e, 'Không tải được báo cáo');
    }
  } finally {
    if (my === seq) loading.value = false;
  }
}

const columns = computed(() => {
  const list = ((data.value && data.value.columns) || []).map((c) => ({ key: c.key, label: c.label, width: c.key === 'stt' ? '70px' : '170px' }));
  if (type.value === 'monitoring' && data.value && data.value.can_edit_notes) list.push({ key: '_act', label: '', width: '150px', sortable: false });
  return list;
});

function cell(key, v) {
  if (v === null || v === undefined || v === '') return '—';
  if (MONEY_COLS.includes(key)) return Number(v).toLocaleString('vi-VN', { maximumFractionDigits: 3 });
  if (PCT_COLS.includes(key)) return fmtPct(v);
  return v;
}

const moneyCols = [
  { key: 'initial', label: 'Giao đầu năm', align: 'right' },
  { key: 'adjust', label: 'Điều chỉnh', align: 'right' },
  { key: 'supplement', label: 'Bổ sung', align: 'right' },
  { key: 'plan', label: 'Tổng kế hoạch', align: 'right' },
  { key: 'disbursed', label: 'Đã giải ngân', align: 'right' },
  { key: 'rate', label: 'Tỷ lệ', width: '90px' }
];
const sourceColumns = [{ key: 'source', label: 'Nguồn vốn' }, { key: 'projects', label: 'Số dự án', width: '100px' }, ...moneyCols, { key: 'remain', label: 'Còn lại', align: 'right' }];
const detailColumns = [{ key: 'code', label: 'Mã dự án' }, { key: 'name', label: 'Tên dự án', width: '220px' }, { key: 'source', label: 'Nguồn vốn' }, ...moneyCols, { key: 'late', label: 'Cảnh báo' }];

watch(type, () => {
  data.value = null;
  status.value = '';
});
watch(query, load, { immediate: true });
watch(() => ipm.version.value, load);
</script>
