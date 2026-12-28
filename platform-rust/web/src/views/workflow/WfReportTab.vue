<template>
  <FilterBar :searchable="false">
    <NSelect v-model:value="tid" :options="templates.map((t) => ({ value: t.id, label: t.name }))" filterable placeholder="Chọn quy trình" style="width: 260px" />
    <NDatePicker v-model:formatted-value="from" type="date" value-format="yyyy-MM-dd" format="dd/MM/yyyy" clearable placeholder="Tạo từ" style="width: 140px" />
    <NDatePicker v-model:formatted-value="to" type="date" value-format="yyyy-MM-dd" format="dd/MM/yyyy" clearable placeholder="Đến" style="width: 140px" />
    <template v-if="tid">
      <BaseButton variant="ghost" size="sm" @click="dl(() => workflowApi.exportStats(tid, query(), 'xlsx'))">Thống kê bước (Excel)</BaseButton>
      <BaseButton variant="ghost" size="sm" @click="dl(() => workflowApi.exportStats(tid, query(), 'csv'))">CSV</BaseButton>
      <BaseButton variant="ghost" size="sm" @click="dl(() => workflowApi.exportReport(tid, query()))">Báo cáo (Excel)</BaseButton>
      <BaseButton variant="ghost" size="sm" @click="dl(() => workflowApi.exportVisits(tid, query()))">Lịch sử từng bước</BaseButton>
    </template>
  </FilterBar>

  <StateView :state="state" icon="chart" title="" :message="state === 'error' ? error : 'Chọn quy trình để xem báo cáo.'" @retry="load">
    <template v-if="stats && report">
      <div class="wr-tiles">
        <StatTile label="Tổng phiếu" :value="stats.totals.total" />
        <StatTile label="Đang xử lý" :value="stats.totals.active" tone="info" />
        <StatTile label="Hoàn thành" :value="stats.totals.done" tone="ok" :hint="pc(report.totals.done_pct)" />
        <StatTile label="Thất bại" :value="stats.totals.failed" tone="danger" :hint="pc(report.totals.fail_pct)" />
        <StatTile label="Quá hạn" :value="stats.totals.overdue" tone="warn" />
        <StatTile label="TB hoàn thành (giờ)" :value="stats.totals.avg_total_hours ?? '—'" />
      </div>
      <h4>Theo bước</h4>
      <DataTable :columns="STEP_COLS" :rows="stats.steps" row-key="step_id" :clickable="false">
        <template #cell-avg_hours="{ row }">
          <div class="wr-bar-cell">
            <span :class="{ 'wr-bad': isStepSlow(row) }">{{ fmtDur(row.avg_hours) }}</span>
            <div v-if="Number(row.avg_hours) > 0" :class="['wr-bar', { slow: isStepSlow(row) }]"><i :style="{ width: `${(Number(row.avg_hours) / maxHours) * 100}%` }" /></div>
          </div>
        </template>
      </DataTable>
      <h4>Phễu chuyển đổi</h4>
      <DataTable :columns="FUNNEL_COLS" :rows="report.funnel" row-key="step_id" :clickable="false">
        <template #cell-pct_total="{ value }">
          <div class="wr-bar-cell">
            <span>{{ pc(value) || '—' }}</span>
            <div v-if="value !== null && value !== undefined" class="wr-bar"><i :style="{ width: `${Math.min(100, Number(value) || 0)}%` }" /></div>
          </div>
        </template>
        <template #cell-conversion="{ value }">
          <span :class="{ 'wr-bad': value !== null && value !== undefined && Number(value) < 50 }">{{ pc(value) || '—' }}</span>
        </template>
      </DataTable>
      <h4>Theo bước và người xử lý</h4>
      <DataTable :columns="USER_COLS" :rows="report.by_step_user" row-key="_k" :clickable="false">
        <template #cell-avg_hours="{ value }">{{ fmtDur(value) }}</template>
      </DataTable>
      <h4>Lý do thất bại</h4>
      <div v-if="!report.fail_reasons.length" class="faint">Không có phiếu thất bại.</div>
      <div v-for="r in report.fail_reasons" :key="r.reason" class="wr-row">
        <b>{{ r.reason }}</b> — {{ r.count }} phiếu ({{ pc(r.pct) }}) <span class="faint">{{ r.steps.map((s) => `${s.name}: ${s.count}`).join('; ') }}</span>
      </div>
    </template>
  </StateView>
</template>

