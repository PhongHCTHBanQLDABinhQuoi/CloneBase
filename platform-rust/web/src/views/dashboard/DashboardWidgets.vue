<template>
  <!-- Việc cần tôi xử lý -->
  <section v-if="widgetKey === 'my_work'" class="dw-card">
    <div class="dw-head"><h3>{{ title || 'Việc cần tôi xử lý' }}</h3></div>
    <div v-if="myWorkError" class="dw-err">{{ myWorkError }}</div>
    <div v-else-if="myWorkPending.length" class="dw-list">
      <MaybeLink v-for="(c, i) in myWorkPending" :key="i" :link="c.link" class="dw-row">
        <span>{{ c.label }}</span>
        <StatusChip :tone="mapTone(c.tone)">{{ c.value }}</StatusChip>
      </MaybeLink>
    </div>
    <div v-else class="faint">Không có việc nào đang chờ bạn xử lý.</div>
  </section>

  <!-- Widget máy chủ không còn hỗ trợ -->
  <section v-else-if="!KNOWN.includes(widgetKey)" class="dw-card">
    <div class="faint">Widget không còn hỗ trợ: {{ widgetKey }}</div>
  </section>

  <!-- Không có số liệu (thiếu quyền / lỗi phạm vi) -->
  <section v-else-if="!dash" class="dw-card">
    <div class="dw-head"><h3>{{ title }}</h3></div>
    <div class="faint">{{ dashError || 'Bạn chưa có quyền xem số liệu này.' }}</div>
  </section>

  <!-- Chỉ số tổng hợp -->
  <section v-else-if="widgetKey === 'kpi_tiles'" class="dw-tiles">
    <MaybeLink v-for="t in kpiList" :key="t.label" :link="t.link">
      <StatTile :label="t.label" :value="t.value" :tone="t.tone" :hint="t.hint" />
    </MaybeLink>
  </section>

  <!-- Công việc theo phòng -->
  <section v-else-if="widgetKey === 'tasks_by_dept'" class="dw-card">
    <div class="dw-head"><h3>Công việc theo phòng</h3></div>
    <div v-if="tasks?.error" class="dw-err">{{ tasks.error }}</div>
    <WidgetTasks v-else-if="tasks" :tasks="tasks" />
    <div v-else class="faint">{{ NO_MODULE }}</div>
  </section>

  <!-- Xu hướng 12 tuần -->
  <section v-else-if="widgetKey === 'tasks_trend'" class="dw-card">
    <div class="dw-head">
      <h3>Xu hướng hoàn thành 12 tuần</h3>
      <span v-if="tasks?.trend" class="faint">{{ trendTotal }} việc hoàn thành</span>
    </div>
    <div v-if="tasks?.error" class="dw-err">{{ tasks.error }}</div>
    <template v-else-if="tasks?.trend">
      <DashboardCharts type="line" title="Số công việc hoàn thành và đúng hạn theo tuần" :points="trendPoints" :series="trendSeries" />
      <details class="dw-details">
        <summary>Xem bảng số liệu</summary>
        <table class="dw-table">
          <thead><tr><th>Tuần</th><th>Hoàn thành</th><th>Đúng hạn</th></tr></thead>
          <tbody>
            <tr v-for="w in tasks.trend" :key="w.from">
              <td>{{ fmtDate(w.from) }} – {{ fmtDate(w.to) }}</td>
              <td><MaybeLink tag="span" :link="w.link">{{ w.done }}</MaybeLink></td>
              <td>{{ w.on_time }}</td>
            </tr>
          </tbody>
        </table>
      </details>
      <p class="faint dw-note">Tuần tính từ thứ Hai đến Chủ nhật, tuần cuối là tuần chứa ngày kết thúc của kỳ lọc.</p>
    </template>
    <div v-else class="faint">{{ NO_MODULE }}</div>
  </section>

  <!-- Đề xuất -->
  <section v-else-if="widgetKey === 'requests'" class="dw-card">
    <div class="dw-head"><h3>Đề xuất – phê duyệt</h3></div>
    <div v-if="requests?.error" class="dw-err">{{ requests.error }}</div>
    <template v-else-if="requests">
      <div class="dw-mini-tiles">
        <MaybeLink :link="requests.links?.pending"><StatTile label="Chờ duyệt" :value="requests.totals.pending" /></MaybeLink>
        <MaybeLink :link="requests.links?.overdue"><StatTile label="Quá hạn xử lý (SLA)" :value="requests.totals.overdue" :tone="requests.totals.overdue ? 'danger' : 'ok'" /></MaybeLink>
        <MaybeLink :link="requests.links?.returned"><StatTile label="Trả lại bổ sung" :value="requests.totals.returned" tone="warn" /></MaybeLink>
        <MaybeLink :link="requests.links?.approved"><StatTile label="Đã duyệt (gửi trong kỳ)" :value="requests.totals.approved" tone="ok" :hint="`${requests.totals.submitted} gửi, ${requests.totals.rejected} từ chối`" /></MaybeLink>
      </div>
      <template v-if="requests.by_type?.length">
        <h4 class="dw-sub">Chờ duyệt theo loại đề xuất</h4>
        <MaybeLink v-for="x in requests.by_type" :key="x.type_id ?? x.name" :link="x.link" class="dw-bar-row">
          <span class="dw-ell" :title="x.name">{{ x.name }}</span>
          <span class="dw-bar"><span :style="{ width: barWidth(x.n, maxType) }" /></span>
          <b class="tabular">{{ x.n }}</b>
        </MaybeLink>
      </template>
      <h4 class="dw-sub">Chờ duyệt lâu nhất</h4>
      <div v-if="requests.oldest?.length" class="dw-list">
        <MaybeLink v-for="x in requests.oldest" :key="x.id" :link="x.link" class="dw-row">
          <div class="dw-grow">
            <div class="dw-t">{{ x.code ? `${x.code} · ` : '' }}{{ x.title }}</div>
            <div class="faint">{{ join(x.requester_name, x.type_name, x.step_name && `bước: ${x.step_name}`, x.activated_at && `từ ${fmtDateTime(x.activated_at)}`) }}</div>
          </div>
          <StatusChip v-if="x.overdue" tone="danger">Quá hạn</StatusChip>
          <StatusChip v-else-if="x.urgent" tone="danger">Khẩn</StatusChip>
        </MaybeLink>
      </div>
      <div v-else class="faint">Không có đề xuất chờ duyệt để hiển thị.</div>
    </template>
    <div v-else class="faint">{{ NO_MODULE }}</div>
  </section>

  <!-- Quy trình -->
  <section v-else-if="widgetKey === 'workflow'" class="dw-card">
    <div class="dw-head"><h3>Phiếu quy trình theo bước</h3></div>
    <div v-if="workflow?.error" class="dw-err">{{ workflow.error }}</div>
    <template v-else-if="workflow">
      <div class="dw-mini-tiles">
        <MaybeLink :link="workflow.links?.active"><StatTile label="Đang xử lý" :value="workflow.totals.active" /></MaybeLink>
        <MaybeLink :link="workflow.links?.overdue"><StatTile label="Quá hạn bước" :value="workflow.totals.overdue" :tone="workflow.totals.overdue ? 'danger' : 'ok'" /></MaybeLink>
        <MaybeLink :link="workflow.links?.done"><StatTile label="Hoàn thành trong kỳ" :value="workflow.totals.done" tone="ok" /></MaybeLink>
        <StatTile label="Thất bại trong kỳ" :value="workflow.totals.failed" :tone="workflow.totals.failed ? 'warn' : 'info'" />
      </div>
      <div v-for="t in workflow.templates" :key="t.id" class="dw-wf">
        <div class="dw-wf-head">
          <MaybeLink tag="span" :link="t.link"><b>{{ t.name }}</b></MaybeLink>
          <span class="faint">{{ t.active }} phiếu</span>
          <StatusChip v-if="t.overdue" tone="danger">{{ t.overdue }} quá hạn</StatusChip>
        </div>
        <div v-for="(s, i) in t.steps" :key="s.id ?? `x${i}`" class="dw-bar-row">
          <span class="dw-ell" :title="s.name">{{ s.step_no ? `${s.step_no}. ` : '' }}{{ s.name }}</span>
          <span class="dw-bar" :class="{ late: s.overdue }"><span :style="{ width: barWidth(s.n, maxStep) }" /></span>
          <span class="tabular"><b>{{ s.n }}</b><span v-if="s.overdue" class="dw-late"> ({{ s.overdue }} trễ)</span></span>
        </div>
      </div>
      <p v-if="workflow.templates?.length" class="faint dw-note">Thanh màu đỏ: bước có phiếu quá hạn (số trong ngoặc).</p>
      <div v-else class="faint">Không có phiếu đang xử lý.</div>
    </template>
    <div v-else class="faint">{{ NO_MODULE }}</div>
  </section>

  <!-- Văn bản đến -->
  <section v-else-if="widgetKey === 'docs'" class="dw-card">
    <div class="dw-head"><h3>Văn bản đến quá hạn xử lý</h3></div>
    <div v-if="docs?.error" class="dw-err">{{ docs.error }}</div>
    <template v-else-if="docs">
      <div class="dw-mini-tiles three">
        <MaybeLink :link="docs.links?.overdue"><StatTile label="Quá hạn xử lý" :value="docs.totals.overdue" :tone="docs.totals.overdue ? 'danger' : 'ok'" /></MaybeLink>
        <StatTile label="Đến hạn trong 3 ngày" :value="docs.totals.due_soon" tone="warn" />
        <MaybeLink :link="docs.links?.open"><StatTile label="Đang xử lý" :value="docs.totals.open" :hint="`${docs.totals.received} văn bản đến trong kỳ`" /></MaybeLink>
      </div>
      <div v-if="docs.overdue_list?.length" class="dw-list">
        <MaybeLink v-for="x in docs.overdue_list" :key="x.id" :link="x.link" class="dw-row">
          <div class="dw-grow">
            <div class="dw-t">{{ x.number }}/{{ x.year }} · {{ x.summary }}</div>
            <div class="faint">{{ join(x.symbol, x.issuer, x.main_dept_name, x.main_user_name) }}</div>
          </div>
          <StatusChip tone="danger">Quá {{ x.days_late }} ngày</StatusChip>
        </MaybeLink>
      </div>
      <div v-else class="faint">Không có văn bản quá hạn để hiển thị.</div>
    </template>
    <div v-else class="faint">{{ NO_MODULE }}</div>
  </section>

  <!-- Lịch họp -->
  <section v-else-if="widgetKey === 'meetings'" class="dw-card">
    <div class="dw-head">
      <h3>Lịch họp tuần này</h3>
      <span v-if="meetings?.from" class="faint">{{ fmtDate(meetings.from) }} – {{ fmtDate(meetings.to) }}</span>
      <RouterLink v-if="meetings?.link" :to="appLink(meetings.link)" class="dw-link">Lịch tuần</RouterLink>
    </div>
    <div v-if="meetings?.error" class="dw-err">{{ meetings.error }}</div>
    <template v-else-if="meetings">
      <div class="dw-days">
        <span v-for="d in meetings.days" :key="d.date" class="dw-day" :class="{ today: d.date === today }" :title="`${d.n} cuộc họp`">
          {{ dayShort(d.date) }} {{ dm(d.date) }}: {{ d.n }}
        </span>
      </div>
      <template v-for="d in meetingDays" :key="d.date">
        <h4 class="dw-sub">{{ dayLong(d.date) }}, {{ fmtDate(d.date) }}<template v-if="d.date === today"> (hôm nay)</template></h4>
        <div class="dw-list" :class="{ past: d.date < today }">
          <MaybeLink v-for="x in d.items" :key="x.id" :link="x.link" class="dw-row">
            <div class="dw-grow">
              <div class="dw-t">{{ hm(x.start_at) }}<template v-if="x.end_at">–{{ hm(x.end_at) }}</template> · {{ x.title }}</div>
              <div class="faint">{{ join(x.place, x.chair && `chủ trì: ${x.chair}`) }}</div>
            </div>
          </MaybeLink>
        </div>
      </template>
      <div v-if="!meetingDays.length" class="faint">Không có cuộc họp nào trong tuần.</div>
    </template>
    <div v-else class="faint">{{ NO_MODULE }}</div>
  </section>

  <!-- Nghỉ phép -->
  <section v-else-if="widgetKey === 'timeoff'" class="dw-card">
    <div class="dw-head">
      <h3>Nghỉ phép, công tác hôm nay</h3>
      <span v-if="timeoff?.date" class="faint">{{ fmtDate(timeoff.date) }}</span>
      <RouterLink v-if="timeoff?.link" :to="appLink(timeoff.link)" class="dw-link">Lịch nghỉ</RouterLink>
    </div>
    <div v-if="timeoff?.error" class="dw-err">{{ timeoff.error }}</div>
    <template v-else-if="timeoff">
      <div class="dw-absent">
        <span><b class="tabular">{{ timeoff.total }}</b><span class="faint"> / {{ timeoff.headcount }} người vắng mặt</span></span>
        <RouterLink v-if="timeoff.pending" to="/timeoff" class="dw-link">{{ timeoff.pending }} đơn chờ duyệt</RouterLink>
      </div>
      <div v-if="timeoff.items?.length" class="dw-list">
        <div v-for="(x, i) in timeoff.items" :key="i" class="dw-row">
          <div class="dw-grow">
            <div class="dw-t">{{ x.full_name }}</div>
            <div class="faint">{{ join(x.department_name, x.type_name, dateSpan(x)) }}</div>
          </div>
          <StatusChip tone="info">{{ PART_LABELS[x.part] || x.part }}</StatusChip>
        </div>
      </div>
      <div v-else class="faint">Hôm nay không có ai nghỉ phép, công tác.</div>
    </template>
    <div v-else class="faint">{{ NO_MODULE }}</div>
  </section>
