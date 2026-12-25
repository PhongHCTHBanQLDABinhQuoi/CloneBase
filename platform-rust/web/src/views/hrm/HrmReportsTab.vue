<template>
  <div>
    <div class="hr-bar">
      <DeptSelect v-model="departmentId" style="width: 220px" @update:model-value="loadAll" />
      <NSelect v-model:value="days" :options="DAY_OPTS" placeholder="Hợp đồng: theo cấu hình" style="width: 230px" @update:value="summary.load()" />
      <NSelect v-model:value="year" :options="years" style="width: 120px" @update:value="move.load()" />
      <span class="hr-grow" />
      <BaseButton v-if="canManage" size="sm" variant="ghost" @click="$emit('config')">Cấu hình</BaseButton>
      <BaseButton size="sm" variant="ghost" title="Excel cần máy chủ Node đang chạy" @click="exportMovement"><AppIcon name="download" :size="14" /><span>Biến động (Excel)</span></BaseButton>
      <BaseButton size="sm" variant="secondary" :disabled="!s" @click="openPrint"><AppIcon name="printer" :size="14" /><span>In</span></BaseButton>
    </div>

    <StateView :state="summary.state.value" :message="summary.error.value" @retry="summary.load">
      <template v-if="s">
        <div class="hr-tiles">
          <StatTile label="Nhân sự đang làm việc" :value="s.total" icon="users" />
          <StatTile :label="`Hợp đồng hết hạn trong ${s.days} ngày`" :value="s.contracts_expiring.length" icon="file" tone="warn" />
          <StatTile label="Đến kỳ nâng bậc" :value="s.upcoming_raises.length" icon="userCheck" tone="info" />
          <StatTile label="Nữ" :value="s.by_gender.find((x) => x.label === 'Nữ')?.value ?? 0" icon="users" tone="ok" />
        </div>

        <h3 class="hr-h">Hợp đồng sắp hết hạn, mới hết hạn chưa ký tiếp</h3>
        <HrmCrud :rows="s.contracts_expiring" :cols="CONTRACT_COLS" clickable @row-click="(r) => $emit('open', r.user_id, 'contracts')" />
        <h3 class="hr-h">Đến hạn, sắp đến hạn nâng bậc lương</h3>
        <HrmCrud :rows="raises" :cols="RAISE_COLS" :scroll-x="820" clickable @row-click="(r) => $emit('open', r.user_id, 'salary')" />

        <h3 class="hr-h">Cơ cấu nhân sự đang làm việc: {{ s.total }} người</h3>
        <div class="hr-grid">
          <HrmBars v-for="[key, label] in GROUPS" :key="key" :title="label" :items="s[key]" :total="s.total" />
        </div>
      </template>
    </StateView>

    <StateView v-if="summary.state.value !== 'forbidden'" :state="move.state.value" :message="move.error.value" @retry="move.load">
      <template v-if="m">
        <h3 class="hr-h">Biến động năm {{ m.year }}</h3>
        <div class="hr-tiles">
          <StatTile label="Đầu năm" :value="m.totals.open" icon="users" />
          <StatTile label="Tăng" :value="m.totals.joined" icon="userCheck" tone="ok" />
          <StatTile label="Giảm" :value="m.totals.left" :hint="`Tỷ lệ nghỉ việc ${m.totals.turnover}%`" icon="users" tone="warn" />
          <StatTile label="Hiện có" :value="m.totals.close" icon="users" tone="info" />
        </div>
        <HrmCrud :rows="months" :cols="MONTH_COLS" :scroll-x="640" />
        <details class="hr-detail">
          <summary>Xem chi tiết: giảm theo lý do, người vào làm và nghỉ việc (có họ tên, không đưa vào bản in)</summary>
          <p v-if="!detailMonths.length" class="faint">Trong năm không có người vào làm hay nghỉ việc.</p>
          <HrmCrud v-else :rows="detailMonths" :cols="DETAIL_COLS" :scroll-x="720" />
        </details>
        <div class="hr-grid" style="margin-top: 14px">
          <HrmBars title="Lý do nghỉ việc" :items="m.by_reason" />
          <HrmBars title="Thâm niên" :items="m.by_seniority" />
          <HrmBars title="Độ tuổi" :items="m.by_age" />
          <HrmBars title="Trình độ" :items="m.by_education" />
        </div>
      </template>
    </StateView>

    <PrintSheet :open="printOpen" title="Báo cáo nhân sự" doc-title="BÁO CÁO NHÂN SỰ" :doc-subtitle="`Số liệu lập ngày ${fmtDate(todayIso())}`" @close="printOpen = false">
      <template v-if="s">
        <p>Nhân sự đang làm việc: <b>{{ s.total }}</b> người.</p>
        <template v-for="[key, label] in GROUPS" :key="key">
          <h4>{{ label }}</h4>
          <table class="ps-table">
            <tbody><tr v-for="it in s[key]" :key="it.label"><td>{{ it.label }}</td><td style="width: 80px">{{ it.value }}</td><td style="width: 80px">{{ Math.round((it.value / Math.max(1, s.total)) * 100) }}%</td></tr></tbody>
          </table>
        </template>
        <h4>Hợp đồng sắp hết hạn trong {{ s.days }} ngày</h4>
        <table class="ps-table">
          <thead><tr><th v-for="c in CONTRACT_COLS" :key="c.key">{{ c.label }}</th></tr></thead>
          <tbody><tr v-for="r in s.contracts_expiring" :key="r.id"><td v-for="c in CONTRACT_COLS" :key="c.key">{{ cell(c, r) }}</td></tr></tbody>
        </table>
        <h4>Đến hạn, sắp đến hạn nâng bậc lương</h4>
        <table class="ps-table">
          <thead><tr><th v-for="c in RAISE_COLS" :key="c.key">{{ c.label }}</th></tr></thead>
          <tbody><tr v-for="r in raises" :key="r.id"><td v-for="c in RAISE_COLS" :key="c.key">{{ cell(c, r) }}</td></tr></tbody>
        </table>
        <template v-if="m">
          <h4>Biến động năm {{ m.year }}</h4>
          <table class="ps-table">
            <thead><tr><th v-for="c in MONTH_COLS" :key="c.key">{{ c.label }}</th></tr></thead>
            <tbody><tr v-for="r in months" :key="r.id"><td v-for="c in MONTH_COLS" :key="c.key">{{ r[c.key] }}</td></tr></tbody>
          </table>
        </template>
        <p class="ps-italic">{{ stamp }}</p>
      </template>
    </PrintSheet>
  </div>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue';
