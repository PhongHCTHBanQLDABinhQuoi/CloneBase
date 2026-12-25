<template>
  <div class="wt-split">
    <div>
      <DashboardCharts
        v-if="cats.length"
        type="column"
        title="Công việc theo phòng: đang thực hiện, hoàn thành trong kỳ, quá hạn"
        :categories="cats"
        :series="series"
      />
      <div v-else class="faint">Chưa có công việc trong phạm vi xem.</div>
    </div>
    <div>
      <div class="wt-wrap">
        <table class="wt-table">
          <thead>
            <tr>
              <th>Phòng</th>
              <th>Đang thực hiện</th>
              <th>Hoàn thành trong kỳ</th>
              <th>Đúng hạn</th>
              <th>Tỷ lệ đúng hạn</th>
              <th>Quá hạn</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="r in rows" :key="r.id ?? 'none'">
              <td><span v-if="isChild(r)" class="faint">— </span>{{ r.name }}</td>
              <td><MaybeLink tag="span" :link="r.links?.open">{{ r.open }}</MaybeLink></td>
              <td><MaybeLink tag="span" :link="r.links?.done">{{ r.done }}</MaybeLink></td>
              <td>{{ r.on_time }}</td>
              <td>{{ pct(r.on_time_rate) }}</td>
              <td :class="{ 'wt-bad': r.overdue }"><MaybeLink tag="span" :link="r.links?.overdue">{{ r.overdue }}</MaybeLink></td>
            </tr>
          </tbody>
          <tfoot v-if="tasks.totals">
            <tr>
              <td>Cộng</td>
              <td><MaybeLink tag="span" :link="tasks.links?.open">{{ tasks.totals.open }}</MaybeLink></td>
              <td><MaybeLink tag="span" :link="tasks.links?.done">{{ tasks.totals.done }}</MaybeLink></td>
              <td>{{ tasks.totals.on_time }}</td>
              <td>{{ pct(tasks.totals.on_time_rate) }}</td>
              <td :class="{ 'wt-bad': tasks.totals.overdue }"><MaybeLink tag="span" :link="tasks.links?.overdue">{{ tasks.totals.overdue }}</MaybeLink></td>
            </tr>
          </tfoot>
        </table>
      </div>
      <p class="faint wt-note">
        Đang thực hiện, quá hạn: số liệu tại thời điểm xem (quá hạn = chưa thực hiện hoặc đang thực hiện, đã qua hạn).
        Hoàn thành, đúng hạn: tính theo ngày hoàn thành trong kỳ; tỷ lệ đúng hạn trên số việc có hạn.
        Chỉ tính công việc chính (không tính việc con), theo phòng của công việc.
      </p>
    </div>
  </div>
</template>

<script setup>
import { computed } from 'vue';
import DashboardCharts from './DashboardCharts.vue';
import MaybeLink from './MaybeLink.vue';

const props = defineProps({ tasks: { type: Object, required: true } });

const series = [
  { name: 'Đang thực hiện', color: '#0369a1', light: '#e0f2fe', style: 'solid' },
  { name: 'Hoàn thành trong kỳ', color: '#047857', light: '#ecfdf5', style: 'outline' },
  { name: 'Quá hạn', color: '#be123c', light: '#fff1f2', style: 'hatch' }
];
const rows = computed(() => props.tasks.rows || []);
const ids = computed(() => new Set(rows.value.map((r) => r.id)));
const isChild = (r) => !!r.parent_id && ids.value.has(r.parent_id);
const pct = (v) => (v === null || v === undefined ? '—' : `${String(v).replace('.', ',')}%`);
const cats = computed(() =>
  rows.value.filter((r) => r.open || r.done || r.overdue).map((r) => ({
    label: r.code || r.name,
    full: r.name,
    values: [r.open || 0, r.done || 0, r.overdue || 0],
    links: [r.links?.open, r.links?.done, r.links?.overdue]
  }))
);
</script>

<style scoped>
.wt-split { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px; align-items: start; }
.wt-wrap { overflow: auto; max-height: 420px; }
.wt-table { width: 100%; border-collapse: collapse; font-size: 12.5px; }
.wt-table th, .wt-table td { padding: 7px 8px; border-bottom: 1px solid var(--border); text-align: right; font-variant-numeric: tabular-nums; vertical-align: bottom; }
.wt-table th { color: var(--ink-soft); font-weight: 600; }
.wt-table th:first-child, .wt-table td:first-child { text-align: left; min-width: 180px; }
.wt-table tfoot td { font-weight: 700; }
.wt-table a { text-decoration: underline; text-underline-offset: 2px; }
.wt-bad { color: var(--danger); font-weight: 700; }
.wt-note { font-size: 12px; margin: 8px 0 0; }
@media (max-width: 1100px) { .wt-split { grid-template-columns: 1fr; } }
@media print { .wt-split { grid-template-columns: 1fr; } .wt-wrap { max-height: none; overflow: visible; } }
</style>
