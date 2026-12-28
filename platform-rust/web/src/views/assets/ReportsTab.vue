<template>
  <SubNav :model-value="sub" :tabs="SUBS" aria-label="Loại báo cáo" @update:model-value="(v) => $emit('update:sub', v)" />
  <div class="bar">
    <label v-if="['summary', 'fixed-register', 'depreciation'].includes(sub)" class="year">Năm <NInputNumber :value="f.year" :min="1950" :max="2200" @update:value="(v) => sync({ year: v })" /></label>
    <template v-if="sub === 'movements'">
      <NDatePicker :formatted-value="f.from" @update:formatted-value="(v) => sync({ from: v })" type="date" value-format="yyyy-MM-dd" format="dd/MM/yyyy" clearable placeholder="Từ ngày" class="date" />
      <NDatePicker :formatted-value="f.to" @update:formatted-value="(v) => sync({ to: v })" type="date" value-format="yyyy-MM-dd" format="dd/MM/yyyy" clearable placeholder="Đến ngày" class="date" />
    </template>
    <DeptSelect :model-value="num(f.department_id)" placeholder="Phòng" class="sel" @update:model-value="(v) => sync({ department_id: v })" />
    <NSelect :value="num(f.category_id)" :options="rowOpts(meta.categories)" clearable filterable placeholder="Loại tài sản" class="sel" @update:value="(v) => sync({ category_id: v })" />
    <NSelect :value="num(f.source_id)" :options="rowOpts(meta.sources)" clearable placeholder="Nguồn" class="sel" @update:value="(v) => sync({ source_id: v })" />
    <NSelect v-if="sub === 'summary'" :value="f.part" :options="PARTS" class="sel" aria-label="Nhóm theo" @update:value="(v) => sync({ part: v })" />
    <BaseButton variant="ghost" size="sm" :loading="busy" @click="exportCsv"><AppIcon name="download" :size="14" /><span>CSV</span></BaseButton>
    <BaseButton variant="ghost" size="sm" :loading="busy" @click="exportXlsx"><AppIcon name="download" :size="14" /><span>Excel</span></BaseButton>
    <BaseButton variant="ghost" size="sm" :disabled="state !== 'ready'" @click="printing = true"><AppIcon name="printer" :size="14" /><span>In</span></BaseButton>
  </div>

  <StateView :state="state" :message="error" @retry="load()">
    <template v-if="data && data._sub === 'summary'">
      <div class="stat-grid">
        <StatTile label="Tài sản trên sổ" :value="data.totals.count" tone="accent" />
        <StatTile label="Nguyên giá" :value="fmtMoney(data.totals.original_cost)" tone="info" />
        <StatTile label="Giá trị còn lại" :value="fmtMoney(data.totals.remaining)" tone="ok" />
        <StatTile label="Báo hỏng/mất chờ xử lý" :value="data.pending_reports" tone="danger" />
        <StatTile label="Đến hạn bảo dưỡng" :value="data.maintenance_due" tone="warn" />
      </div>
      <AstTable :columns="groupCols" :rows="groupRows" :totals="groupTotals" />
      <p class="faint">Tình trạng Đã thanh lý, Mất chỉ thống kê số lượng, nguyên giá — không tính vào tổng còn trên sổ.</p>
    </template>

    <template v-else-if="data && data._sub === 'fixed-register'">
      <p><StatusChip :tone="data.closed ? 'done' : 'review'">{{ data.closed ? 'Đã chốt hao mòn' : 'Chưa chốt — số tạm tính' }}</StatusChip> <span class="faint">{{ data.rule }}</span></p>
      <AstTable :columns="fixedCols" :rows="data.items" :totals="data.totals" />
    </template>

    <template v-else-if="data && data._sub === 'tools'">
      <p class="muted">{{ data.totals.count }} công cụ · số lượng {{ data.totals.quantity }} · giá trị {{ fmtMoney(data.totals.value) }}</p>
      <template v-for="g in data.groups" :key="g.department_id ?? 0">
        <h4>{{ g.department_name }} — {{ g.quantity }} · {{ fmtMoney(g.value) }}</h4>
        <AstTable :columns="toolCols" :rows="g.items" />
      </template>
      <p v-if="!data.groups.length" class="faint">Chưa có công cụ, dụng cụ.</p>
    </template>

    <template v-else-if="data && data._sub === 'movements'">
      <p class="muted">Từ {{ fmtDate(data.from) }} đến {{ fmtDate(data.to) }}</p>
      <h4>Tăng: {{ data.totals.inc_count }} tài sản · {{ fmtMoney(data.totals.inc_cost) }}</h4>
      <AstTable :columns="incCols" :rows="data.increases" />
      <h4>Giảm: {{ data.totals.dec_count }} tài sản · {{ fmtMoney(data.totals.dec_cost) }} · còn lại {{ fmtMoney(data.totals.dec_remaining) }} · thu hồi {{ fmtMoney(data.totals.dec_recovery) }}</h4>
      <AstTable :columns="decCols" :rows="data.decreases" />
      <h4>Nghiệp vụ trong kỳ</h4>
      <AstTable :columns="moveCols" :rows="data.moves">
        <template #cell-label="{ row }"><router-link :to="movesLink(row.type)">{{ row.label }}</router-link></template>
      </AstTable>
    </template>

    <template v-else-if="data && data._sub === 'depreciation'">
      <div class="bar">
        <span class="muted">
          <template v-if="data.run">Đã chốt {{ fmtDateTime(data.run.run_at) }} bởi {{ data.run.run_by_name || '—' }}</template>
          <template v-else>Chưa chốt (số tạm tính)</template>
          <template v-if="data.rule_label"> · {{ data.rule_label }}</template>
        </span>
        <template v-if="meta.perm?.manage">
          <BaseButton size="sm" :disabled="data.year > meta.year" @click="modal = 'close'">{{ data.run ? 'Chạy lại' : `Chốt năm ${data.year}` }}</BaseButton>
          <BaseButton v-if="data.run" variant="danger" size="sm" @click="modal = 'reopen'">Hủy chốt</BaseButton>
        </template>
      </div>
      <div v-if="data.scope_all === false" class="info-banner" role="alert">Bảng dưới đây chỉ gồm tài sản thuộc phòng bạn quản lý, nhưng chốt hao mòn áp dụng cho <b>toàn cơ quan</b>.</div>
      <p class="faint">Hao mòn tính theo phương pháp đường thẳng.<template v-if="data.year > meta.year"> Không chốt được năm chưa đến.</template></p>
      <AstTable :columns="depCols" :rows="data.items" :totals="data.totals" />
      <h4>Các năm đã chốt</h4>
      <AstTable :columns="runCols" :rows="data.runs" />
    </template>
  </StateView>

  <PrintSheet
    :open="printing"
    :landscape="true"
    :title="`In ${printTitle}`"
    :file-title="`${sub}-${f.year}`"
    :parent-org="org.parentOrg"
    :org-name="org.orgName"
    :place="org.place"
    :date-text="fmtLongDate(new Date())"
    :doc-title="printTitle"
    :doc-subtitle="sub === 'movements' ? `Từ ${fmtDate(data?.from)} đến ${fmtDate(data?.to)}` : sub === 'tools' ? '' : `Năm ${f.year}`"
    @close="printing = false"
  >
    <template v-for="(sec, i) in printSections" :key="i">
      <p v-if="sec.title" class="ps-bold">{{ sec.title }}</p>
      <table class="ps-table ps-compact">
        <thead><tr><th v-for="c in sec.columns" :key="c.key">{{ c.label }}</th></tr></thead>
        <tbody>
          <tr v-for="(row, j) in sec.rows" :key="j"><td v-for="c in sec.columns" :key="c.key" :class="{ 'ps-right': c.align === 'right' }">{{ cell(row, c) }}</td></tr>
          <tr v-if="sec.totals" class="ps-bold"><td v-for="(c, k) in sec.columns" :key="c.key" :class="{ 'ps-right': c.align === 'right' }">{{ k === 0 ? 'Cộng' : sec.totals[c.key] === undefined ? '' : cell(sec.totals, c) }}</td></tr>
        </tbody>
      </table>
    </template>
    <PrintSignatures :columns="[{ title: 'NGƯỜI LẬP' }, { title: 'PHÒNG KẾ HOẠCH - TÀI CHÍNH' }, { title: 'THỦ TRƯỞNG ĐƠN VỊ' }]" />
  </PrintSheet>

  <FieldsModal :open="modal === 'close'" :title="`Chốt hao mòn năm ${data?.year}`" :fields="closeFields" :loading="busy" ok-text="Chốt" @close="modal = ''" @submit="closeYear" />
  <ConfirmModal :open="modal === 'reopen'" title="Hủy chốt hao mòn" :message="`Hủy số đã chốt năm ${data?.year}?`" ok-text="Hủy chốt" danger :loading="busy" @close="modal = ''" @confirm="reopenYear" />