import { NSelect } from 'naive-ui';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import StatTile from '@/components/ui/StatTile.vue';
import DeptSelect from '@/components/shared/DeptSelect.vue';
import StateView from '@/components/shared/StateView.vue';
import { PrintSheet } from '@/components/print';
import { useAuthStore } from '@/stores/auth';
import { useToastStore } from '@/stores/toast';
import { fmtDate, todayIso } from '@/utils/format';
import { hrmApi } from '@/api/hrm';
import HrmBars from './HrmBars.vue';
import HrmCrud from './HrmCrud.vue';
import { printStamp, show, useLoader } from './hrmShared';

defineProps({ canManage: { type: Boolean, default: false } });
defineEmits(['open', 'config']);
const auth = useAuthStore();
const toast = useToastStore();

const departmentId = ref(null);
const days = ref(null); // null = theo cấu hình máy chủ
const thisYear = new Date().getFullYear();
const year = ref(thisYear);
const years = Array.from({ length: 6 }, (_, i) => ({ value: thisYear - i, label: String(thisYear - i) }));
const DAY_OPTS = [{ value: null, label: 'Hợp đồng: theo cấu hình' }, ...[30, 60, 90, 180].map((n) => ({ value: n, label: `Hợp đồng hết hạn trong ${n} ngày` }))];

const summary = useLoader(() => hrmApi.reports({ department_id: departmentId.value, days: days.value }));
const move = useLoader(() => hrmApi.movement({ department_id: departmentId.value, year: year.value }));
const s = computed(() => summary.data.value);
const m = computed(() => move.data.value);
const raises = computed(() => (s.value?.upcoming_raises || []).map((r) => ({ ...r, id: r.user_id })));
const months = computed(() => (m.value?.months || []).filter((x) => !x.future).map((x) => ({ ...x, id: x.month })));
const detailMonths = computed(() => months.value.filter((x) => x.joined || x.left));

