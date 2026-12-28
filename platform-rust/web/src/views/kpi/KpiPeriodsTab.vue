<template>
  <div>
    <div class="kpi-bar">
      <select v-model="kind" aria-label="Loại kỳ"><option value="">Tất cả loại kỳ</option><option value="month">Kỳ tháng</option><option value="quarter">Kỳ quý</option></select>
      <select v-model="year" aria-label="Năm"><option value="">Tất cả năm</option><option v-for="y in years" :key="y" :value="y">{{ y }}</option></select>
      <span class="kpi-spacer" />
      <BaseButton v-if="meta.perms.manage" @click="openForm">Mở kỳ đánh giá</BaseButton>
    </div>
    <StateView :state="view.state" :message="view.message" title="" icon="calendar" @retry="load">
      <DataTable :columns="cols" :rows="rows" :scroll-x="1150" @row-click="open">
        <template #cell-status="{ row }"><StatusChip :tone="row.status === 'open' ? 'doing' : 'cancelled'">{{ row.status === 'open' ? 'Đang mở' : 'Đã khóa' }}</StatusChip></template>
        <template #cell-kind="{ row }">{{ row.kind === 'quarter' ? 'Quý' : 'Tháng' }}</template>
        <template #cell-range="{ row }">{{ fmtDate(row.from_date) }} – {{ fmtDate(row.to_date) }}</template>
        <template #cell-peer="{ row }">{{ row.peer_enabled ? 'Có' : '—' }}</template>
        <template #cell-deadline="{ row }">{{ fmtDate(row.deadline) }}</template>
        <template #cell-progress="{ row }">
          <span v-if="row.kind === 'month'" class="tabular">{{ row.n_approved }}/{{ row.total }} đã duyệt · {{ row.n_review }} đang xử lý · {{ row.n_draft }} chưa nộp</span>
          <span v-else class="faint">Tổng hợp quý</span>
        </template>
      </DataTable>
    </StateView>

    <BaseModal :open="formOpen" title="Mở kỳ đánh giá" @close="formOpen = false">
      <div class="kpi-form">
        <label>Loại kỳ<select v-model="form.kind"><option value="month">Tháng</option><option value="quarter">Quý</option></select></label>
        <label>Năm<input v-model.number="form.year" type="number" min="2020" max="2100" /></label>
        <label v-if="form.kind === 'month'">Tháng<select v-model.number="form.month"><option v-for="m in 12" :key="m" :value="m">Tháng {{ m }}</option></select></label>
        <label v-else>Quý<select v-model.number="form.quarter"><option v-for="q in 4" :key="q" :value="q">Quý {{ q }}</option></select></label>
        <label>Hạn nộp<input v-model="form.deadline" type="date" /></label>
        <p class="kpi-wide faint">Để trống hạn nộp: 3 ngày làm việc sau khi hết tháng, hoặc ngày 21 tháng cuối quý.</p>
        <label v-if="form.kind === 'month'" class="kpi-check"><input v-model="form.peer_enabled" type="checkbox" /> Lấy ý kiến đồng nghiệp</label>
        <label class="kpi-wide">Ghi chú<textarea v-model="form.note" rows="3" maxlength="2000" /></label>
      </div>
      <template #footer>
        <BaseButton variant="secondary" @click="formOpen = false">Hủy</BaseButton>
        <BaseButton :loading="busy" @click="submit">Mở kỳ</BaseButton>
      </template>
    </BaseModal>
  </div>
</template>

<script setup>
import { computed, onMounted, reactive, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import DataTable from '@/components/ui/DataTable.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import StateView from '@/components/shared/StateView.vue';
import { kpiApi } from '@/api/kpi';
import { fmtDate } from '@/utils/format';
import { thisQuarter, thisYear, useKpiNav, useLoad, useRun } from './kpiShared';

const props = defineProps({ meta: { type: Object, required: true } });
const go = useKpiNav();
const { busy, run, toast } = useRun();
const route = useRoute();
const router = useRouter();
const { data, view, load } = useLoad(() => kpiApi.periods(), { isEmpty: (r) => !r?.length });
const kind = ref('');
const year = ref('');
const years = computed(() => [...new Set((data.value || []).map((p) => p.year))]);
const rows = computed(() => (data.value || []).filter((p) => (!kind.value || p.kind === kind.value) && (!year.value || p.year === year.value)));
const cols = [
  { key: 'name', label: 'Kỳ đánh giá', minWidth: 170 },
  { key: 'kind', label: 'Loại', width: 80 },
  { key: 'range', label: 'Thời gian', width: 190, sortable: false },
  { key: 'status', label: 'Trạng thái', width: 120 },
  { key: 'deadline', label: 'Hạn nộp', width: 120 },
  { key: 'total', label: 'Số phiếu', width: 90, align: 'right' },
  { key: 'progress', label: 'Tiến độ', minWidth: 280, sortable: false },
  { key: 'peer', label: 'Đồng nghiệp', width: 110 }
];
const formOpen = ref(false);
const form = reactive({ kind: 'month', year: thisYear(), month: new Date().getMonth() + 1, quarter: thisQuarter(), deadline: '', peer_enabled: false, note: '' });

function open(p) {
  if (p.kind === 'quarter') go({ tab: 'quarter', year: p.year, quarter: p.quarter });
  else go({ tab: 'periods', id: p.id });
}
function openForm() { formOpen.value = true; }
async function submit() {
  const month = form.kind === 'month';
  let res;
  const ok = await run(async () => { res = await kpiApi.createPeriod({
    kind: form.kind, year: form.year, month: month ? form.month : undefined, quarter: month ? undefined : form.quarter,
    deadline: form.deadline || undefined, peer_enabled: month && form.peer_enabled, note: form.note || undefined
  }); });
  if (ok) { toast.push(`Đã mở kỳ và tạo ${res?.created ?? 0} phiếu đánh giá.`, 'ok'); formOpen.value = false; load(); }
}
onMounted(() => { load(); if (route.query.new === '1' && props.meta.perms.manage) { openForm(); router.replace({ query: { ...route.query, new: undefined } }); } });
</script>
