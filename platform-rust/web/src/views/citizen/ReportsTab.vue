<template>
  <div>
    <FilterBar :searchable="false">
      <NSelect v-model:value="period" :options="periodOptions" aria-label="Kỳ báo cáo" class="filter-sel" />
      <NSelect v-if="nOptions.length" v-model:value="n" :options="nOptions" aria-label="Chọn kỳ" class="filter-sel" />
      <template v-if="period === 'custom'">
        <NInput v-model:value="from" class="filter-sel" :input-props="{ type: 'date', 'aria-label': 'Từ ngày' }" />
        <NInput v-model:value="to" class="filter-sel" :input-props="{ type: 'date', 'aria-label': 'Đến ngày' }" />
      </template>
      <NSelect v-else v-model:value="year" :options="yearOptions" aria-label="Năm báo cáo" class="filter-sel narrow" />
      <BaseButton v-if="report" variant="secondary" size="sm" :loading="exporting" @click="exportXlsx">
        <AppIcon name="download" :size="14" />
        <span>Xuất Excel</span>
      </BaseButton>
      <BaseButton v-if="report" variant="secondary" size="sm" :disabled="loading" @click="printing = true">
        <AppIcon name="printer" :size="14" />
        <span>In báo cáo</span>
      </BaseButton>
    </FilterBar>

    <ReportPrint :open="printing && !loading" :report="report" @close="closePrint" />

    <div v-if="forbidden" class="ct-deny">
      <EmptyState icon="shield" title="Bạn không đủ quyền xem báo cáo" :description="forbidden" />
    </div>

    <div v-else-if="loadError" class="error-banner" role="alert">
      <span><strong>Không tải được báo cáo:</strong> {{ loadError }}</span>
      <BaseButton variant="secondary" size="sm" @click="load">Thử lại</BaseButton>
    </div>

    <SkeletonBlock v-else-if="loading" :count="4" :height="60" />

    <template v-else-if="report">
      <p class="rp-range">
        <strong>{{ report.range?.label }}</strong>
        <span class="faint tabular"> · số liệu từ {{ fmtDate(report.range?.from) }} đến {{ fmtDate(report.range?.to) }}</span>
      </p>

      <div class="stat-grid">
        <StatTile label="Lượt tiếp công dân" :value="num(report.totals?.receptions)" :hint="`${num(report.totals?.people)} người được tiếp`" icon="users" tone="accent" />
        <StatTile label="Đơn tiếp nhận trong kỳ" :value="num(report.totals?.incoming)" :hint="`${num(report.totals?.petitions)} đơn phải xử lý`" icon="inbox" tone="info" />
        <StatTile label="Đã giải quyết" :value="num(report.totals?.resolved)" :hint="`${num(report.totals?.open)} đơn còn đang xử lý`" icon="check" tone="ok" />
        <StatTile label="Quá hạn" :value="num(report.totals?.overdue)" hint="Đơn đang xử lý đã quá hạn" icon="alert" :tone="Number(report.totals?.overdue) ? 'danger' : 'ok'" />
      </div>

      <div class="sec-kicker">Đơn thư theo loại</div>
      <DataTable :columns="typeColumns" :rows="report.byType || []" row-key="category" :clickable="false">
        <template #cell-label="{ row }"><span class="cell-primary">{{ row.label }}</span></template>
        <template #cell-late="{ row }">
          <span class="tabular" :class="{ 'rp-late': Number(row.late) > 0 }">{{ row.late }}</span>
        </template>
      </DataTable>

      <div class="sec-kicker">Chỉ tiêu tổng hợp</div>
      <BaseCard no-pad>
        <div class="table-wrap">
          <table class="rp-table">
            <tbody>
              <template v-for="(r, i) in report.rows || []" :key="i">
                <tr v-if="r.group" class="rp-group"><th colspan="3" scope="colgroup">{{ r.label }}</th></tr>
                <tr v-else>
                  <td>{{ r.label }}</td>
                  <td class="rp-val tabular">{{ r.value }}</td>
                  <td class="rp-note faint">{{ r.note }}</td>
                </tr>
              </template>
            </tbody>
          </table>
        </div>
      </BaseCard>

      <template v-if="(report.list || []).length">
        <div class="sec-kicker">Danh sách đơn trong kỳ (không gồm thông tin người đứng đơn)</div>
        <DataTable :columns="listColumns" :rows="report.list" row-key="code" :clickable="false">
          <template #cell-code="{ row }"><span class="mono-strong">{{ row.code }}</span></template>
          <template #cell-received_date="{ row }"><span class="tabular">{{ fmtDate(row.received_date) }}</span></template>
          <template #cell-due="{ row }"><span class="tabular">{{ row.due ? fmtDate(row.due) : '—' }}</span></template>
          <template #cell-handler="{ row }">{{ row.handler || '—' }}</template>
          <template #cell-result="{ row }">{{ row.result || '—' }}<span v-if="row.on_time" class="faint"> · {{ row.on_time }}</span></template>
        </DataTable>
      </template>
    </template>
  </div>