</template>

<script setup>
import { computed, ref, watch } from 'vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import { PrintSheet, PrintSignatures, fmtLongDate, useOrgInfo } from '@/components/print';
import { useUrlState } from '@/composables/useUrlState';
import { NDatePicker, NInputNumber, NSelect } from 'naive-ui';
import SubNav from '@/components/ui/SubNav.vue';
import StatTile from '@/components/ui/StatTile.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import AppIcon from '@/components/ui/AppIcon.vue';
import StateView from '@/components/shared/StateView.vue';
import DeptSelect from '@/components/shared/DeptSelect.vue';
import ConfirmModal from '@/components/shared/ConfirmModal.vue';
import AstTable from './AstTable.vue';
import FieldsModal from './FieldsModal.vue';
import { assetsApi } from '@/api/assets';
import { fmtDateTime } from '@/utils/format';
import { dash, fmtDate, fmtMoney, onFilterChange, rowOpts, useAction, useLoader } from './assetsShared';

const props = defineProps({
  meta: { type: Object, required: true },
  sub: { type: String, default: 'summary' }
});
defineEmits(['update:sub']);
const { busy, run } = useAction();

const thisYear = props.meta.year || new Date().getFullYear();
const { state: f, sync } = useUrlState(
  { year: thisYear, from: null, to: null, department_id: null, category_id: null, source_id: null, part: 'by_category' },
  { types: { from: 'date', to: 'date' } }
);
const num = (v) => Number(v) || null;
const modal = ref('');
const printing = ref(false);
const org = useOrgInfo();