<script setup>
import { computed, onMounted, ref, watch } from 'vue';
import { NDatePicker, NSelect } from 'naive-ui';
import { workflowApi } from '@/api/workflow';
import { useToastStore } from '@/stores/toast';
import { useUrlQuery } from '@/composables/useUrlQuery';
import BaseButton from '@/components/ui/BaseButton.vue';
import DataTable from '@/components/ui/DataTable.vue';
import FilterBar from '@/components/ui/FilterBar.vue';
import StatTile from '@/components/ui/StatTile.vue';
import StateView from '@/components/shared/StateView.vue';

defineProps({ templates: { type: Array, default: () => [] } });
const toast = useToastStore();
const { getParam } = useUrlQuery();
const tid = ref(Number(getParam('tpl')) || null);
const from = ref(null);
const to = ref(null);
const stats = ref(null);
const report = ref(null);
const loading = ref(false);
const error = ref('');
let seq = 0;

const num = (key, label) => ({ key, label, align: 'right', width: 110 });
const STEP_COLS = [{ key: 'name', label: 'Bước', minWidth: 180 }, num('duration_days', 'Hạn (ngày)'), num('open', 'Đang ở'), num('overdue', 'Quá hạn'), num('failed', 'Thất bại'), num('processed', 'Đã qua'), num('late', 'Trễ hạn'), num('avg_hours', 'TB xử lý')];
const FUNNEL_COLS = [{ key: 'name', label: 'Bước', minWidth: 180 }, num('reached', 'Đã đến'), num('pct_total', '% tổng'), num('conversion', '% chuyển đổi'), num('at_step', 'Đang ở'), num('done_here', 'Hoàn thành'), num('failed_here', 'Thất bại'), num('backs', 'Kéo ngược')];
const USER_COLS = [{ key: 'step_name', label: 'Bước', minWidth: 180 }, { key: 'name', label: 'Người xử lý', minWidth: 160 }, num('n', 'Số lượt'), num('avg_hours', 'TB xử lý'), num('late', 'Trễ hạn')];
const fmtDur = (h) => {
  if (h === null || h === undefined) return '—';
  const n = Number(h);
  if (!Number.isFinite(n)) return '—';
  if (n < 1) return `${Math.round(n * 60)} phút`;
  if (n < 24) return `${n.toFixed(1)} giờ`;
  return `${(n / 24).toFixed(1)} ngày`;
};
const isStepSlow = (row) => row.duration_days && Number(row.avg_hours) > Number(row.duration_days) * 24;
const maxHours = computed(() => Math.max(1, ...(stats.value?.steps || []).map((s) => Number(s.avg_hours) || 0)));

const state = computed(() => (loading.value ? 'loading' : error.value ? 'error' : !stats.value ? 'empty' : 'ready'));
const query = () => ({ from: from.value, to: to.value });
const pc = (v) => (v === null || v === undefined ? '' : `${v}%`);

async function load() {
  const mine = ++seq;
  stats.value = null;
  report.value = null;
  error.value = '';
  if (!tid.value) { loading.value = false; return; }
  loading.value = true;
  try {
    const [s, r] = await Promise.all([workflowApi.stats(tid.value, query()), workflowApi.report(tid.value, query())]);
    if (mine !== seq) return;
    stats.value = s;
    report.value = { ...r, by_step_user: r.by_step_user.map((x) => ({ ...x, _k: `${x.step_id}-${x.user_id}` })) };
  } catch (e) {
    if (mine === seq) error.value = e.message;
  } finally {
    if (mine === seq) loading.value = false;
  }
}
async function dl(fn) {
  try { await fn(); } catch (e) { toast.push(e.message, 'danger'); }
}
watch([tid, from, to], load);
onMounted(load);
</script>

<style scoped>
.wr-tiles { display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)); gap: 12px; margin-bottom: 14px; }
.wr-row { padding: 6px 0; border-bottom: 1px solid var(--border); font-size: 13px; }
.wr-bar-cell { display: flex; flex-direction: column; gap: 3px; }
.wr-bar { height: 5px; background: var(--surface-3); border-radius: 5px; overflow: hidden; }
.wr-bar i { display: block; height: 100%; background: var(--accent); }
.wr-bar.slow i { background: var(--danger); }
.wr-bad { color: var(--danger); font-weight: 700; }
h4 { margin: 18px 0 8px; }
@media (max-width: 1000px) { .wr-tiles { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
</style>