</template>

<script setup>
import { computed } from 'vue';
import { RouterLink } from 'vue-router';
import { fmtDate, fmtDateTime, todayIso, PART_LABELS, WEEKDAYS_VI } from '@/utils/format';
import StatTile from '@/components/ui/StatTile.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import DashboardCharts from './DashboardCharts.vue';
import WidgetTasks from './WidgetTasks.vue';
import MaybeLink from './MaybeLink.vue';
import { appLink } from './boardUtils';

const props = defineProps({
  widgetKey: { type: String, required: true },
  title: { type: String, default: '' },
  dash: { type: Object, default: null },
  dashError: { type: String, default: '' },
  myWork: { type: Array, default: () => [] },
  myWorkError: { type: String, default: '' }
});

const KNOWN = ['kpi_tiles', 'tasks_by_dept', 'tasks_trend', 'requests', 'workflow', 'docs', 'meetings', 'timeoff'];
const NO_MODULE = 'Phân hệ chưa được cài đặt hoặc chưa có dữ liệu.';
const DAY_LONG = ['Chủ nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'];

const tasks = computed(() => props.dash?.tasks || null);
const requests = computed(() => props.dash?.requests || null);
const workflow = computed(() => props.dash?.workflow || null);
const docs = computed(() => props.dash?.docs || null);
const meetings = computed(() => props.dash?.meetings || null);
const timeoff = computed(() => props.dash?.timeoff || null);
const today = todayIso();

