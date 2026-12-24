<template>
  <SubNav :model-value="sub" :tabs="SUBS" aria-label="Loại báo cáo" @update:model-value="(v) => $emit('update:sub', v)" />
  <div class="bar">
    <label v-if="['summary', 'fixed-register', 'depreciation'].includes(sub)" class="year">Năm <NInputNumber v-model:value="year" :min="1950" :max="2200" @update:value="load()" /></label>
    <template v-if="sub === 'movements'">
      <NDatePicker v-model:formatted-value="from" type="date" value-format="yyyy-MM-dd" format="dd/MM/yyyy" clearable placeholder="Từ ngày" class="date" @update:formatted-value="load()" />
      <NDatePicker v-model:formatted-value="to" type="date" value-format="yyyy-MM-dd" format="dd/MM/yyyy" clearable placeholder="Đến ngày" class="date" @update:formatted-value="load()" />
    </template>
    <DeptSelect v-model="department" placeholder="Phòng" class="sel" @update:model-value="load()" />
    <NSelect v-model:value="category" :options="rowOpts(meta.categories)" clearable filterable placeholder="Loại tài sản" class="sel" @update:value="load()" />
    <NSelect v-model:value="source" :options="rowOpts(meta.sources)" clearable placeholder="Nguồn" class="sel" @update:value="load()" />
    <NSelect v-if="sub === 'summary'" v-model:value="part" :options="PARTS" class="sel" aria-label="Nhóm theo" />
    <BaseButton variant="ghost" size="sm" :loading="busy" @click="exportCsv"><AppIcon name="download" :size="14" /><span>CSV</span></BaseButton>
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
      <AstTable :columns="groupCols" :rows="data[part] || []" />
    </template>

    <AstTable v-else-if="data && data._sub === 'fixed-register'" :columns="fixedCols" :rows="data.items" :totals="data.totals" />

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
      <AstTable :columns="moveCols" :rows="data.moves" />
    </template>

    <template v-else-if="data && data._sub === 'depreciation'">
      <div class="bar">
        <span class="muted">
          <template v-if="data.run">Đã chốt {{ fmtDateTime(data.run.run_at) }} bởi {{ data.run.run_by_name || '—' }}</template>
          <template v-else>Chưa chốt (số tạm tính)</template>
          <template v-if="data.rule_label"> · {{ data.rule_label }}</template>
        </span>
        <template v-if="meta.perm?.manage">
          <BaseButton size="sm" @click="modal = 'close'">{{ data.run ? 'Chạy lại' : `Chốt năm ${data.year}` }}</BaseButton>
          <BaseButton v-if="data.run" variant="danger" size="sm" @click="modal = 'reopen'">Hủy chốt</BaseButton>
        </template>
      </div>
      <AstTable :columns="depCols" :rows="data.items" :totals="data.totals" />
      <h4>Các năm đã chốt</h4>
      <AstTable :columns="runCols" :rows="data.runs" />
    </template>
  </StateView>

  <FieldsModal :open="modal === 'close'" :title="`Chốt hao mòn năm ${data?.year}`" :fields="closeFields" :loading="busy" ok-text="Chốt" @close="modal = ''" @submit="closeYear" />
  <ConfirmModal :open="modal === 'reopen'" title="Hủy chốt hao mòn" :message="`Hủy số đã chốt năm ${data?.year}?`" ok-text="Hủy chốt" danger :loading="busy" @close="modal = ''" @confirm="reopenYear" />
</template>

<script setup>
import { computed, ref, watch } from 'vue';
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
import { fmtDate, fmtMoney, rowOpts, useAction, useLoader } from './assetsShared';

const props = defineProps({
  meta: { type: Object, required: true },
  sub: { type: String, default: 'summary' }
});
defineEmits(['update:sub']);
const { busy, run } = useAction();

const year = ref(props.meta.year || new Date().getFullYear());
const from = ref(null);
const to = ref(null);
const department = ref(null);
const category = ref(null);
const source = ref(null);
const part = ref('by_category');
const modal = ref('');

const query = () => ({
  year: year.value,
  from: props.sub === 'movements' ? from.value : null,
  to: props.sub === 'movements' ? to.value : null,
  department_id: department.value,
  category_id: category.value,
  source_id: source.value
});
const { data, state, error, load } = useLoader(async () => {
  const sub = props.sub;
  if (sub !== 'depreciation') return { ...(await assetsApi.report(sub, query())), _sub: sub };
  const [d, runs] = await Promise.all([assetsApi.depreciation(query()), assetsApi.depreciationRuns()]);
  return { ...d, runs, _sub: sub };
});
watch(() => props.sub, () => load(), { immediate: true });

