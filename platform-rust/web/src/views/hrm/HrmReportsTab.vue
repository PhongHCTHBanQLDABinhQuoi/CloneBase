<template>
  <div>
    <div class="hr-bar">
      <DeptSelect v-model="departmentId" style="width: 220px" @update:model-value="loadAll" />
      <NSelect v-model:value="year" :options="years" style="width: 120px" @update:value="move.load()" />
    </div>

    <StateView :state="summary.state.value" :message="summary.error.value" @retry="summary.load">
      <template v-if="s">
        <h3 class="hr-h">Cơ cấu nhân sự đang làm việc: {{ s.total }} người</h3>
        <div class="hr-grid">
          <HrmBars v-for="[key, label] in GROUPS" :key="key" :title="label" :items="s[key]" />
        </div>
        <HrmCrud title="Hợp đồng sắp hết hạn" :rows="s.contracts_expiring" :cols="CONTRACT_COLS" />
        <HrmCrud style="margin-top: 16px" title="Đến hạn / sắp đến hạn nâng bậc" :rows="(s.upcoming_raises || []).map((r) => ({ ...r, id: r.user_id }))" :cols="RAISE_COLS" />
      </template>
    </StateView>

    <StateView v-if="summary.state.value !== 'forbidden'" :state="move.state.value" :message="move.error.value" @retry="move.load">
      <template v-if="m">
        <h3 class="hr-h">Biến động năm {{ m.year }}</h3>
        <p class="faint">Đầu năm {{ m.totals.open }} · Tuyển {{ m.totals.joined }} · Nghỉ {{ m.totals.left }} · Cuối kỳ {{ m.totals.close }} · Tỷ lệ nghỉ việc {{ m.totals.turnover }}%</p>
        <HrmCrud :rows="m.months.filter((x) => !x.future).map((x) => ({ ...x, id: x.month }))" :cols="MONTH_COLS" :scroll-x="640" />
        <div class="hr-grid" style="margin-top: 14px">
          <HrmBars title="Lý do nghỉ việc" :items="m.by_reason" />
          <HrmBars title="Thâm niên" :items="m.by_seniority" />
          <HrmBars title="Độ tuổi" :items="m.by_age" />
          <HrmBars title="Trình độ" :items="m.by_education" />
        </div>
      </template>
    </StateView>
  </div>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue';
import { NSelect } from 'naive-ui';
import DeptSelect from '@/components/shared/DeptSelect.vue';
import StateView from '@/components/shared/StateView.vue';
import { fmtDate } from '@/utils/format';
import { hrmApi } from '@/api/hrm';
import HrmBars from './HrmBars.vue';
import HrmCrud from './HrmCrud.vue';
import { useLoader } from './hrmShared';

const departmentId = ref(null);
const thisYear = new Date().getFullYear();
const year = ref(thisYear);
const years = Array.from({ length: 6 }, (_, i) => ({ value: thisYear - i, label: String(thisYear - i) }));

const summary = useLoader(() => hrmApi.reports({ department_id: departmentId.value }));
const move = useLoader(() => hrmApi.movement({ department_id: departmentId.value, year: year.value }));
const s = computed(() => summary.data.value);
const m = computed(() => move.data.value);

const GROUPS = [
  ['by_department', 'Theo phòng'], ['by_position', 'Theo chức danh'], ['by_job_position', 'Theo vị trí việc làm'], ['by_gender', 'Giới tính'],
  ['by_age', 'Độ tuổi'], ['by_education', 'Trình độ'], ['by_political', 'Lý luận chính trị'], ['by_staff_type', 'Loại nhân sự']
];
const CONTRACT_COLS = [
  { key: 'full_name', label: 'Nhân sự' }, { key: 'department_name', label: 'Phòng' }, { key: 'contract_type', label: 'Loại' },
  { key: 'end_date', label: 'Hết hạn', type: 'date' }, { key: 'days_left', label: 'Còn (ngày)' }
];
const RAISE_COLS = [
  { key: 'full_name', label: 'Nhân sự' }, { key: 'department_name', label: 'Phòng' }, { key: 'rank_title', label: 'Ngạch' },
  { key: 'next_date', label: 'Ngày dự kiến', format: (r) => `${fmtDate(r.next_date)}${r.overdue ? ' (quá hạn)' : ''}` }, { key: 'basis', label: 'Căn cứ' }
];
const MONTH_COLS = [
  { key: 'label', label: 'Tháng' }, { key: 'open', label: 'Đầu kỳ' }, { key: 'joined', label: 'Tuyển' }, { key: 'left', label: 'Nghỉ' },
  { key: 'close', label: 'Cuối kỳ' }, { key: 'turnover', label: 'Tỷ lệ nghỉ (%)' }
];

function loadAll() { summary.load(); move.load(); }
onMounted(loadAll);
</script>

<style scoped>
.hr-bar { display: flex; gap: 10px; flex-wrap: wrap; margin-bottom: 14px; }
.hr-h { font-size: 15.5px; margin: 14px 0 10px; }
.hr-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); gap: 12px; margin-bottom: 16px; }
</style>
