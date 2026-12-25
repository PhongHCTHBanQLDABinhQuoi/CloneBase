<template>
  <!-- My work -->
  <section v-if="widgetKey === 'my_work'" class="dw-card">
    <div class="dw-head"><h3>{{ title || 'Việc đang chờ tôi' }}</h3></div>
    <div v-if="myWorkError" class="dw-err">{{ myWorkError }}</div>
    <div v-else-if="myWorkPending.length" class="dw-list">
      <RouterLink v-for="(c, i) in myWorkPending" :key="i" :to="normLink(c.link)" class="dw-row">
        <span>{{ c.label }}</span>
        <StatusChip :tone="mapTone(c.tone)">{{ c.value }}</StatusChip>
      </RouterLink>
    </div>
    <div v-else class="faint">Không có việc nào đang chờ bạn xử lý.</div>
  </section>

  <!-- Missing dashboard permission -->
  <section v-else-if="!dash" class="dw-card">
    <div class="dw-head"><h3>{{ title }}</h3></div>
    <div class="faint">{{ dashError || 'Bạn chưa có quyền xem số liệu này.' }}</div>
  </section>

  <!-- KPI tiles -->
  <section v-else-if="widgetKey === 'kpi_tiles'" class="dw-tiles">
    <RouterLink v-for="t in kpiList" :key="t.label" :to="normLink(t.link)" class="dw-tile-link">
      <StatTile :label="t.label" :value="t.value" :tone="t.tone" :hint="t.sub" />
    </RouterLink>
  </section>

  <!-- Tasks by dept -->
  <section v-else-if="widgetKey === 'tasks_by_dept'" class="dw-card">
    <div class="dw-head"><h3>Công việc theo phòng</h3></div>
    <div v-if="tasks?.error" class="dw-err">{{ tasks.error }}</div>
    <div v-else-if="tasks" class="dw-split">
      <DashboardCharts
        type="column"
        title="Công việc theo phòng"
        :categories="taskChartCats"
        :series="taskSeries"
      />
      <DataTable :columns="taskCols" :rows="tasks.rows || []" :clickable="false" :pagination="false" />
    </div>
    <div v-else class="faint">Phân hệ Công việc chưa có dữ liệu.</div>
  </section>

  <!-- 12-week trend -->
  <section v-else-if="widgetKey === 'tasks_trend'" class="dw-card">
    <div class="dw-head"><h3>Xu hướng hoàn thành 12 tuần</h3></div>
    <DashboardCharts
      v-if="tasks?.trend?.length"
      type="line"
      title="Xu hướng hoàn thành 12 tuần"
      :points="trendPoints"
      :series="trendSeries"
    />
    <div v-else class="faint">Chưa có dữ liệu xu hướng.</div>
  </section>

  <!-- Requests -->
  <section v-else-if="widgetKey === 'requests'" class="dw-card">
    <div class="dw-head"><h3>Đề xuất – phê duyệt</h3></div>
    <div v-if="requests?.error" class="dw-err">{{ requests.error }}</div>
    <template v-else-if="requests">
      <div class="dw-mini-tiles">
        <StatTile label="Chờ duyệt" :value="requests.totals?.pending ?? 0" />
        <StatTile label="Quá hạn SLA" :value="requests.totals?.overdue ?? 0" :tone="requests.totals?.overdue ? 'danger' : 'ok'" />
        <StatTile label="Trả lại" :value="requests.totals?.returned ?? 0" tone="warn" />
        <StatTile label="Đã duyệt" :value="requests.totals?.approved ?? 0" tone="ok" />
      </div>
      <div v-if="(requests.oldest || []).length" class="dw-list">
        <RouterLink v-for="x in requests.oldest" :key="x.id" :to="normLink(x.link)" class="dw-row">
          <div style="min-width: 0; flex: 1">
            <div class="dw-t">{{ x.code ? `${x.code} · ` : '' }}{{ x.title }}</div>
            <div class="faint">{{ x.requester_name }} · {{ x.step_name }}</div>
          </div>
          <StatusChip v-if="x.overdue" tone="danger">Quá hạn</StatusChip>
          <StatusChip v-else-if="x.urgent" tone="danger">Khẩn</StatusChip>
        </RouterLink>
      </div>
    </template>
  </section>

  <!-- Workflow -->
  <section v-else-if="widgetKey === 'workflow'" class="dw-card">
    <div class="dw-head"><h3>Phiếu quy trình theo bước</h3></div>
    <div v-if="workflow?.error" class="dw-err">{{ workflow.error }}</div>
    <template v-else-if="workflow">
      <div class="dw-mini-tiles">
        <StatTile label="Đang xử lý" :value="workflow.totals?.active ?? 0" />
        <StatTile label="Quá hạn bước" :value="workflow.totals?.overdue ?? 0" :tone="workflow.totals?.overdue ? 'danger' : 'ok'" />
        <StatTile label="Hoàn thành" :value="workflow.totals?.done ?? 0" tone="ok" />
        <StatTile label="Thất bại" :value="workflow.totals?.failed ?? 0" :tone="workflow.totals?.failed ? 'warn' : 'info'" />
      </div>
      <div v-for="t in workflow.templates || []" :key="t.id || t.name" class="dw-wf">
        <div class="dw-wf-head"><b>{{ t.name }}</b><span class="faint">{{ t.active }} phiếu</span></div>
        <div v-for="s in t.steps || []" :key="s.step_no" class="dw-wf-step">
          <span class="faint">{{ s.step_no }}. {{ s.name }}</span>
          <b class="tabular">{{ s.n }}</b>
        </div>
      </div>
    </template>
  </section>

  <!-- Docs -->
  <section v-else-if="widgetKey === 'docs'" class="dw-card">
    <div class="dw-head"><h3>Văn bản đến quá hạn xử lý</h3></div>
    <div v-if="docs?.error" class="dw-err">{{ docs.error }}</div>
    <template v-else-if="docs">
      <div class="dw-mini-tiles" style="grid-template-columns: repeat(3, 1fr)">
        <StatTile label="Quá hạn" :value="docs.totals?.overdue ?? 0" :tone="docs.totals?.overdue ? 'danger' : 'ok'" />
        <StatTile label="Hạn 3 ngày" :value="docs.totals?.due_soon ?? 0" tone="warn" />
        <StatTile label="Đang xử lý" :value="docs.totals?.open ?? 0" />
      </div>
      <div v-if="(docs.overdue_list || []).length" class="dw-list">
        <RouterLink v-for="x in docs.overdue_list" :key="x.id" :to="normLink(x.link)" class="dw-row">
          <div style="min-width: 0; flex: 1">
            <div class="dw-t">{{ x.number }}/{{ x.year }} · {{ x.summary }}</div>
            <div class="faint">{{ x.issuer }}</div>
          </div>
          <StatusChip tone="danger">Quá {{ x.days_late }}d</StatusChip>
        </RouterLink>
      </div>
    </template>
  </section>

  <!-- Meetings -->
  <section v-else-if="widgetKey === 'meetings'" class="dw-card">
    <div class="dw-head">
      <h3>Lịch họp tuần này</h3>
      <RouterLink v-if="meetings?.link" :to="normLink(meetings.link)" class="dw-link">Mở lịch</RouterLink>
    </div>
    <div v-if="meetings?.error" class="dw-err">{{ meetings.error }}</div>
    <div v-else-if="(meetings?.items || []).length" class="dw-list">
      <RouterLink v-for="x in meetings.items" :key="x.id" :to="normLink(x.link)" class="dw-row">
        <div style="min-width: 0; flex: 1">
          <div class="dw-t">{{ String(x.start_at || '').slice(11, 16) }} · {{ x.title }}</div>
          <div class="faint">{{ fmtDate(x.start_at) }}<template v-if="x.place"> · {{ x.place }}</template></div>
        </div>
      </RouterLink>
    </div>
    <div v-else class="faint">Không có cuộc họp nào trong tuần.</div>
  </section>

  <!-- Timeoff today -->
  <section v-else-if="widgetKey === 'timeoff'" class="dw-card">
    <div class="dw-head">
      <h3>Nghỉ phép / công tác hôm nay</h3>
      <RouterLink v-if="timeoff?.link" :to="normLink(timeoff.link)" class="dw-link">Lịch nghỉ</RouterLink>
    </div>
    <div v-if="timeoff?.error" class="dw-err">{{ timeoff.error }}</div>
    <template v-else-if="timeoff">
      <div style="margin-bottom: 8px">
        <b style="font-size: 22px" class="tabular">{{ timeoff.total ?? 0 }}</b>
        <span class="faint"> / {{ timeoff.headcount ?? 0 }} người vắng mặt</span>
      </div>
      <div v-if="(timeoff.items || []).length" class="dw-list">
        <div v-for="(x, i) in timeoff.items" :key="i" class="dw-row">
          <div>
            <div class="dw-t">{{ x.full_name }}</div>
            <div class="faint">{{ x.department_name }} · {{ x.type_name }}</div>
          </div>
          <StatusChip tone="info">{{ x.part === 'full' ? 'Cả ngày' : x.part === 'morning' ? 'Sáng' : 'Chiều' }}</StatusChip>
        </div>
      </div>
      <div v-else class="faint">Hôm nay không có ai nghỉ phép / công tác.</div>
    </template>
  </section>