const myWorkPending = computed(() => (props.myWork || []).filter((c) => Number(String(c.value ?? 0).replace(',', '.')) > 0));

// Phân hệ trả `null` hoặc `{error}` thì thẻ ghi "—" kèm lý do, không bao giờ in số 0 giả.
const kpiList = computed(() => {
  const list = [];
  const add = (section, name, build) => {
    if (section && !section.error) list.push(...build(section));
    else list.push({ label: name, value: '—', tone: 'info', hint: section?.error || NO_MODULE });
  };
  add(tasks.value, 'Công việc', (s) => [
    { label: 'Công việc đang thực hiện', value: s.totals.open, link: s.links?.open, tone: 'accent', hint: `${s.totals.review} chờ duyệt` },
    { label: 'Hoàn thành trong kỳ', value: s.totals.done, link: s.links?.done, tone: 'ok', hint: `Đúng hạn ${s.totals.on_time_rate === null ? '—' : `${String(s.totals.on_time_rate).replace('.', ',')}%`}` },
    { label: 'Công việc quá hạn', value: s.totals.overdue, link: s.links?.overdue, tone: s.totals.overdue ? 'danger' : 'ok' }
  ]);
  add(requests.value, 'Đề xuất chờ duyệt', (s) => [
    { label: 'Đề xuất chờ duyệt', value: s.totals.pending, link: s.links?.pending, tone: 'warn', hint: `${s.totals.overdue} quá hạn SLA` }
  ]);
  add(workflow.value, 'Phiếu quy trình đang xử lý', (s) => [
    { label: 'Phiếu quy trình đang xử lý', value: s.totals.active, link: s.links?.active, tone: 'info', hint: `${s.totals.overdue} quá hạn bước` }
  ]);
  add(docs.value, 'Văn bản đến quá hạn', (s) => [
    { label: 'Văn bản đến quá hạn', value: s.totals.overdue, link: s.links?.overdue, tone: s.totals.overdue ? 'danger' : 'ok', hint: `${s.totals.open} đang xử lý` }
  ]);
  add(meetings.value, 'Cuộc họp tuần này', (s) => [
    { label: 'Cuộc họp tuần này', value: s.total, link: s.link, tone: 'info', hint: `${s.today} hôm nay` }
  ]);
  add(timeoff.value, 'Vắng mặt hôm nay', (s) => [
    { label: 'Vắng mặt hôm nay', value: s.total, link: s.link, tone: 'accent', hint: `Trên ${s.headcount} người` }
  ]);
  return list;
});