const query = () => ({
  year: f.year,
  from: props.sub === 'movements' ? f.from : null,
  to: props.sub === 'movements' ? f.to : null,
  department_id: num(f.department_id),
  category_id: num(f.category_id),
  source_id: num(f.source_id)
});
const { data, state, error, load } = useLoader(async () => {
  const sub = props.sub;
  if (sub !== 'depreciation') return { ...(await assetsApi.report(sub, query())), _sub: sub };
  const [d, runs] = await Promise.all([assetsApi.depreciation(query()), assetsApi.depreciationRuns()]);
  return { ...d, runs, _sub: sub };
});
watch(() => props.sub, () => load(), { immediate: true });
onFilterChange(query, load);

const SUBS = [
  { key: 'summary', label: 'Tổng hợp' }, { key: 'fixed-register', label: 'Sổ TSCĐ' }, { key: 'tools', label: 'Sổ CCDC' },
  { key: 'movements', label: 'Tăng / giảm' }, { key: 'depreciation', label: 'Hao mòn năm' }
];
const PARTS = [
  { value: 'by_category', label: 'Theo loại' }, { value: 'by_kind', label: 'Theo phân loại' }, { value: 'by_source', label: 'Theo nguồn' },
  { value: 'by_status', label: 'Theo tình trạng' }, { value: 'by_department', label: 'Theo phòng' }, { value: 'by_location', label: 'Theo địa điểm' }
];
const money = (key, label) => ({ key, label, type: 'money', align: 'right' });
const groupCols = [{ key: 'label', label: 'Nhóm' }, { key: 'share', label: '% nguyên giá', align: 'right' }, { key: 'count', label: 'Số TS', align: 'right' }, { key: 'quantity', label: 'Số lượng', align: 'right' }, money('original_cost', 'Nguyên giá'), money('accumulated', 'Hao mòn'), money('remaining', 'Còn lại')];
const fixedCols = [{ key: 'stt', label: 'STT' }, { key: 'code', label: 'Mã' }, { key: 'name', label: 'Tên tài sản' }, { key: 'category_name', label: 'Loại' }, { key: 'in_use_date', label: 'Đưa vào SD', type: 'date' }, money('original_cost', 'Nguyên giá'), money('accumulated_begin', 'HM đầu năm'), money('amount_year', 'HM trong năm'), money('accumulated', 'Lũy kế'), money('remaining', 'Còn lại'), { key: 'status_label', label: 'Tình trạng' }, { key: 'decrease_date', label: 'Ghi giảm', type: 'date' }];
const toolCols = [{ key: 'code', label: 'Mã' }, { key: 'name', label: 'Tên' }, { key: 'unit', label: 'ĐVT' }, { key: 'quantity', label: 'SL', align: 'right' }, money('unit_price', 'Đơn giá'), money('original_cost', 'Thành tiền'), { key: 'holder_name', label: 'Người sử dụng' }, { key: 'status_label', label: 'Tình trạng' }];
const incCols = [{ key: 'increase_date', label: 'Ngày', type: 'date' }, { key: 'code', label: 'Mã' }, { key: 'name', label: 'Tên' }, { key: 'kind_label', label: 'Phân loại' }, { key: 'source_name', label: 'Nguồn' }, money('original_cost', 'Nguyên giá')];
const decCols = [{ key: 'decrease_date', label: 'Ngày', type: 'date' }, { key: 'code', label: 'Mã' }, { key: 'name', label: 'Tên' }, { key: 'decrease_reason', label: 'Lý do' }, money('original_cost', 'Nguyên giá'), money('remaining', 'Còn lại'), money('recovery_value', 'Thu hồi')];
const moveCols = [{ key: 'label', label: 'Nghiệp vụ' }, { key: 'count', label: 'Số biên bản', align: 'right' }, { key: 'assets', label: 'Số tài sản', align: 'right' }, money('cost', 'Chi phí')];
const depCols = [{ key: 'code', label: 'Mã' }, { key: 'name', label: 'Tên tài sản' }, { key: 'department_name', label: 'Phòng' }, money('original_cost', 'Nguyên giá'), { key: 'rate', label: '%/năm', align: 'right' }, money('accumulated_begin', 'Đầu năm'), money('amount', 'Trong năm'), money('accumulated', 'Lũy kế'), money('remaining', 'Còn lại')];
const runCols = [{ key: 'year', label: 'Năm' }, { key: 'asset_count', label: 'Số TS', align: 'right' }, money('total_cost', 'Nguyên giá'), money('total_amount', 'HM năm'), money('total_remaining', 'Còn lại'), { key: 'run_by_name', label: 'Người chốt' }, { key: 'note', label: 'Ghi chú' }];
const closeFields = computed(() => [{ name: 'note', label: 'Ghi chú', type: 'textarea', max: 1000 }]);