const GROUPS = [
  ['by_department', 'Theo phòng'], ['by_position', 'Theo chức danh'], ['by_job_position', 'Theo vị trí việc làm'], ['by_gender', 'Giới tính'],
  ['by_age', 'Độ tuổi'], ['by_education', 'Trình độ'], ['by_political', 'Lý luận chính trị'], ['by_staff_type', 'Loại nhân sự']
];
const CONTRACT_COLS = [
  { key: 'full_name', label: 'Nhân sự' }, { key: 'department_name', label: 'Phòng' }, { key: 'contract_type', label: 'Loại' },
  { key: 'end_date', label: 'Hết hạn', type: 'date' },
  { key: 'days_left', label: 'Thời hạn', chip: (r) => ({ label: r.days_left < 0 ? `Đã hết ${-r.days_left} ngày` : `Còn ${r.days_left} ngày`, tone: r.days_left < 0 ? 'todo' : r.days_left <= 30 ? 'danger' : 'review' }) }
];
const RAISE_COLS = [
  { key: 'full_name', label: 'Nhân sự' }, { key: 'department_name', label: 'Phòng' },
  { key: 'rank_title', label: 'Hiện hưởng', format: (r) => [r.rank_title, r.salary_step && `bậc ${r.salary_step}`, r.salary_coef && `hệ số ${r.salary_coef}`].filter(Boolean).join(', ') || '—', sub: (r) => (r.step_date ? `từ ${fmtDate(r.step_date)}` : '') },
  { key: 'next_date', label: 'Ngày dự kiến', type: 'date' },
  { key: 'days_left', label: 'Thời hạn', chip: (r) => (r.overdue ? { label: 'Đã đến hạn', tone: 'danger' } : { label: `Còn ${r.days_left} ngày`, tone: 'review' }) },
  { key: 'basis', label: 'Căn cứ' }
];
const MONTH_COLS = [
  { key: 'label', label: 'Tháng' }, { key: 'open', label: 'Đầu kỳ' }, { key: 'joined', label: 'Tăng' }, { key: 'left', label: 'Giảm' },
  { key: 'close', label: 'Cuối kỳ' }, { key: 'turnover', label: 'Tỷ lệ nghỉ (%)' }
];
const DETAIL_COLS = [
  { key: 'label', label: 'Tháng' },
  { key: 'by_reason', label: 'Giảm theo lý do', format: (r) => Object.entries(r.by_reason || {}).map(([k, v]) => `${k}: ${v}`).join('; ') || '—' },
  { key: 'joined_names', label: 'Người vào làm', format: (r) => r.joined_names?.join(', ') || '—' },
  { key: 'left_names', label: 'Người nghỉ việc', format: (r) => r.left_names?.join(', ') || '—' }
];

const printOpen = ref(false);
const stamp = ref('');
const cell = (c, r) => (c.chip ? c.chip(r).label : c.format ? c.format(r) : show(r[c.key], c.type));
function openPrint() {
  stamp.value = printStamp(auth.user?.full_name || auth.user?.username);
  printOpen.value = true;
}
async function exportMovement() {
  try { await hrmApi.exportMovement({ department_id: departmentId.value, year: year.value }); } catch (e) { toast.push(e.message, 'danger'); }
}
function loadAll() { summary.load(); move.load(); }
onMounted(loadAll);
</script>

<style scoped>
.hr-bar { display: flex; gap: 10px; flex-wrap: wrap; margin-bottom: 14px; align-items: center; }
.hr-grow { flex: 1; }
.hr-tiles { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 12px; margin-bottom: 14px; }
.hr-h { font-size: 15.5px; margin: 14px 0 10px; }
.hr-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); gap: 12px; margin-bottom: 16px; }
.hr-detail { margin-top: 10px; }
.hr-detail summary { cursor: pointer; font-size: 13px; color: var(--ink-soft); margin-bottom: 8px; }
@media (max-width: 900px) { .hr-tiles { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
</style>
