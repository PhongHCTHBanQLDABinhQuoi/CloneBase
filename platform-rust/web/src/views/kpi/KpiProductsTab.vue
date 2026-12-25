<template>
  <div>
    <div class="kpi-bar">
      <BaseButton :variant="sub === 'sheets' ? 'accent' : 'secondary'" size="sm" @click="setSub('sheets')">Bảng quy đổi theo quý</BaseButton>
      <BaseButton :variant="sub === 'catalog' ? 'accent' : 'secondary'" size="sm" @click="setSub('catalog')">Danh mục sản phẩm chuẩn</BaseButton>
    </div>
    <KpiCatalog v-if="sub === 'catalog'" />
    <template v-else>
      <div class="kpi-bar">
        <input v-model.number="year" type="number" min="2020" max="2100" aria-label="Năm" class="kpi-score" @change="load()" />
        <select v-model.number="quarter" aria-label="Quý" @change="load()"><option v-for="q in 4" :key="q" :value="q">Quý {{ q }}</option></select>
        <DeptSelect v-model="dept" class="kpi-select" @update:model-value="load()" />
        <input v-model="q" type="search" placeholder="Tìm theo tên..." aria-label="Tìm theo tên" />
        <span class="kpi-spacer" />
        <template v-if="data">
          <BaseButton variant="secondary" size="sm" :loading="busy" @click="run(() => kpiApi.exportSheets(query()))">Xuất tổng hợp</BaseButton>
          <UserSelect v-if="meta.perms.manage || data.can.manager" v-model="forUser" class="kpi-select" placeholder="Lập hộ cho..." />
          <BaseButton v-if="forUser" size="sm" :loading="busy" @click="create(forUser)">Lập bảng hộ</BaseButton>
          <BaseButton v-if="data.mine" size="sm" @click="go({ tab: 'products', id: data.mine })">Bảng của tôi</BaseButton>
          <BaseButton v-else size="sm" :loading="busy" @click="create()">Lập bảng của tôi</BaseButton>
        </template>
      </div>
      <StateView :state="view.state" :message="view.message" title="" @retry="load">
        <DataTable :columns="cols" :rows="shownRows" :scroll-x="1250" @row-click="(r) => go({ tab: 'products', id: r.id })">
          <template #cell-full_name="{ row }"><b>{{ row.full_name }}</b><div class="faint">{{ row.department_name }}</div></template>
          <template #cell-status="{ row }"><StatusChip :tone="SHEET_TONES[row.status]">{{ data.statuses[row.status] }}</StatusChip></template>
          <template #cell-A="{ row }">{{ num(row.A) }}</template>
          <template #cell-B="{ row }">{{ num(row.B) }}</template>
          <template #cell-bonus="{ row }">{{ num(row.bonus) }}</template>
          <template #cell-kpi="{ row }">{{ num(row.kpi) }}</template>
          <template #cell-total="{ row }">{{ num(row.total) }}</template>
          <template #cell-rank="{ row }">{{ rankLabel(row.rank) }}</template>
        </DataTable>
      </StateView>
    </template>
  </div>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue';
import { normText } from '@/utils/format';
import BaseButton from '@/components/ui/BaseButton.vue';
import DataTable from '@/components/ui/DataTable.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import StateView from '@/components/shared/StateView.vue';
import DeptSelect from '@/components/shared/DeptSelect.vue';
import UserSelect from '@/components/shared/UserSelect.vue';
import KpiCatalog from './KpiCatalog.vue';
import { kpiApi } from '@/api/kpi';
import { useUrlQuery } from '@/composables/useUrlQuery';
import { SHEET_TONES, num, rankLabel, thisQuarter, thisYear, useKpiNav, useLoad, useRun } from './kpiShared';

defineProps({ meta: { type: Object, required: true } });
const go = useKpiNav();
const { busy, run } = useRun();
const { getParam, setQuery } = useUrlQuery();
const sub = ref(getParam('sub') === 'catalog' ? 'catalog' : 'sheets');
const year = ref(thisYear());
const quarter = ref(thisQuarter());
const dept = ref(null);
const forUser = ref(null);
const q = ref('');
const query = () => ({ year: year.value, quarter: quarter.value, dept_id: dept.value });
const { data, view, load } = useLoad(() => kpiApi.sheets(query()), { isEmpty: (r) => !r?.rows?.length });
const shownRows = computed(() => (data.value?.rows || []).filter((r) => normText(r.full_name || '').includes(normText(q.value.trim()))));
const cols = [
  { key: 'full_name', label: 'Họ và tên', minWidth: 190 },
  { key: 'status', label: 'Trạng thái', width: 180 },
  { key: 'n', label: 'Số việc', width: 90, align: 'right' },
  { key: 'A', label: 'A', width: 80, align: 'right' },
  { key: 'B', label: 'B', width: 80, align: 'right' },
  { key: 'kpi', label: 'KPI', width: 80, align: 'right' },
  { key: 'bonus', label: 'Thưởng', width: 90, align: 'right' },
  { key: 'total', label: 'Tổng điểm', width: 100, align: 'right' },
  { key: 'exceedCount', label: 'Vượt yêu cầu', width: 110, align: 'right' },
  { key: 'rank', label: 'Mức tham khảo', width: 180 }
];
function setSub(k) { sub.value = k; setQuery({ sub: k === 'sheets' ? '' : k }); if (k === 'sheets') load(); }
async function create(userId) {
  let res;
  if (await run(async () => { res = await kpiApi.createSheet({ year: year.value, quarter: quarter.value, user_id: userId }); })) go({ tab: 'products', id: res.id });
}
onMounted(() => { if (sub.value === 'sheets') load(); });
</script>
