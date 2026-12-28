<template>
  <div>
    <SubNav :model-value="type" :tabs="types" aria-label="Loại báo cáo" @update:model-value="setType" />

    <FilterBar :searchable="false">
      <NSelect v-if="type !== 'catalog'" v-model:value="year" :options="yearOptions" aria-label="Năm" class="ipm-filter-sel" />
      <NSelect v-if="type === 'disbursement'" v-model:value="month" :options="monthOptions" aria-label="Đến tháng" class="ipm-filter-sel" />
      <NSelect v-if="type === 'monitoring'" v-model:value="period" :options="periodOptions" aria-label="Kỳ báo cáo" class="ipm-filter-sel" />
      <NSelect v-if="type === 'catalog'" v-model:value="phase" :options="phaseOptions" aria-label="Giai đoạn" class="ipm-filter-sel" />
      <NSelect v-if="type === 'catalog'" v-model:value="group" :options="groupOptions" aria-label="Nhóm dự án" class="ipm-filter-sel" />
      <NSelect v-if="type !== 'disbursement'" v-model:value="status" :options="statusOptions" aria-label="Trạng thái" class="ipm-filter-sel" />
      <NSelect v-model:value="unit" :options="unitOptions" aria-label="Đơn vị tiền" class="ipm-filter-sel" />
      <BaseButton variant="secondary" size="sm" @click="ipm.exportReport(type, query)">
        <AppIcon name="external" :size="15" />
        <span>Xuất Excel</span>
      </BaseButton>
      <BaseButton v-if="type === 'monitoring'" variant="secondary" size="sm" @click="exportDocx">
        <AppIcon name="external" :size="15" />
        <span>Xuất Word</span>
      </BaseButton>
      <BaseButton variant="secondary" size="sm" :disabled="!data || loading" @click="printing = true">
        <AppIcon name="printer" :size="15" />
        <span>In báo cáo</span>
      </BaseButton>
    </FilterBar>

    <StateView v-if="loading" state="loading" />
    <StateView v-else-if="error" state="error" :message="error" @retry="load" />

    <template v-else-if="data && data.type === 'disbursement'">
      <p class="faint">Đến tháng {{ data.month }}/{{ data.year }} · chỉ tiêu lũy kế {{ fmtPct(data.target) }} · đơn vị tính: {{ unitName }}</p>
      <EmptyState v-if="!data.sources.length" icon="banknote" title="Chưa có kế hoạch vốn hay giải ngân trong năm" />
      <template v-else>
        <h3 class="ipm-card-title ipm-report-h">Theo nguồn vốn</h3>
        <DataTable :columns="sourceColumns" :rows="sourceRows" row-key="stt" :clickable="false" :scroll-x="1100" :pagination="false">
          <template #cell-source="{ row }"><strong v-if="row.isTotal">{{ row.source }}</strong><template v-else>{{ row.source }}</template></template>
          <template v-for="k in MONEY" :key="k" #[`cell-${k}`]="{ row }"><span class="ipm-money" :class="{ 'ipm-total': row.isTotal }">{{ amount(row[k]) }}</span></template>
          <template #cell-rate="{ row }"><span :class="{ 'ipm-total': row.isTotal }">{{ fmtPct(row.rate) }}</span></template>
        </DataTable>
        <h3 class="ipm-card-title ipm-report-h">Chi tiết theo dự án</h3>
        <DataTable :columns="detailColumns" :rows="data.detail" row-key="stt" :clickable="false" :scroll-x="1200">
          <template v-for="k in MONEY" :key="k" #[`cell-${k}`]="{ row }"><span class="ipm-money">{{ amount(row[k]) }}</span></template>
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

    <IpmReportPrint :open="printing && !!data" v-bind="printDoc" @close="printing = false" />
  </div>
</template>

<script setup>
import { useToastStore } from '@/stores/toast';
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
import { fmtLongDate } from '@/components/print';
import { ipmApi } from '@/api/ipm';
import IpmReportPrint from './IpmReportPrint.vue';
import { useIpmQuery } from './useIpmQuery';
import { catalogOptions, enumOptions, errText, fmtDate, fmtMoney, fmtPct, todayStr } from './ipmUtil';

const ipm = inject('ipmCtx');
const toast = useToastStore();
const { patch, param } = useIpmQuery();

const MONEY = ['initial', 'adjust', 'supplement', 'plan', 'disbursed', 'remain'];
const MONEY_COLS = ['total', 'capital_prior', 'capital_year', 'disb_period', 'disb_year', 'disb_cum'];
const PCT_COLS = ['disb_rate', 'progress'];