</template>

<script setup>
import { computed } from 'vue';
import { RouterLink } from 'vue-router';
import { fmtDate } from '@/utils/format';
import StatTile from '@/components/ui/StatTile.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import DataTable from '@/components/ui/DataTable.vue';
import DashboardCharts from './DashboardCharts.vue';

const props = defineProps({
  widgetKey: { type: String, required: true },
  title: { type: String, default: '' },
  dash: { type: Object, default: null },
  dashError: { type: String, default: '' },
  myWork: { type: Array, default: () => [] },
  myWorkError: { type: String, default: '' }
});

const tasks = computed(() => props.dash?.tasks || null);
const requests = computed(() => props.dash?.requests || null);
const workflow = computed(() => props.dash?.workflow || null);
const docs = computed(() => props.dash?.docs || null);
const meetings = computed(() => props.dash?.meetings || null);
const timeoff = computed(() => props.dash?.timeoff || null);

const myWorkPending = computed(() => (props.myWork || []).filter((c) => Number(String(c.value ?? 0).replace(',', '.')) > 0));

const kpiList = computed(() => {
  const list = [];
  if (tasks.value && !tasks.value.error) {
    list.push({ label: 'Công việc đang mở', value: tasks.value.totals?.open ?? 0, link: tasks.value.links?.open, tone: 'accent', sub: `${tasks.value.totals?.review ?? 0} chờ duyệt` });
    list.push({ label: 'Hoàn thành trong kỳ', value: tasks.value.totals?.done ?? 0, link: tasks.value.links?.done, tone: 'ok', sub: `Đúng hạn ${tasks.value.totals?.on_time_rate ?? 0}%` });
    list.push({ label: 'Công việc quá hạn', value: tasks.value.totals?.overdue ?? 0, link: tasks.value.links?.overdue, tone: tasks.value.totals?.overdue ? 'danger' : 'ok' });
  }
  if (requests.value && !requests.value.error) {
    list.push({ label: 'Đề xuất chờ duyệt', value: requests.value.totals?.pending ?? 0, link: requests.value.links?.pending, tone: 'warn', sub: `${requests.value.totals?.overdue ?? 0} quá SLA` });
  }
  if (workflow.value && !workflow.value.error) {
    list.push({ label: 'Phiếu quy trình đang mở', value: workflow.value.totals?.active ?? 0, link: workflow.value.links?.active, tone: 'info' });
  }
  if (docs.value && !docs.value.error) {
    list.push({ label: 'VB đến quá hạn', value: docs.value.totals?.overdue ?? 0, link: docs.value.links?.overdue, tone: docs.value.totals?.overdue ? 'danger' : 'ok' });
  }
  if (meetings.value && !meetings.value.error) {
    list.push({ label: 'Cuộc họp tuần này', value: meetings.value.total ?? 0, link: meetings.value.link, tone: 'info', sub: `${meetings.value.today ?? 0} hôm nay` });
  }
  if (timeoff.value && !timeoff.value.error) {
    list.push({ label: 'Vắng mặt hôm nay', value: timeoff.value.total ?? 0, link: timeoff.value.link, tone: 'accent', sub: `Trên ${timeoff.value.headcount ?? 0} người` });
  }
  return list;
});

