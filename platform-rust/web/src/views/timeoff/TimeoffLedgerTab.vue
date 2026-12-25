<template>
  <div class="tl-card">
    <SubNav v-if="canReport" v-model="view" :tabs="[{ key: 'mine', label: 'Sổ của một người' }, { key: 'report', label: 'Báo cáo biến động' }]" @update:model-value="load" />
    <div class="tl-bar">
      <NSelect v-model:value="year" :options="yearOpts" style="width: 110px" @update:value="load" />
      <UserSelect v-if="view === 'mine' && canReport" v-model="userId" placeholder="Sổ của tôi" style="width: 240px" @update:model-value="load" />
      <DeptSelect v-if="view === 'report'" v-model="deptId" placeholder="Tất cả phòng" style="width: 200px" @update:model-value="load" />
      <NSelect v-model:value="fund" :options="fundOpts" clearable placeholder="Mọi quỹ" style="width: 150px" @update:value="load" />
      <NSelect v-if="view === 'report'" v-model:value="kind" :options="kindOpts" clearable placeholder="Mọi loại biến động" style="width: 240px" @update:value="load" />
      <BaseButton v-if="canReport" variant="secondary" size="sm" @click="exportExcel">Xuất Excel</BaseButton>
    </div>
    <StateView :state="viewState" icon="history" title="Chưa có biến động phép nào" :message="errorMsg" @retry="load">
      <template v-if="view === 'report'">
        <h3>Tổng hợp theo người và quỹ</h3>
        <div class="scroll">
          <table class="tbl tabular">
            <thead><tr><th>Họ tên</th><th>Phòng</th><th>Quỹ</th><th>Cộng</th><th>Trừ</th><th>Thuần</th><th>Số dòng</th></tr></thead>
            <tbody><tr v-for="x in summary" :key="`${x.user_id}-${x.fund}`"><td>{{ x.full_name }}</td><td>{{ x.department_name }}</td><td>{{ x.fund_label }}</td><td>{{ x.plus }}</td><td>{{ x.minus }}</td><td><b>{{ x.net }}</b></td><td>{{ x.count }}</td></tr></tbody>
          </table>
        </div>
        <h3>Chi tiết ({{ total }} dòng<template v-if="total > rows.length">, hiện {{ rows.length }}</template>)</h3>
      </template>
      <DataTable :columns="cols" :rows="rows" :clickable="false" :page-size="50" :scroll-x="1000">
        <template #cell-created_at="{ row }">{{ fmtDateTime(row.created_at) }}</template>
        <template #cell-hours="{ row }">{{ row.hours ?? '—' }}</template>
        <template #cell-note="{ row }">{{ row.note }} <RouterLink v-if="row.request_id" :to="`/timeoff?id=${row.request_id}`">đơn #{{ row.request_id }}</RouterLink></template>
      </DataTable>
    </StateView>
  </div>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue';
import { NSelect } from 'naive-ui';
import { timeoffApi } from '@/api/timeoff';
import { useAuthStore } from '@/stores/auth';
import { useDirectoryStore } from '@/stores/directory';
import { useToastStore } from '@/stores/toast';
import { fmtDateTime } from '@/utils/format';
import BaseButton from '@/components/ui/BaseButton.vue';
import DataTable from '@/components/ui/DataTable.vue';
import SubNav from '@/components/ui/SubNav.vue';
import StateView from '@/components/shared/StateView.vue';
import DeptSelect from '@/components/shared/DeptSelect.vue';
import UserSelect from '@/components/shared/UserSelect.vue';