const types = computed(() => [
  { key: 'catalog', label: 'Danh mục dự án' },
  { key: 'monitoring', label: 'Giám sát, đánh giá đầu tư' },
  ...(ipm.perms.value.finance ? [{ key: 'disbursement', label: 'Giải ngân theo nguồn' }] : [])
]);
const typeParam = param('type', 'catalog');
const type = computed(() => (types.value.some((t) => t.key === typeParam.value) ? typeParam.value : 'catalog'));
function setType(v) {
  patch({ type: v === 'catalog' ? null : v, status: null, phase: null, group: null });
}

const today = todayStr(ipm.meta.value);
const thisYear = Number(today.slice(0, 4));
const year = param('year', thisYear, { num: true });
const month = param('month', () => (year.value === thisYear ? Number(today.slice(5, 7)) : 12), { num: true });
const period = param('period', 'Y', { allow: ['Y', 'H1'] });
const phase = param('phase');
const group = param('group');
const status = param('status');
const unit = param('unit', '', { allow: ['1000000'] });

const yearOptions = [1, 0, -1, -2, -3].map((d) => ({ label: `Năm ${thisYear + d}`, value: thisYear + d }));
const monthOptions = Array.from({ length: 12 }, (_, i) => ({ label: `Đến tháng ${i + 1}`, value: i + 1 }));
const periodOptions = [{ label: 'Cả năm', value: 'Y' }, { label: '6 tháng đầu năm', value: 'H1' }];
const unitOptions = [{ label: 'Đơn vị: đồng', value: '' }, { label: 'Đơn vị: triệu đồng', value: '1000000' }];
const phaseOptions = computed(() => [{ label: 'Mọi giai đoạn', value: '' }, ...enumOptions(ipm.meta.value, 'phases')]);
const groupOptions = computed(() => [{ label: 'Mọi nhóm', value: '' }, ...catalogOptions(ipm.meta.value, 'groups')]);
// Báo cáo giám sát: để trống = mọi dự án trừ "Dừng thực hiện".
const statusOptions = computed(() => [
  { label: type.value === 'monitoring' ? 'Trừ dừng thực hiện' : 'Mọi trạng thái', value: '' },
  ...(type.value === 'catalog' ? [{ label: 'Chưa kết thúc', value: 'open' }] : []),
  ...enumOptions(ipm.meta.value, 'statuses')
]);

const query = computed(() => {
  if (type.value === 'catalog') return { phase: phase.value, group: group.value, status: status.value, unit: unit.value };
  if (type.value === 'monitoring') return { year: year.value, period: period.value, status: status.value, unit: unit.value };
  return { year: year.value, month: month.value, unit: unit.value };
});

const data = ref(null);
const loading = ref(false);
const error = ref('');
const printing = ref(false);
let seq = 0;

async function load() {
  seq += 1;
  const my = seq;
  const kind = type.value;
  loading.value = true;
  error.value = '';
  try {
    const r = await ipmApi.report(kind, query.value);
    if (my === seq) data.value = { ...r, type: kind };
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
  if (data.value?.type === 'monitoring' && data.value.can_edit_notes) list.push({ key: '_act', label: '', width: '150px', sortable: false });
  return list;
});

function cell(key, v) {
  if (v === null || v === undefined || v === '') return '—';
  if (MONEY_COLS.includes(key)) return Number(v).toLocaleString('vi-VN', { maximumFractionDigits: 3 });
  if (PCT_COLS.includes(key)) return fmtPct(v);
  return v;
}

// Báo cáo giải ngân trả JSON bằng ĐỒNG (khác hai báo cáo kia) → tự chia đơn vị khi hiển thị.
const unitValue = computed(() => Number(data.value?.unit) || 1);
const unitName = computed(() => (unitValue.value === 1 ? 'đồng' : 'triệu đồng'));
function amount(v) {
  if (v === null || v === undefined) return '—';
  if (unitValue.value === 1) return fmtMoney(v, false);
  return (Number(v) / unitValue.value).toLocaleString('vi-VN', { maximumFractionDigits: 3 });
}

const moneyCols = [
  { key: 'initial', label: 'Giao đầu năm', align: 'right' },
  { key: 'adjust', label: 'Điều chỉnh', align: 'right' },
  { key: 'supplement', label: 'Bổ sung', align: 'right' },
  { key: 'plan', label: 'Tổng kế hoạch', align: 'right' },
  { key: 'disbursed', label: 'Đã giải ngân', align: 'right' },
  { key: 'rate', label: 'Tỷ lệ', width: '90px' }
];
// Không cho sắp xếp bảng theo nguồn để dòng "Tổng cộng" luôn nằm cuối.
const sourceColumns = [{ key: 'source', label: 'Nguồn vốn' }, { key: 'projects', label: 'Số dự án', width: '100px' }, ...moneyCols, { key: 'remain', label: 'Còn lại', align: 'right' }]
  .map((c) => ({ ...c, sortable: false }));