</template>

<script setup>
// Báo cáo tiếp công dân, xử lý đơn thư theo kỳ (chỉ số liệu tổng hợp; cần quyền báo cáo).
import { computed, onMounted, ref, watch } from 'vue';
import { NInput, NSelect } from 'naive-ui';
import { api } from '@/api/client';
import { citizenApi } from '@/api/citizen';
import { useToastStore } from '@/stores/toast';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseCard from '@/components/ui/BaseCard.vue';
import DataTable from '@/components/ui/DataTable.vue';
import EmptyState from '@/components/ui/EmptyState.vue';
import FilterBar from '@/components/ui/FilterBar.vue';
import SkeletonBlock from '@/components/ui/SkeletonBlock.vue';
import StatTile from '@/components/ui/StatTile.vue';
import { fmtDate, todayStr } from './shared';
import ReportPrint from './ReportPrint.vue';
import { qv, useCitizenQuery } from './query';

defineProps({
  meta: { type: Object, default: null }
});

const toast = useToastStore();
const today = todayStr();
const curYear = Number(today.slice(0, 4));
const curMonth = Number(today.slice(5, 7));

const { route, patch } = useCitizenQuery();
const q0 = route.query;
const period = ref(['month', 'quarter', 'half', 'year', 'custom'].includes(qv(q0.period)) ? qv(q0.period) : 'month');
const from = ref(qv(q0.from) || `${curYear}-01-01`);
const to = ref(qv(q0.to) || today);
const exporting = ref(false);
const n = ref(Number(qv(q0.n)) || (period.value === 'quarter' ? Math.ceil(curMonth / 3) : period.value === 'half' ? (curMonth <= 6 ? 1 : 2) : curMonth));
const year = ref(Number(qv(q0.year)) || curYear);
const printing = ref(qv(q0.print) === '1');
function closePrint() {
  printing.value = false;
  patch({ print: '' });
}
const loading = ref(false);
const loadError = ref('');
const forbidden = ref('');
const report = ref(null);

const periodOptions = [
  { label: 'Theo tháng', value: 'month' },
  { label: 'Theo quý', value: 'quarter' },
  { label: '6 tháng', value: 'half' },
  { label: 'Cả năm', value: 'year' },
  { label: 'Khoảng ngày', value: 'custom' }
];
const nOptions = computed(() => {
  if (period.value === 'month') return Array.from({ length: 12 }, (_, i) => ({ label: `Tháng ${i + 1}`, value: i + 1 }));
  if (period.value === 'quarter') return ['I', 'II', 'III', 'IV'].map((r, i) => ({ label: `Quý ${r}`, value: i + 1 }));
  if (period.value === 'half') return [{ label: '6 tháng đầu năm', value: 1 }, { label: '6 tháng cuối năm', value: 2 }];
  return [];
});
const yearOptions = Array.from({ length: 6 }, (_, i) => ({ label: `Năm ${curYear + 1 - i}`, value: curYear + 1 - i }));

