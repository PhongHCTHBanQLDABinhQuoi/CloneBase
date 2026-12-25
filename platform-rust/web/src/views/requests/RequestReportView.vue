<template>
  
    <PageHeader title="Thống kê đề xuất" subtitle="Tổng hợp số lượng, tỷ lệ duyệt và tuân thủ SLA">
      <template #actions>
        <RouterLink to="/requests"><BaseButton variant="ghost"><AppIcon name="arrowLeft" :size="14" /><span>Đề xuất</span></BaseButton></RouterLink>
        <BaseButton variant="secondary" @click="exportGeneral"><AppIcon name="fileSpreadsheet" :size="14" /><span>Xuất Excel</span></BaseButton>
        <BaseButton variant="secondary" @click="exportSlaBy('approver')">SLA người duyệt</BaseButton>
        <BaseButton variant="ghost" @click="doPrint"><AppIcon name="printer" :size="14" /><span>In</span></BaseButton>
      </template>
    </PageHeader>

    <div class="rp-filters no-print">
      <NDatePicker v-model:formatted-value="filters.from" type="date" value-format="yyyy-MM-dd" format="dd/MM/yyyy" placeholder="Từ ngày" />
      <NDatePicker v-model:formatted-value="filters.to" type="date" value-format="yyyy-MM-dd" format="dd/MM/yyyy" placeholder="Đến ngày" />
      <DeptSelect v-model="filters.department_id" placeholder="Tất cả phòng ban" style="width: 220px" />
      <BaseButton variant="primary" @click="load">Xem báo cáo</BaseButton>
    </div>

    <StateView :state="viewState" :message="errorMsg" @retry="load">
      <div class="rp-tiles">
        <StatTile label="Tổng đã gửi" :value="totals.submitted ?? totals.total ?? 0" />
        <StatTile label="Đang chờ duyệt" :value="totals.pending ?? 0" tone="review" />
        <StatTile label="Tỷ lệ duyệt" :value="`${totals.approve_rate ?? 0}%`" tone="done" />
        <StatTile label="Từ chối / Trả lại" :value="`${totals.rejected ?? 0} / ${totals.returned ?? 0}`" :tone="(totals.rejected || 0) > 0 ? 'danger' : 'warn'" />
      </div>

      <section v-if="statusBars.length" class="rp-card">
        <h3>Phân bố theo trạng thái</h3>
        <div class="rp-bars">
          <div v-for="b in statusBars" :key="b.key" class="rp-bar-row">
            <span class="rp-bar-lbl">{{ b.label }}</span>
            <div class="rp-bar-track"><div class="rp-bar-fill" :style="{ width: b.pct + '%', background: b.color }" /></div>
            <span class="tabular rp-bar-val">{{ b.value }} ({{ b.pct }}%)</span>
          </div>
        </div>
      </section>

      <section class="rp-card">
        <h3>Theo loại đề xuất</h3>
        <DataTable :columns="typeColumns" :rows="byType" :pagination="false" @row-click="openFiltered">
          <template #cell-avg_hours="{ row }">{{ fmtHours(row.avg_hours) }}</template>
          <template #cell-approve_rate="{ row }">{{ row.approve_rate ?? 0 }}%</template>
        </DataTable>
      </section>

      <section v-if="slaGroups.length" class="rp-card">
        <div class="rp-card-head">
          <h3>SLA theo nhóm đề xuất</h3>
          <BaseButton variant="ghost" size="sm" @click="exportSlaBy('group')">Xuất Excel</BaseButton>
        </div>
        <DataTable :columns="slaGroupColumns" :rows="slaGroups" :clickable="false" :pagination="false">
          <template #cell-rate="{ row }">{{ row.rate ?? 0 }}%</template>
          <template #cell-avg_sla="{ row }">{{ fmtHours(row.avg_sla) }}</template>
          <template #cell-avg_reply="{ row }">{{ fmtHours(row.avg_reply) }}</template>
        </DataTable>
      </section>

      <section v-if="slaTypes.length" class="rp-card">
        <h3>SLA theo loại đề xuất</h3>
        <DataTable :columns="slaTypeColumns" :rows="slaTypes" :clickable="false" :pagination="false">
          <template #cell-rate="{ row }">{{ row.rate ?? 0 }}%</template>
          <template #cell-avg_sla="{ row }">{{ fmtHours(row.avg_sla) }}</template>
          <template #cell-avg_reply="{ row }">{{ fmtHours(row.avg_reply) }}</template>
        </DataTable>
      </section>

      <section class="rp-card">
        <div class="rp-card-head">
          <h3>SLA theo người duyệt (Đúng hạn: {{ slaTotals.rate ?? 0 }}%)</h3>
          <BaseButton variant="ghost" size="sm" @click="exportSlaBy('approver')">Xuất Excel</BaseButton>
        </div>
        <DataTable :columns="approverColumns" :rows="slaApprovers" :clickable="false" :pagination="false">
          <template #cell-rate="{ row }">{{ row.rate ?? 0 }}%</template>
          <template #cell-avg_sla="{ row }">{{ fmtHours(row.avg_sla) }}</template>
          <template #cell-avg_reply="{ row }">{{ fmtHours(row.avg_reply) }}</template>
        </DataTable>
      </section>
    </StateView>
  