const detailColumns = [{ key: 'code', label: 'Mã dự án' }, { key: 'name', label: 'Tên dự án', width: '220px' }, { key: 'source', label: 'Nguồn vốn' }, ...moneyCols, { key: 'late', label: 'Cảnh báo' }];
const sourceRows = computed(() => {
  const d = data.value;
  if (!d || d.type !== 'disbursement') return [];
  return [...d.sources, { ...d.total, stt: 'tong', source: 'Tổng cộng', projects: '', isTotal: true }];
});

// ── Bản in ──
const PRINT_TITLE = {
  catalog: 'Báo cáo tổng hợp danh mục dự án đầu tư',
  disbursement: 'Báo cáo tình hình giải ngân vốn đầu tư theo nguồn vốn',
  monitoring: 'Báo cáo giám sát, đánh giá tình hình thực hiện dự án đầu tư'
};

function optionLabel(options, value) {
  return options.find((o) => o.value === value)?.label || value;
}

const printDoc = computed(() => {
  const d = data.value;
  if (!d) return {};
  const doc = { heading: PRINT_TITLE[d.type], dateText: fmtLongDate(today), unitText: `Đơn vị tính số tiền: ${unitName.value}` };
  if (d.type === 'disbursement') {
    const cols = (list) => list.map((c) => ({ key: c.key, label: c.key === 'rate' ? 'Tỷ lệ (%)' : c.label, num: MONEY.includes(c.key) || c.key === 'rate' }));
    const toRow = (r) => ({
      total: !!r.isTotal,
      cells: { ...r, stt: r.isTotal ? '' : r.stt, ...Object.fromEntries(MONEY.map((k) => [k, amount(r[k])])), rate: fmtPct(r.rate) }
    });
    const stt = { key: 'stt', label: 'STT' };
    doc.period = `Năm ${d.year}, số liệu đến hết tháng ${d.month}/${d.year} (chỉ tiêu lũy kế ${fmtPct(d.target)})`;
    doc.sections = [
      { heading: '1. Tổng hợp theo nguồn vốn', columns: cols([stt, ...sourceColumns]), rows: sourceRows.value.map(toRow) },
      { heading: '2. Chi tiết theo dự án', columns: cols([stt, ...detailColumns]), rows: d.detail.map(toRow) }
    ];
    return doc;
  }
  if (d.type === 'monitoring') {
    doc.period = `Kỳ báo cáo: ${d.period === 'H1' ? `6 tháng đầu năm ${d.year}` : `năm ${d.year}`} (từ ${fmtDate(d.from)} đến ${fmtDate(d.to)})`;
  } else {
    doc.period = [
      `Số liệu đến ngày ${fmtDate(today)}`,
      phase.value && `giai đoạn: ${optionLabel(phaseOptions.value, phase.value)}`,
      group.value && `nhóm: ${optionLabel(groupOptions.value, group.value)}`,
      status.value && `trạng thái: ${optionLabel(statusOptions.value, status.value)}`
    ].filter(Boolean).join(' · ');
  }
  if (!d.columns.some((c) => MONEY_COLS.includes(c.key))) doc.unitText = '';
  // Máy chủ tự bỏ cột tiền theo quyền: nhắc người in (không in lên giấy) để không nộp nhầm bản thiếu cột.
  const restricted = !ipm.perms.value.values || (d.type === 'monitoring' && !ipm.perms.value.finance);
  doc.notice = restricted ? 'Lưu ý: bản in không gồm các cột số tiền bạn không được cấp quyền xem.' : '';
  doc.sections = [{
    columns: d.columns.map((c) => ({ key: c.key, label: c.label, num: c.key !== 'stt' && c.type === 'number' })),
    rows: d.rows.map((r) => ({ cells: Object.fromEntries(d.columns.map((c) => [c.key, cell(c.key, r[c.key])])) }))
  }];
  return doc;
});

// So chuỗi để việc đổi phần khác của đường dẫn không tải lại báo cáo.
watch(() => JSON.stringify([type.value, query.value]), () => {
  data.value = null;
  printing.value = false;
  load();
}, { immediate: true });
watch(() => ipm.version.value, load);

async function exportDocx() {
  try {
    await ipmApi.exportMonitoringDocx(query.value);
  } catch (e) {
    toast.push(errText(e, 'Không xuất được báo cáo'), 'danger', 5000);
  }
}
</script>