const typeColumns = [
  { key: 'label', label: 'Loại đơn' },
  { key: 'prior', label: 'Kỳ trước chuyển sang', align: 'right' },
  { key: 'incoming', label: 'Tiếp nhận trong kỳ', align: 'right' },
  { key: 'total', label: 'Tổng phải xử lý', align: 'right' },
  { key: 'resolved', label: 'Đã giải quyết', align: 'right' },
  { key: 'on_time', label: 'Đúng hạn', align: 'right' },
  { key: 'late', label: 'Trễ hạn', align: 'right' },
  { key: 'closed_other', label: 'Kết thúc khác', align: 'right' },
  { key: 'open', label: 'Đang xử lý', align: 'right' }
];
const listColumns = [
  { key: 'code', label: 'Số vào sổ', width: '130px' },
  { key: 'received_date', label: 'Ngày nhận', width: '110px' },
  { key: 'category', label: 'Loại đơn', width: '130px' },
  { key: 'status', label: 'Trạng thái' },
  { key: 'due', label: 'Hạn', width: '110px' },
  { key: 'handler', label: 'Người xử lý' },
  { key: 'result', label: 'Kết quả' }
];

function num(v) {
  return v === null || v === undefined ? '—' : v;
}

function params() {
  if (period.value === 'custom') return { period: 'custom', from: from.value, to: to.value };
  const p = { period: period.value, year: String(year.value) };
  if (nOptions.value.length) p.n = String(n.value);
  return p;
}

let seq = 0;
async function load() {
  const mine = ++seq;
  loadError.value = '';
  forbidden.value = '';
  loading.value = true;
  try {
    const res = await api.get(`/api/citizen/reports?${new URLSearchParams(params()).toString()}`);
    if (mine === seq) report.value = res;
  } catch (e) {
    if (mine !== seq) return;
    report.value = null;
    if (e?.status === 403) forbidden.value = e?.message || 'Bạn không có quyền xem báo cáo tiếp công dân, xử lý đơn thư.';
    else loadError.value = e?.message || 'Lỗi kết nối máy chủ';
  } finally {
    if (mine === seq) loading.value = false;
  }
}

async function exportXlsx() {
  exporting.value = true;
  try {
    await citizenApi.exportReport(params());
  } catch (e) {
    toast.push(e?.message || 'Không xuất được báo cáo', 'danger');
  } finally {
    exporting.value = false;
  }
}

watch(period, (p) => {
  if (p === 'month') n.value = curMonth;
  else if (p === 'quarter') n.value = Math.ceil(curMonth / 3);
  else if (p === 'half') n.value = curMonth <= 6 ? 1 : 2;
});
watch([period, n, year, from, to], () => {
  load();
  patch({ period: period.value, year: '', n: '', from: '', to: '', ...params() });
}, { flush: 'post' });

onMounted(load);
defineExpose({ reload: load });
</script>

<style scoped src="./citizen.css"></style>
<style scoped>
.filter-sel.narrow {
  width: 130px;
}
.rp-range {
  margin: 0 0 14px;
  font-size: 14px;
}
.stat-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 14px;
}
.rp-late {
  color: var(--danger);
  font-weight: 600;
}
.rp-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 13.5px;
}
.rp-table td,
.rp-table th {
  padding: 9px 16px;
  border-bottom: 1px solid var(--border);
  text-align: left;
}
.rp-table tr:last-child td {
  border-bottom: 0;
}
.rp-group th {
  background: var(--surface-2);
  font-size: 12px;
  font-weight: 700;
  color: var(--ink-soft);
}
.rp-val {
  width: 110px;
  text-align: right !important;
  font-weight: 600;
  color: var(--ink);
}
.rp-note {
  width: 110px;
}
@media (max-width: 1100px) {
  .stat-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
@media (max-width: 560px) {
  .stat-grid {
    grid-template-columns: 1fr;
  }
  .filter-sel.narrow {
    width: 100%;
  }
}
</style>