const taskSeries = [
  { name: 'Đang làm', color: '#0369a1', light: '#e0f2fe', style: 'solid' },
  { name: 'Hoàn thành', color: '#047857', light: '#ecfdf5', style: 'outline' },
  { name: 'Quá hạn', color: '#be123c', light: '#fff1f2', style: 'hatch' }
];
const taskChartCats = computed(() =>
  (tasks.value?.rows || []).filter((r) => r.open || r.done || r.overdue).map((r) => ({
    label: r.code || r.name, full: r.name,
    values: [r.open || 0, r.done || 0, r.overdue || 0],
    links: [r.links?.open, r.links?.done, r.links?.overdue]
  }))
);
const taskCols = [
  { key: 'name', label: 'Phòng', minWidth: 160 },
  { key: 'open', label: 'Đang làm', align: 'right', width: 85 },
  { key: 'done', label: 'Xong', align: 'right', width: 70 },
  { key: 'overdue', label: 'Quá hạn', align: 'right', width: 80 }
];
const trendSeries = [
  { name: 'Hoàn thành', color: '#0369a1' },
  { name: 'Đúng hạn', color: '#047857', dash: '5 4' }
];
const trendPoints = computed(() =>
  (tasks.value?.trend || []).map((w) => ({
    label: String(w.from || '').slice(5, 10),
    full: `${fmtDate(w.from)} – ${fmtDate(w.to)}`,
    values: [w.done || 0, w.on_time || 0],
    links: [w.link, w.link]
  }))
);

