<template>
  <div class="mt-stack">
    <div class="mt-row">
      <input v-model="f.from" type="date" class="mt-input" aria-label="Từ ngày" />
      <input v-model="f.to" type="date" class="mt-input" aria-label="Đến ngày" />
      <DeptSelect v-model="f.dept_id" class="mt-sel" />
      <NSelect v-model:value="f.kind" :options="optionsOf(meta.kinds)" clearable placeholder="Loại họp" class="mt-sel" />
      <BaseButton size="sm" @click="load">Xem</BaseButton>
      <BaseButton variant="secondary" size="sm" :loading="busy" @click="exportXlsx"><AppIcon name="fileSpreadsheet" :size="14" /><span>Xuất Excel</span></BaseButton>
    </div>

    <StateView :state="state" :message="error" @retry="load">
      <div v-if="d" class="mt-stack">
        <p class="faint">Từ {{ fmtDate(d.from) }} đến {{ fmtDate(d.to) }} · {{ d.scope === 'all' ? 'Toàn cơ quan' : 'Theo phòng' }}</p>
        <div class="mt-tiles">
          <StatTile label="Số cuộc họp" :value="d.meetings" icon="video" />
          <StatTile label="Tổng giờ họp" :value="d.hours" :hint="`Bình quân ${d.avg_hours} giờ/cuộc`" icon="clock" tone="info" />
          <StatTile label="Tỷ lệ tham dự" :value="pct(d.overall_rate)" :hint="`${d.checked_meetings} cuộc đã điểm danh`" icon="userCheck" tone="ok" />
          <StatTile label="Việc sau họp quá hạn" :value="d.tasks.overdue" :hint="`${d.tasks.done}/${d.tasks.total} hoàn thành, ${d.tasks.done_on_time} đúng hạn`" icon="alert" tone="danger" />
        </div>

        <template v-for="t in tables" :key="t.title">
          <h4 class="mt-h">{{ t.title }}</h4>
          <p v-if="!t.rows.length" class="faint">Không có dữ liệu.</p>
          <div v-else class="table-wrap">
            <table class="mt-table">
              <thead><tr><th v-for="c in t.cols" :key="c[0]">{{ c[1] }}</th></tr></thead>
              <tbody>
                <tr v-for="(r, i) in t.rows" :key="i">
                  <td v-for="c in t.cols" :key="c[0]" :class="{ 'mt-num': typeof r[c[0]] === 'number' }">{{ c[2] ? c[2](r[c[0]]) : r[c[0]] ?? '—' }}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </template>
      </div>
    </StateView>
  </div>
</template>

<script setup>
import { computed, onMounted, reactive, ref } from 'vue';
import { NSelect } from 'naive-ui';
import { meetingsApi } from '@/api/meetings';
import { fmtDate, todayIso, yearStartIso } from '@/utils/format';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import StatTile from '@/components/ui/StatTile.vue';
import StateView from '@/components/shared/StateView.vue';
import DeptSelect from '@/components/shared/DeptSelect.vue';
import { optionsOf, useAct } from './util';

defineProps({ meta: { type: Object, required: true } });
const { busy, run } = useAct();

const f = reactive({ from: yearStartIso(), to: todayIso(), dept_id: null, kind: null });
const d = ref(null);
const loading = ref(true);
const error = ref('');
const errorStatus = ref(0);
const state = computed(() => (loading.value ? 'loading' : errorStatus.value === 403 ? 'forbidden' : error.value ? 'error' : 'ready'));
const pct = (v) => (v === null || v === undefined ? '—' : `${v}%`);

const attendCols = [
  ['invited', 'Được mời'], ['checked', 'Đã điểm danh'], ['present', 'Có mặt'], ['late', 'Muộn'],
  ['absent_excused', 'Vắng có lý do'], ['absent_unexcused', 'Vắng không lý do'], ['rate', 'Tỷ lệ', pct]
];
const tables = computed(() => (d.value ? [
  { title: 'Theo loại họp', rows: d.value.by_kind, cols: [['label', 'Loại'], ['count', 'Số cuộc'], ['hours', 'Giờ']] },
  { title: 'Theo tháng', rows: d.value.by_month, cols: [['month', 'Tháng'], ['count', 'Số cuộc'], ['hours', 'Giờ']] },
  { title: 'Theo phòng', rows: d.value.depts, cols: [['department_name', 'Phòng'], ['people', 'Số người'], ...attendCols] },
  { title: 'Theo người', rows: d.value.people, cols: [['full_name', 'Họ và tên'], ['department_name', 'Phòng'], ...attendCols, ['declined', 'Báo vắng']] },
  { title: 'Việc sau họp quá hạn', rows: d.value.tasks.items, cols: [['title', 'Công việc'], ['assignee_name', 'Người thực hiện'], ['due_date', 'Hạn', (v) => fmtDate(v)], ['meeting_title', 'Cuộc họp']] }
] : []));

async function load() {
  loading.value = true;
  error.value = '';
  errorStatus.value = 0;
  try {
    d.value = await meetingsApi.stats({ ...f });
  } catch (e) {
    error.value = e.message;
    errorStatus.value = e.status;
  } finally {
    loading.value = false;
  }
}
function exportXlsx() { run(() => meetingsApi.exportStats({ ...f })); }

onMounted(load);
</script>