</template>

<script setup>
import { computed, onMounted, reactive, ref } from 'vue';
import { RouterLink, useRouter } from 'vue-router';
import { NDatePicker } from 'naive-ui';
import { requestsApi } from '@/api/requests';
import { useToastStore } from '@/stores/toast';
import { todayIso, yearStartIso } from '@/utils/format';
import { fmtHours } from './requestsShared';
import PageHeader from '@/components/ui/PageHeader.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import AppIcon from '@/components/ui/AppIcon.vue';
import StatTile from '@/components/ui/StatTile.vue';
import DataTable from '@/components/ui/DataTable.vue';
import StateView from '@/components/shared/StateView.vue';
import DeptSelect from '@/components/shared/DeptSelect.vue';

const router = useRouter();
const toast = useToastStore();

const filters = reactive({ from: yearStartIso(), to: todayIso(), department_id: null });
const loading = ref(true);
const errorMsg = ref('');
const report = ref(null);
const sla = ref(null);

const totals = computed(() => report.value?.totals || {});
const byType = computed(() => report.value?.by_type || []);
const slaTotals = computed(() => sla.value?.totals || {});
const slaGroups = computed(() => sla.value?.by_group || []);
const slaTypes = computed(() => sla.value?.by_type || []);
const slaApprovers = computed(() => sla.value?.by_approver || []);
const statusBars = computed(() => {
  const t = totals.value;
  const sum = Number(t.submitted ?? t.total ?? 0) || 1;
  return [
    { key: 'pending', label: 'Đang chờ', value: Number(t.pending || 0), color: 'var(--warn)' },
    { key: 'approved', label: 'Đã duyệt', value: Number(t.approved || 0), color: 'var(--ok)' },
    { key: 'rejected', label: 'Từ chối', value: Number(t.rejected || 0), color: 'var(--danger)' },
    { key: 'returned', label: 'Trả lại', value: Number(t.returned || 0), color: 'var(--accent)' },
    { key: 'cancelled', label: 'Đã hủy', value: Number(t.cancelled || 0), color: 'var(--ink-faint)' }
  ].filter((x) => x.value > 0).map((x) => ({ ...x, pct: Math.round((x.value / sum) * 100) }));
});
const viewState = computed(() => {
  if (loading.value) return 'loading';
  if (errorMsg.value) return 'error';
  return 'ready';
});

const typeColumns = [
  { key: 'type_name', label: 'Loại đề xuất', minWidth: 200 },
  { key: 'total', label: 'Tổng', align: 'right', width: 80 },
  { key: 'pending', label: 'Chờ', align: 'right', width: 70 },
  { key: 'approved', label: 'Duyệt', align: 'right', width: 75 },
  { key: 'rejected', label: 'Từ chối', align: 'right', width: 80 },
  { key: 'returned', label: 'Trả lại', align: 'right', width: 80 },
  { key: 'approve_rate', label: 'Tỷ lệ duyệt', align: 'right', width: 100 },
  { key: 'avg_hours', label: 'Xử lý TB', align: 'right', width: 100 }
];