const auth = useAuthStore();
const dir = useDirectoryStore();
const toast = useToastStore();
// Ẩn nút cho người không có phạm vi; máy chủ vẫn kiểm lại từng yêu cầu.
const canReport = computed(() => auth.hasPerm('timeoff.view_all') || auth.hasPerm('timeoff.manage') || auth.user?.is_admin || dir.managedDeptIds(auth.user?.id).length > 0);
const cy = new Date().getFullYear();
const view = ref('mine');
const year = ref(cy);
const yearOpts = [cy - 1, cy, cy + 1].map((y) => ({ value: y, label: `Năm ${y}` }));
const userId = ref(Number(new URLSearchParams(window.location.search).get('user_id')) || null);
const total = ref(0);
const deptId = ref(null);
const fund = ref(null);
const kind = ref(null);
const funds = ref({});
const kinds = ref({});
const fundOpts = computed(() => Object.entries(funds.value).map(([value, label]) => ({ value, label })));
const kindOpts = computed(() => Object.entries(kinds.value).map(([value, label]) => ({ value, label })));
const rows = ref([]);
const summary = ref([]);
const loading = ref(true);
const errorMsg = ref('');
const cols = computed(() => [
  { key: 'created_at', label: 'Thời điểm', width: 140 },
  ...(view.value === 'report' ? [{ key: 'full_name', label: 'Họ tên', width: 160 }] : []),
  { key: 'fund_label', label: 'Quỹ', width: 110 },
  { key: 'kind_label', label: 'Loại biến động', width: 145 },
  { key: 'days', label: '± Ngày', width: 80, align: 'right' },
  { key: 'hours', label: 'Giờ', width: 70, align: 'right' },
  { key: 'note', label: 'Nội dung', minWidth: 200 },
  { key: 'actor_name', label: 'Người thực hiện', width: 140 }
]);
const viewState = computed(() => (loading.value ? 'loading' : errorMsg.value ? 'error' : !rows.value.length ? 'empty' : 'ready'));
const params = () => (view.value === 'report'
  ? { year: year.value, department_id: deptId.value || undefined, fund: fund.value || undefined, kind: kind.value || undefined }
  : { year: year.value, user_id: userId.value || undefined, fund: fund.value || undefined });

let seq = 0;
async function load() {
  const mine = ++seq;
  loading.value = true; errorMsg.value = '';
  try {
    const r = view.value === 'report' ? await timeoffApi.ledgerReport(params()) : await timeoffApi.ledger(params());
    if (mine !== seq) return;
    rows.value = r?.rows || [];
    total.value = r?.total ?? rows.value.length;
    summary.value = r?.summary || [];
    funds.value = r?.funds || funds.value;
    kinds.value = r?.kinds || kinds.value;
  } catch (e) { if (mine === seq) errorMsg.value = e.message; }
  finally { if (mine === seq) loading.value = false; }
}
// Sổ của một người: máy chủ chỉ xuất được báo cáo chung nên xuất CSV từ đúng các dòng đang xem.
function exportOwn() {
  const q = (v) => `"${String(v ?? '').replace(/^([=+\-@\t\r])(?!\d)/, "'$1").replace(/"/g, '""')}"`;
  const head = cols.value.map((c) => c.label);
  const body = rows.value.map((r) => cols.value.map((c) => (c.key === 'created_at' ? fmtDateTime(r.created_at) : r[c.key])));
  const url = URL.createObjectURL(new Blob(['\uFEFF' + [head, ...body].map((l) => l.map(q).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' }));
  Object.assign(document.createElement('a'), { href: url, download: `so-bien-dong-${year.value}.csv` }).click();
  URL.revokeObjectURL(url);
}
async function exportExcel() {
  if (view.value !== 'report') return exportOwn();
  try { await timeoffApi.exportLedgerReport({ year: year.value, department_id: deptId.value || undefined, fund: fund.value || undefined, kind: view.value === 'report' ? kind.value || undefined : undefined }); }
  catch (e) { toast.push(e.message, 'error'); }
}
onMounted(() => { dir.load(); load(); });
</script>

<style scoped>
.tl-card { background: var(--surface); border: 1px solid var(--border); border-radius: var(--r-lg); padding: 15px 17px; }
.tl-bar { display: flex; gap: 10px; flex-wrap: wrap; align-items: center; margin-bottom: 12px; }
.scroll { overflow: auto; max-height: 40vh; }
.tbl { width: 100%; border-collapse: collapse; font-size: 12.5px; }
.tbl th, .tbl td { padding: 5px 8px; border-bottom: 1px solid var(--border); text-align: left; white-space: nowrap; }
h3 { font-size: 14px; margin: 12px 0 8px; }
</style>