const SUBS = [
  { key: 'summary', label: 'Tổng hợp' }, { key: 'fixed-register', label: 'Sổ TSCĐ' }, { key: 'tools', label: 'Sổ CCDC' },
  { key: 'movements', label: 'Tăng / giảm' }, { key: 'depreciation', label: 'Hao mòn năm' }
];
const PARTS = [
  { value: 'by_category', label: 'Theo loại' }, { value: 'by_kind', label: 'Theo phân loại' }, { value: 'by_source', label: 'Theo nguồn' },
  { value: 'by_status', label: 'Theo tình trạng' }, { value: 'by_department', label: 'Theo phòng' }, { value: 'by_location', label: 'Theo địa điểm' }
];
const money = (key, label) => ({ key, label, type: 'money', align: 'right' });
const groupCols = [{ key: 'label', label: 'Nhóm' }, { key: 'count', label: 'Số TS', align: 'right' }, { key: 'quantity', label: 'Số lượng', align: 'right' }, money('original_cost', 'Nguyên giá'), money('accumulated', 'Hao mòn'), money('remaining', 'Còn lại')];
const fixedCols = [{ key: 'stt', label: 'STT' }, { key: 'code', label: 'Mã' }, { key: 'name', label: 'Tên tài sản' }, { key: 'category_name', label: 'Loại' }, { key: 'in_use_date', label: 'Đưa vào SD', type: 'date' }, money('original_cost', 'Nguyên giá'), money('accumulated_begin', 'HM đầu năm'), money('amount_year', 'HM trong năm'), money('accumulated', 'Lũy kế'), money('remaining', 'Còn lại'), { key: 'status_label', label: 'Tình trạng' }];
const toolCols = [{ key: 'code', label: 'Mã' }, { key: 'name', label: 'Tên' }, { key: 'unit', label: 'ĐVT' }, { key: 'quantity', label: 'SL', align: 'right' }, money('unit_price', 'Đơn giá'), money('original_cost', 'Thành tiền'), { key: 'holder_name', label: 'Người sử dụng' }, { key: 'status_label', label: 'Tình trạng' }];
const incCols = [{ key: 'increase_date', label: 'Ngày', type: 'date' }, { key: 'code', label: 'Mã' }, { key: 'name', label: 'Tên' }, { key: 'kind_label', label: 'Phân loại' }, { key: 'source_name', label: 'Nguồn' }, money('original_cost', 'Nguyên giá')];
const decCols = [{ key: 'decrease_date', label: 'Ngày', type: 'date' }, { key: 'code', label: 'Mã' }, { key: 'name', label: 'Tên' }, { key: 'decrease_reason', label: 'Lý do' }, money('original_cost', 'Nguyên giá'), money('remaining', 'Còn lại'), money('recovery_value', 'Thu hồi')];
const moveCols = [{ key: 'label', label: 'Nghiệp vụ' }, { key: 'count', label: 'Số biên bản', align: 'right' }, { key: 'assets', label: 'Số tài sản', align: 'right' }, money('cost', 'Chi phí')];
const depCols = [{ key: 'code', label: 'Mã' }, { key: 'name', label: 'Tên tài sản' }, { key: 'department_name', label: 'Phòng' }, money('original_cost', 'Nguyên giá'), { key: 'rate', label: '%/năm', align: 'right' }, money('accumulated_begin', 'Đầu năm'), money('amount', 'Trong năm'), money('accumulated', 'Lũy kế'), money('remaining', 'Còn lại')];
const runCols = [{ key: 'year', label: 'Năm' }, { key: 'asset_count', label: 'Số TS', align: 'right' }, money('total_cost', 'Nguyên giá'), money('total_amount', 'HM năm'), money('total_remaining', 'Còn lại'), { key: 'run_by_name', label: 'Người chốt' }, { key: 'note', label: 'Ghi chú' }];
const closeFields = computed(() => [{ name: 'note', label: 'Ghi chú', type: 'textarea', max: 1000 }]);

function exportCsv() {
  run(() => {
    if (props.sub === 'depreciation') return assetsApi.exportDepreciationYear(query());
    return assetsApi.exportReport(props.sub, props.sub === 'summary' ? { ...query(), part: part.value } : query());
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
