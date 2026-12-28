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

        <p v-if="!d.has_tasks" class="faint">Chưa có phân hệ Công việc nên không tổng hợp được việc sau họp.</p>
        <dl v-else class="mt-card mt-kv">
          <dt>Việc sau họp</dt><dd>{{ d.tasks.total }} việc</dd>
          <dt>Đã hoàn thành</dt><dd>{{ d.tasks.done }} (đúng hạn {{ d.tasks.done_on_time }})</dd>
          <dt>Đang thực hiện</dt><dd>{{ d.tasks.open }}</dd>
          <dt>Quá hạn</dt><dd :class="{ 'st-bad': d.tasks.overdue > 0 }">{{ d.tasks.overdue }}</dd>
        </dl>

        <template v-for="t in tables" :key="t.title">
          <div class="mt-between">
            <h4 class="mt-h">{{ t.title }}</h4>
            <input v-if="t.key === 'people'" v-model="personQ" type="search" class="mt-input" placeholder="Tìm họ tên..." aria-label="Tìm họ tên trong bảng thống kê" style="width: 220px" />
          </div>
          <p v-if="!t.rows.length" class="faint">Không có dữ liệu.</p>
          <div v-else class="table-wrap">
            <table class="mt-table">
              <thead><tr><th v-for="c in t.cols" :key="c[0]">{{ c[1] }}</th></tr></thead>
              <tbody>
                <tr v-for="(r, i) in t.rows" :key="i">
                  <td v-for="c in t.cols" :key="c[0]" :class="{ 'mt-num': typeof r[c[0]] === 'number', 'st-bad': c[0] === 'absent_unexcused' && r[c[0]] > 0 }">
                    <RouterLink v-if="t.key === 'tasks' && c[0] === 'title' && r.id" :to="`/tasks/${r.id}`" class="mt-link">{{ r[c[0]] }}</RouterLink>
                    <div v-else-if="t.key === 'kind' && c[0] === 'count'">
                      <div>{{ r[c[0]] }}</div>
                      <div class="st-bar"><i :style="{ width: `${maxKindCount ? Math.round((r[c[0]] / maxKindCount) * 100) : 0}%` }" /></div>
                    </div>
                    <template v-else>{{ c[2] ? c[2](r[c[0]]) : r[c[0]] ?? '—' }}</template>
                  </td>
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
import { RouterLink } from 'vue-router';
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
const personQ = ref('');
const norm = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const maxKindCount = computed(() => Math.max(0, ...(d.value?.by_kind || []).map((x) => Number(x.count) || 0)));
const state = computed(() => (loading.value ? 'loading' : errorStatus.value === 403 ? 'forbidden' : error.value ? 'error' : 'ready'));
const pct = (v) => (v === null || v === undefined ? '—' : `${v}%`);

const attendCols = [
  ['invited', 'Được mời'], ['checked', 'Đã điểm danh'], ['present', 'Có mặt'], ['late', 'Muộn'],
  ['absent_excused', 'Vắng có lý do'], ['absent_unexcused', 'Vắng không lý do'], ['rate', 'Tỷ lệ', pct]
];
const tables = computed(() => {
  if (!d.value) return [];
  const pq = norm(personQ.value.trim());
  const people = pq ? (d.value.people || []).filter((p) => norm(p.full_name).includes(pq)) : (d.value.people || []);
  return [
    { key: 'kind', title: 'Theo loại họp', rows: d.value.by_kind, cols: [['label', 'Loại'], ['count', 'Số cuộc'], ['hours', 'Giờ']] },
    { key: 'month', title: 'Theo tháng', rows: d.value.by_month, cols: [['month', 'Tháng'], ['count', 'Số cuộc'], ['hours', 'Giờ']] },
    { key: 'depts', title: 'Theo phòng', rows: d.value.depts, cols: [['department_name', 'Phòng'], ['people', 'Số người'], ...attendCols] },
    { key: 'people', title: 'Theo người', rows: people, cols: [['full_name', 'Họ và tên'], ['department_name', 'Phòng'], ...attendCols, ['declined', 'Báo vắng']] },
    { key: 'tasks', title: '10 việc quá hạn gần nhất', rows: d.value.tasks.items.slice(0, 10), cols: [['title', 'Công việc'], ['assignee_name', 'Người thực hiện'], ['due_date', 'Hạn', (v) => fmtDate(v)], ['meeting_title', 'Cuộc họp']] }
  ];
});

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

<style scoped>
.st-bar { height: 5px; background: var(--surface-3); border-radius: 5px; overflow: hidden; margin-top: 3px; min-width: 60px; }
.st-bar i { display: block; height: 100%; background: var(--accent); }
.st-bad { color: var(--danger); font-weight: 700; }
</style>