function normLink(link) {
  if (!link) return '/dashboard';
  const s = String(link).replace(/^#/, '');
  return s.startsWith('/') ? s : `/${s}`;
}
function mapTone(c) {
  if (c === 'red') return 'danger';
  if (c === 'orange') return 'review';
  if (c === 'green') return 'done';
  return 'info';
}
</script>

<style scoped>
.dw-card { background: var(--surface); border: 1px solid var(--border); border-radius: var(--r-lg); padding: 15px 17px; box-shadow: var(--sh-1); }
.dw-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 12px; }
.dw-head h3 { margin: 0; font-size: 14.5px; }
.dw-link { font-size: 12.5px; font-weight: 600; color: var(--accent-strong); }
.dw-tiles { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 12px; }
.dw-tile-link { display: block; }
.dw-mini-tiles { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 8px; margin-bottom: 10px; }
.dw-split { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px; align-items: start; }
.dw-list { display: flex; flex-direction: column; }
.dw-row { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 8px 4px; border-bottom: 1px solid var(--border); font-size: 13px; }
.dw-row:last-child { border-bottom: none; }
.dw-row:hover { background: var(--row-hover); }
.dw-t { font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dw-err { color: var(--danger); font-size: 13px; }
.dw-wf { padding: 8px 0; border-bottom: 1px solid var(--border); }
.dw-wf-head, .dw-wf-step { display: flex; justify-content: space-between; font-size: 12.5px; padding: 2px 0; }
@media (max-width: 1024px) { .dw-split { grid-template-columns: 1fr; } .dw-tiles { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
@media (max-width: 600px) { .dw-tiles, .dw-mini-tiles { grid-template-columns: 1fr; } }
</style>