const slaGroupColumns = [
  { key: 'group_name', label: 'Nhóm đề xuất', minWidth: 180 },
  { key: 'total', label: 'Lượt', align: 'right', width: 75 },
  { key: 'on_time', label: 'Đúng hạn', align: 'right', width: 90 },
  { key: 'late', label: 'Trễ hạn', align: 'right', width: 85 },
  { key: 'rate', label: 'Tỷ lệ', align: 'right', width: 80 },
  { key: 'avg_sla', label: 'SLA TB', align: 'right', width: 90 },
  { key: 'avg_reply', label: 'Phản hồi TB', align: 'right', width: 105 }
];
const slaTypeColumns = [
  { key: 'type_name', label: 'Loại đề xuất', minWidth: 180 },
  { key: 'total', label: 'Lượt', align: 'right', width: 75 },
  { key: 'on_time', label: 'Đúng hạn', align: 'right', width: 90 },
  { key: 'late', label: 'Trễ hạn', align: 'right', width: 85 },
  { key: 'rate', label: 'Tỷ lệ', align: 'right', width: 80 },
  { key: 'avg_sla', label: 'SLA TB', align: 'right', width: 90 },
  { key: 'avg_reply', label: 'Phản hồi TB', align: 'right', width: 105 }
];
const approverColumns = [
  { key: 'user_name', label: 'Người duyệt', minWidth: 180 },
  { key: 'total', label: 'Lượt', align: 'right', width: 75 },
  { key: 'on_time', label: 'Đúng hạn', align: 'right', width: 90 },
  { key: 'late', label: 'Trễ hạn', align: 'right', width: 85 },
  { key: 'rate', label: 'Tỷ lệ', align: 'right', width: 80 },
  { key: 'delegated', label: 'Ủy quyền', align: 'right', width: 90 },
  { key: 'avg_sla', label: 'SLA TB', align: 'right', width: 90 },
  { key: 'avg_reply', label: 'Phản hồi TB', align: 'right', width: 105 },
  { key: 'pending_overdue', label: 'Đang quá hạn', align: 'right', width: 110 }
];

async function load() {
  loading.value = true;
  errorMsg.value = '';
  try {
    const [r, s] = await Promise.all([
      requestsApi.report({ ...filters }),
      requestsApi.reportSla({ ...filters })
    ]);
    report.value = r;
    sla.value = s;
  } catch (e) {
    errorMsg.value = e.message || 'Không tải được báo cáo thống kê.';
  } finally {
    loading.value = false;
  }
}

function openFiltered(row) {
  if (row?.type_id) router.push({ path: '/requests', query: { type_id: row.type_id, scope: 'all' } });
}

function doPrint() {
  window.print();
}

async function exportGeneral() {
  try { await requestsApi.exportReport({ ...filters }); } catch (e) { toast.push(e.message || 'Lỗi xuất Excel.', 'error'); }
}

async function exportSlaBy(by) {
  try { await requestsApi.exportSla({ ...filters }, by); } catch (e) { toast.push(e.message || 'Lỗi xuất SLA.', 'error'); }
}

onMounted(load);
</script>

<style scoped>
.rp-filters { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; margin-bottom: 16px; }
.rp-tiles { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 12px; margin-bottom: 16px; }
.rp-card { background: var(--surface); border: 1px solid var(--border); border-radius: var(--r-lg); padding: 16px 18px; margin-bottom: 16px; }
.rp-card h3 { margin: 0 0 12px; font-size: 15px; }
.rp-card-head { display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px; }
.rp-card-head h3 { margin: 0; }
.rp-bars { display: flex; flex-direction: column; gap: 8px; }
.rp-bar-row { display: grid; grid-template-columns: 110px minmax(0, 1fr) 90px; gap: 10px; align-items: center; font-size: 13px; }
.rp-bar-lbl { color: var(--ink-soft); }
.rp-bar-track { height: 10px; border-radius: 5px; background: var(--surface-2); overflow: hidden; }
.rp-bar-fill { height: 100%; border-radius: 5px; }
.rp-bar-val { text-align: right; font-weight: 600; }
@media (max-width: 900px) { .rp-tiles { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
@media (max-width: 520px) { .rp-tiles { grid-template-columns: 1fr; } }
@media print { .no-print { display: none !important; } }
</style>