// Tỷ trọng nguyên giá; nhóm đã ghi giảm không nằm trong tổng còn trên sổ.
const groupRows = computed(() => {
  const d = data.value;
  const total = d?.totals?.original_cost || 0;
  return (d?.[f.part] || []).map((r) => ({
    ...r,
    share: total && !(f.part === 'by_status' && ['disposed', 'lost'].includes(r.key)) ? `${((r.original_cost / total) * 100).toFixed(1)}%` : '—'
  }));
});
const groupTotals = computed(() => (data.value?.totals ? { ...data.value.totals, share: '100%' } : null));
const movesLink = (type) => ({ path: '/assets', query: { tab: 'moves', type, ...(data.value?.from ? { from: data.value.from, to: data.value.to } : {}) } });

const printTitle = computed(() => ({
  summary: 'Báo cáo tổng hợp tài sản', 'fixed-register': 'Sổ tài sản cố định', tools: 'Sổ công cụ, dụng cụ',
  movements: 'Báo cáo tăng, giảm tài sản', depreciation: 'Bảng tính hao mòn tài sản'
})[props.sub]);
const printSections = computed(() => {
  const d = data.value;
  if (!d || d._sub !== props.sub) return [];
  if (d._sub === 'summary') return [{ title: PARTS.find((p) => p.value === f.part)?.label, columns: groupCols, rows: groupRows.value, totals: groupTotals.value }];
  if (d._sub === 'fixed-register') return [{ columns: fixedCols, rows: d.items, totals: d.totals }];
  if (d._sub === 'tools') return d.groups.map((g) => ({ title: g.department_name, columns: toolCols, rows: g.items }));
  if (d._sub === 'movements') return [{ title: 'Tăng', columns: incCols, rows: d.increases }, { title: 'Giảm', columns: decCols, rows: d.decreases }, { title: 'Nghiệp vụ trong kỳ', columns: moveCols, rows: d.moves }];
  return [{ columns: depCols, rows: d.items, totals: d.totals }];
});
const cell = (row, c) => (c.type === 'money' ? fmtMoney(row[c.key]) : c.type === 'date' ? fmtDate(row[c.key]) : dash(row[c.key]));

function exportXlsx() {
  run(() => {
    if (props.sub === 'depreciation') return assetsApi.exportDepreciationXlsx(query());
    return assetsApi.exportReportXlsx(props.sub, props.sub === 'summary' ? { ...query(), part: f.part } : query());
  });
}
function exportCsv() {
  run(() => {
    if (props.sub === 'depreciation') return assetsApi.exportDepreciationYear(query());
    return assetsApi.exportReport(props.sub, props.sub === 'summary' ? { ...query(), part: f.part } : query());
  });
}
async function closeYear(body) {
  const payload = { year: data.value.year, rerun: !!data.value.run };
  if (body.note) payload.note = body.note;
  if (await run(() => assetsApi.closeDepreciation(payload), 'Đã chốt hao mòn')) {
    modal.value = '';
    load(true);
  }
}
async function reopenYear() {
  if (await run(() => assetsApi.reopenDepreciation(data.value.year), 'Đã hủy chốt')) {
    modal.value = '';
    load(true);
  }
}
</script>

<style scoped>
.bar { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; margin-bottom: 12px; }
.year { display: flex; gap: 8px; align-items: center; margin: 0; }
.year :deep(.n-input-number) { width: 110px; }
.sel { width: 180px; }
.date { width: 140px; }
.stat-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(160px, 1fr)); gap: 12px; margin-bottom: 14px; }
@media (max-width: 560px) { .sel, .date { width: 100%; } }
</style>