const trendSeries = [
  { name: 'Hoàn thành', color: '#0369a1' },
  { name: 'Đúng hạn', color: '#047857', dash: '5 4' }
];
const trendTotal = computed(() => (tasks.value?.trend || []).reduce((a, w) => a + (w.done || 0), 0));
const trendPoints = computed(() =>
  (tasks.value?.trend || []).map((w) => ({
    label: dm(w.from),
    full: `${fmtDate(w.from)} – ${fmtDate(w.to)}`,
    values: [w.done || 0, w.on_time || 0],
    links: [w.link, w.link]
  }))
);

const maxType = computed(() => Math.max(1, ...(requests.value?.by_type || []).map((x) => x.n)));
const maxStep = computed(() => Math.max(1, ...(workflow.value?.templates || []).flatMap((t) => t.steps.map((s) => s.n))));
const barWidth = (n, max) => `${Math.round((n / max) * 100)}%`;

const meetingDays = computed(() =>
  (meetings.value?.days || [])
    .map((d) => ({ date: d.date, items: (meetings.value.items || []).filter((x) => String(x.start_at).startsWith(d.date)) }))
    .filter((d) => d.items.length)
);
const weekday = (iso) => new Date(`${iso}T00:00:00`).getDay();
const dayShort = (iso) => WEEKDAYS_VI[weekday(iso)];
const dayLong = (iso) => DAY_LONG[weekday(iso)];
function dm(iso) { return `${String(iso).slice(8, 10)}/${String(iso).slice(5, 7)}`; }
const hm = (s) => String(s || '').slice(11, 16);
const dateSpan = (x) => (x.from_date === x.to_date ? fmtDate(x.from_date) : `${fmtDate(x.from_date)} – ${fmtDate(x.to_date)}`);
const join = (...parts) => parts.filter(Boolean).join(' · ');

function mapTone(c) {
  if (c === 'red') return 'danger';
  if (c === 'orange') return 'review';
  if (c === 'green') return 'done';
  return 'info';
}
</script>

<style scoped>
.dw-card { background: var(--surface); border: 1px solid var(--border); border-radius: var(--r-lg); padding: 15px 17px; box-shadow: var(--sh-1); min-width: 0; }
.dw-head { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 8px; margin-bottom: 12px; }
.dw-head h3 { margin: 0; font-size: 14.5px; }
.dw-link { font-size: 12.5px; font-weight: 600; color: var(--accent-strong); }
.dw-tiles { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 12px; }
.dw-mini-tiles { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; margin-bottom: 10px; }
.dw-mini-tiles.three { grid-template-columns: repeat(3, minmax(0, 1fr)); }
.dw-list { display: flex; flex-direction: column; }
.dw-list.past { opacity: 0.6; }
.dw-row { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 8px 4px; border-bottom: 1px solid var(--border); font-size: 13px; }
.dw-row:last-child { border-bottom: none; }
a.dw-row:hover, a.dw-bar-row:hover { background: var(--row-hover); }
.dw-grow { min-width: 0; flex: 1; }
.dw-t { font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dw-err { color: var(--danger); font-size: 13px; }
.dw-sub { margin: 12px 0 6px; font-size: 12.5px; }
.dw-note { font-size: 12px; margin: 8px 0 0; }
.dw-bar-row { display: grid; grid-template-columns: minmax(0, 2fr) minmax(0, 3fr) auto; gap: 10px; align-items: center; padding: 3px 0; font-size: 12.5px; }
.dw-ell { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dw-bar { height: 9px; border-radius: var(--r-pill); background: var(--surface-3); overflow: hidden; }
.dw-bar > span { display: block; height: 100%; background: var(--accent); }
.dw-bar.late > span { background: var(--danger); }
.dw-late { color: var(--danger); }
.dw-wf { padding: 8px 0; border-bottom: 1px solid var(--border); }
.dw-wf-head { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; font-size: 13px; margin-bottom: 4px; }
.dw-details { margin-top: 10px; font-size: 12.5px; }
.dw-details summary { cursor: pointer; }
.dw-table { width: 100%; border-collapse: collapse; margin-top: 6px; }
.dw-table th, .dw-table td { padding: 5px 6px; border-bottom: 1px solid var(--border); text-align: right; }
.dw-table th:first-child, .dw-table td:first-child { text-align: left; }
.dw-days { display: flex; flex-wrap: wrap; gap: 6px; }
.dw-day { padding: 3px 9px; border-radius: var(--r-pill); border: 1px solid var(--border); font-size: 12px; color: var(--ink-soft); }
.dw-day.today { background: var(--accent); border-color: var(--accent); color: #fff; font-weight: 700; }
.dw-absent { display: flex; align-items: baseline; justify-content: space-between; flex-wrap: wrap; gap: 10px; margin-bottom: 8px; }
.dw-absent b { font-size: 22px; }
@media (max-width: 1024px) { .dw-tiles { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
@media (max-width: 600px) { .dw-tiles, .dw-mini-tiles, .dw-mini-tiles.three { grid-template-columns: 1fr; } }
</style>
