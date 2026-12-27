<template>
  <div class="gt-wrap">
    <div class="gt-bar">
      <div class="gt-zoom">
        <BaseButton v-for="z in zooms" :key="z.key" :variant="zoom === z.key ? 'primary' : 'secondary'" size="sm" @click="zoom = z.key">
          {{ z.label }}
        </BaseButton>
      </div>
      <NSelect v-model:value="groupBy" :options="groupOpts" size="small" style="width: 155px" aria-label="Nhóm Gantt theo" />
      <BaseButton variant="secondary" size="sm" @click="scrollToday">Hôm nay</BaseButton>
      <BaseButton variant="ghost" size="sm" @click="$emit('export')">
        <AppIcon name="fileSpreadsheet" :size="14" />
        <span>Xuất Gantt Excel</span>
      </BaseButton>
    </div>

    <div v-if="!tasks.length" class="faint" style="padding: 20px; text-align: center">Không có công việc nào để hiển thị Gantt.</div>
    <div v-else class="gt-scroll" ref="scrollRef">
      <div class="gt-canvas" :style="{ width: `${LABEL_W + totalDays * dayPx}px` }">
        <!-- 2-tier Header row -->
        <div class="gt-head">
          <div class="gt-sticky gt-head-lbl">Công việc</div>
          <div class="gt-timeline-wrap" :style="{ width: `${totalDays * dayPx}px` }">
            <div class="gt-timeline-months">
              <div v-for="mg in monthGroups" :key="mg.key" class="gt-month-cell" :style="{ width: `${mg.days * dayPx}px` }">
                {{ mg.label }}
              </div>
            </div>
            <div class="gt-timeline-head">
              <div
                v-for="d in dayTicks"
                :key="d.iso"
                :class="['gt-tick', { weekend: d.weekend, today: d.iso === today }]"
                :style="{ width: `${dayPx}px` }"
              >
                <span v-if="zoom === 'week' || d.showLbl">{{ d.label }}</span>
              </div>
            </div>
          </div>
        </div>

        <!-- Milestone diamonds row -->
        <div v-if="milestones.length" class="gt-row gt-ms-row">
          <div class="gt-sticky gt-row-lbl faint">Mốc dự án ({{ milestones.length }})</div>
          <div class="gt-track" :style="{ width: `${totalDays * dayPx}px` }">
            <button
              v-for="m in milestones"
              :key="m.id"
              type="button"
              class="gt-diamond"
              :class="{ done: m.status === 'done', overdue: msOverdue(m) }"
              :style="{ left: `${dayOffset(m.date) * dayPx}px` }"
              :title="`${m.name} (${fmtDate(m.date)})${m.project_name ? ' · ' + m.project_name : ''}`"
              :aria-label="`Mốc ${m.name}`"
              @click.stop="openMilestone(m)"
            />
          </div>
        </div>

        <!-- Task rows + SVG dependency overlay -->
        <div class="gt-body">
          <svg
            v-if="depPaths.length"
            class="gt-deps-svg"
            :width="totalDays * dayPx"
            :height="flatRows.length * ROW_H"
            :style="{ left: `${LABEL_W}px` }"
          >
            <defs>
              <marker id="gt-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                <path d="M 0 1 L 10 5 L 0 9 z" fill="var(--ink-faint)" />
              </marker>
              <marker id="gt-arrow-bad" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                <path d="M 0 1 L 10 5 L 0 9 z" fill="var(--danger)" />
              </marker>
            </defs>
            <path
              v-for="p in depPaths"
              :key="p.id"
              :d="p.d"
              :class="['gt-dep-path', { bad: p.violated }]"
              :marker-end="p.violated ? 'url(#gt-arrow-bad)' : 'url(#gt-arrow)'"
            >
              <title>{{ p.title }}</title>
            </path>
          </svg>
          <template v-for="item in flatRows" :key="item.key">
            <div v-if="item.kind === 'group'" class="gt-row gt-grp-row">
              <div class="gt-sticky gt-grp-lbl">{{ item.label }} ({{ item.count }})</div>
              <div class="gt-track gt-grp-track" :style="{ width: `${totalDays * dayPx}px` }" />
            </div>
            <div v-else class="gt-row" tabindex="0" role="button" :aria-label="`Mở công việc ${item.task.title}`" @click="$emit('open', item.task)" @keydown.enter.prevent="$emit('open', item.task)">
              <div class="gt-sticky gt-row-lbl">
                <div class="gt-t-name">{{ item.task.title }}</div>
                <div class="faint gt-t-sub">{{ item.task.code }} · {{ item.task.assignee_name || '—' }}</div>
              </div>
              <div class="gt-track" :style="{ width: `${totalDays * dayPx}px` }">
                <div class="gt-today-line" :style="{ left: `${todayOffset * dayPx}px` }" />
                <div
                  v-if="barOf(item.task)"
                  :class="['gt-bar-item', item.task.status, { overdue: item.task.overdue, nodue: !item.task.due_date }]"
                  :style="{ left: `${barOf(item.task).left}px`, width: `${barOf(item.task).width}px` }"
                  :title="`${item.task.title}: ${item.task.progress || 0}%`"
                >
                  <div class="gt-bar-fill" :style="{ width: `${Math.min(100, Number(item.task.progress) || 0)}%` }" />
                  <span class="gt-bar-txt">{{ item.task.progress || 0 }}%</span>
                </div>
              </div>
            </div>
          </template>
        </div>
      </div>
    </div>

    <div class="gt-legend">
      <span class="gt-lg"><i class="sw info" />Đang làm / chờ</span>
      <span class="gt-lg"><i class="sw done" />Hoàn thành</span>
      <span class="gt-lg"><i class="sw overdue" />Quá hạn</span>
      <span class="gt-lg"><i class="sw nodue" />Không thời hạn</span>
      <span class="gt-lg"><i class="sw dm" />Mốc dự án</span>
      <span class="gt-lg"><i class="sw line" />Phụ thuộc</span>
      <span class="gt-lg"><i class="sw line-bad" />Vi phạm phụ thuộc</span>
    </div>

    <BaseModal :open="!!activeMs" :title="activeMs?.can_manage ? 'Chỉnh sửa mốc dự án' : 'Chi tiết mốc dự án'" width="420px" @close="activeMs = null">
      <template v-if="activeMs">
        <div class="field-group"><label>Tên mốc</label><NInput v-model:value="msEdit.name" :disabled="!activeMs.can_manage" /></div>
        <div class="field-row">
          <div class="field-group"><label>Ngày mốc</label><NDatePicker v-model:formatted-value="msEdit.date" type="date" value-format="yyyy-MM-dd" format="dd/MM/yyyy" :disabled="!activeMs.can_manage" style="width: 100%" /></div>
          <div class="field-group"><label>Trạng thái</label><NSelect v-model:value="msEdit.status" :options="msStatusOpts" :disabled="!activeMs.can_manage" /></div>
        </div>
        <div v-if="activeMs.project_name" class="faint">Dự án: {{ activeMs.project_name }}</div>
      </template>
      <template #footer>
        <BaseButton v-if="activeMs?.can_manage" variant="danger" size="sm" @click="deleteMs">Xóa mốc</BaseButton>
        <BaseButton variant="ghost" @click="activeMs = null">Đóng</BaseButton>
        <BaseButton v-if="activeMs?.can_manage" variant="primary" :disabled="!msEdit.name.trim() || !msEdit.date" @click="saveMs">Lưu</BaseButton>
      </template>
    </BaseModal>
  </div>
</template>

<script setup>
import { computed, reactive, ref, watch } from 'vue';
import { NDatePicker, NInput, NSelect } from 'naive-ui';
import { tasksApi } from '@/api/tasks';
import { useToastStore } from '@/stores/toast';
import { fmtDate, pad2, todayIso } from '@/utils/format';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import AppIcon from '@/components/ui/AppIcon.vue';

const props = defineProps({
  tasks: { type: Array, default: () => [] },
  milestones: { type: Array, default: () => [] },
  projectId: { type: [Number, String], default: null },
  deps: { type: Array, default: null }
});

const emit = defineEmits(['open', 'export', 'milestone-changed']);
const toast = useToastStore();

const LABEL_W = 240;
const ROW_H = 45; // đúng bằng chiều cao .gt-row (kể cả viền) để đường phụ thuộc không lệch
const loadedDeps = ref([]);
const zoom = ref('month');
const groupBy = ref('');
const scrollRef = ref(null);
const today = todayIso();
const activeMs = ref(null);
const msEdit = reactive({ name: '', date: null, status: 'pending' });
const msStatusOpts = [
  { value: 'pending', label: 'Chưa đạt' },
  { value: 'done', label: 'Đã đạt' },
  { value: 'cancelled', label: 'Đã hủy' }
];
const groupOpts = [
  { value: '', label: 'Không nhóm' },
  { value: 'project', label: 'Nhóm theo dự án' },
  { value: 'assignee', label: 'Nhóm theo chủ trì' }
];

const zooms = [
  { key: 'week', label: 'Tuần', px: 36 },
  { key: 'month', label: 'Tháng', px: 18 },
  { key: 'quarter', label: 'Quý', px: 8 }
];

const dayPx = computed(() => zooms.find((z) => z.key === zoom.value)?.px || 18);

const rangeStart = computed(() => {
  const dates = [];
  for (const t of props.tasks) {
    if (t.start_date) dates.push(new Date(String(t.start_date).slice(0, 10)));
    if (t.due_date) dates.push(new Date(String(t.due_date).slice(0, 10)));
  }
  for (const m of props.milestones) {
    if (m.date) dates.push(new Date(String(m.date).slice(0, 10)));
  }
  if (!dates.length) {
    const d = new Date();
    return new Date(d.getFullYear(), d.getMonth(), d.getDate() - 7);
  }
  const min = Math.min(...dates.map((x) => x.getTime()));
  const d = new Date(min);
  d.setDate(d.getDate() - 5);
  return d;
});

const totalDays = computed(() => {
  let maxMs = rangeStart.value.getTime() + 45 * 86400000;
  for (const t of props.tasks) {
    if (t.due_date) maxMs = Math.max(maxMs, new Date(String(t.due_date).slice(0, 10)).getTime() + 10 * 86400000);
  }
  for (const m of props.milestones) {
    if (m.date) maxMs = Math.max(maxMs, new Date(String(m.date).slice(0, 10)).getTime() + 10 * 86400000);
  }
  return Math.max(30, Math.min(240, Math.ceil((maxMs - rangeStart.value.getTime()) / 86400000)));
});

function dayOffset(val) {
  if (!val) return 0;
  const d = new Date(String(val).slice(0, 10));
  return Math.floor((d.getTime() - rangeStart.value.getTime()) / 86400000);
}

// Chi tiết dự án trả mốc thô (chỉ `date`, `status`); chỉ tuyến /api/tasks/milestones mới kèm cờ `overdue`.
function msOverdue(m) {
  if (typeof m.overdue === 'boolean') return m.overdue;
  return m.status === 'pending' && Boolean(m.date) && String(m.date).slice(0, 10) < today;
}

const todayOffset = computed(() => dayOffset(today));

const dayTicks = computed(() => {
  const arr = [];
  for (let i = 0; i < totalDays.value; i++) {
    const d = new Date(rangeStart.value.getTime() + i * 86400000);
    const iso = `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
    const dow = d.getDay();
    arr.push({
      iso,
      weekend: dow === 0 || dow === 6,
      showLbl: d.getDate() === 1 || d.getDate() === 15 || (zoom.value === 'month' && dow === 1),
      label: zoom.value === 'week' ? `${d.getDate()}` : (d.getDate() === 1 ? '1' : String(d.getDate()))
    });
  }
  return arr;
});

const monthGroups = computed(() => {
  const groups = [];
  for (let i = 0; i < totalDays.value; i++) {
    const d = new Date(rangeStart.value.getTime() + i * 86400000);
    const key = `${d.getFullYear()}-${pad2(d.getMonth() + 1)}`;
    const last = groups[groups.length - 1];
    if (last && last.key === key) last.days++;
    else groups.push({ key, label: `Tháng ${d.getMonth() + 1}/${d.getFullYear()}`, days: 1 });
  }
  return groups;
});

const flatRows = computed(() => {
  if (!groupBy.value) return props.tasks.map((t) => ({ kind: 'task', key: `t-${t.id}`, task: t }));
  const map = new Map();
  for (const t of props.tasks) {
    const k = groupBy.value === 'project' ? (t.project_name || 'Không thuộc dự án') : (t.assignee_name || 'Chưa có người chủ trì');
    if (!map.has(k)) map.set(k, []);
    map.get(k).push(t);
  }
  const out = [];
  for (const [label, list] of [...map.entries()].sort((a, b) => a[0].localeCompare(b[0], 'vi'))) {
    out.push({ kind: 'group', key: `g-${label}`, label, count: list.length });
    for (const t of list) out.push({ kind: 'task', key: `t-${t.id}`, task: t });
  }
  return out;
});

function barOf(t) {
  if (!t.start_date && !t.due_date) return null;
  const s = t.start_date ? dayOffset(t.start_date) : dayOffset(t.due_date) - 2;
  const e = t.due_date ? dayOffset(t.due_date) : s + 3;
  const left = Math.max(0, s * dayPx.value);
  const width = Math.max(dayPx.value, (e - s + 1) * dayPx.value);
  return { left, width };
}

function scrollToday() {
  if (!scrollRef.value) return;
  scrollRef.value.scrollLeft = Math.max(0, todayOffset.value * dayPx.value - 180);
}

const activeDeps = computed(() => (Array.isArray(props.deps) ? props.deps : loadedDeps.value));

async function fetchDeps() {
  if (Array.isArray(props.deps)) return;
  if (!props.tasks.length && !props.projectId) { loadedDeps.value = []; return; }
  try {
    const query = props.projectId
      ? { project_id: props.projectId }
      : { ids: props.tasks.map((t) => t.id).join(',') };
    const r = await tasksApi.deps(query);
    loadedDeps.value = Array.isArray(r) ? r : (r?.items || []);
  } catch {
    loadedDeps.value = [];
  }
}

watch(() => [props.projectId, props.tasks.map((t) => t.id).join(',')], fetchDeps, { immediate: true });

function isoDay(val) {
  if (!val) return null;
  const d = new Date(String(val).slice(0, 10));
  return Number.isNaN(d.getTime()) ? null : d.getTime();
}

function isDepViolated(dep, pred, succ) {
  const lagMs = (Number(dep.lag_days) || 0) * 86400000;
  const pS = isoDay(pred.start_date) ?? isoDay(pred.due_date);
  const pE = isoDay(pred.due_date) ?? pS;
  const sS = isoDay(succ.start_date) ?? isoDay(succ.due_date);
  const sE = isoDay(succ.due_date) ?? sS;
  if (pS === null || pE === null || sS === null || sE === null) return false;
  const type = String(dep.type || 'FS').toUpperCase();
  if (type === 'FS') return sS < pE + lagMs;
  if (type === 'SS') return sS < pS + lagMs;
  if (type === 'FF') return sE < pE + lagMs;
  if (type === 'SF') return sE < pS + lagMs;
  return false;
}

function openMilestone(m) {
  activeMs.value = m;
  msEdit.name = m.name || '';
  msEdit.date = m.date ? String(m.date).slice(0, 10) : null;
  msEdit.status = m.status || 'pending';
}

async function saveMs() {
  if (!activeMs.value) return;
  try {
    await tasksApi.updateMilestone(activeMs.value.id, { name: msEdit.name.trim(), date: msEdit.date, status: msEdit.status });
    toast.push('Đã cập nhật mốc dự án.', 'success');
    activeMs.value = null;
    emit('milestone-changed');
  } catch (e) { toast.push(e.message || 'Không cập nhật được mốc.', 'error'); }
}

async function deleteMs() {
  if (!activeMs.value) return;
  try {
    await tasksApi.deleteMilestone(activeMs.value.id);
    toast.push('Đã xóa mốc dự án.', 'success');
    activeMs.value = null;
    emit('milestone-changed');
  } catch (e) { toast.push(e.message || 'Không xóa được mốc.', 'error'); }
}

const depPaths = computed(() => {
  const idxMap = new Map();
  flatRows.value.forEach((item, i) => {
    if (item.kind === 'task') idxMap.set(Number(item.task.id), { task: item.task, idx: i });
  });
  const out = [];
  for (const dep of activeDeps.value) {
    const pInfo = idxMap.get(Number(dep.predecessor_id));
    const sInfo = idxMap.get(Number(dep.successor_id));
    if (!pInfo || !sInfo) continue;
    const pBar = barOf(pInfo.task);
    const sBar = barOf(sInfo.task);
    if (!pBar || !sBar) continue;
    const type = String(dep.type || 'FS').toUpperCase();
    const x1 = type === 'SS' || type === 'SF' ? pBar.left : pBar.left + pBar.width;
    const x2 = type === 'FF' || type === 'SF' ? sBar.left + sBar.width : sBar.left;
    const y1 = pInfo.idx * ROW_H + ROW_H / 2;
    const y2 = sInfo.idx * ROW_H + ROW_H / 2;
    const dir1 = type === 'SS' || type === 'SF' ? -12 : 12;
    const dir2 = type === 'FF' || type === 'SF' ? 12 : -12;
    const midY = y1 < y2 ? y1 + ROW_H / 2 : y1 - ROW_H / 2;
    const d = `M ${x1} ${y1} L ${x1 + dir1} ${y1} L ${x1 + dir1} ${midY} L ${x2 + dir2} ${midY} L ${x2 + dir2} ${y2} L ${x2} ${y2}`;
    const violated = isDepViolated(dep, pInfo.task, sInfo.task);
    const lag = Number(dep.lag_days) || 0;
    const title = `${dep.predecessor_code || pInfo.task.code} → ${dep.successor_code || sInfo.task.code} (${type}${lag ? ` ${lag > 0 ? '+' : ''}${lag} ngày` : ''})${violated ? ' — VI PHẠM RÀNG BUỘC' : ''}`;
    out.push({ id: dep.id || `${dep.predecessor_id}-${dep.successor_id}-${type}`, d, violated, title });
  }
  return out;
});
</script>

<style scoped>
.gt-wrap { background: var(--surface); border: 1px solid var(--border); border-radius: var(--r-lg); overflow: hidden; }
.gt-bar { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; padding: 10px 14px; border-bottom: 1px solid var(--border); background: var(--surface-2); }
.gt-zoom { display: flex; gap: 4px; }
.gt-scroll { overflow-x: auto; }
.gt-head, .gt-row { display: flex; border-bottom: 1px solid var(--border); }
.gt-row { cursor: pointer; }
.gt-body .gt-row { height: 45px; box-sizing: border-box; overflow: clip; } /* clip: không tạo khung cuộn nên cột tên vẫn dính */
.gt-body .gt-sticky { padding: 4px 10px; line-height: 1.35; }
.gt-t-sub { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; font-size: 11.5px; }
.gt-row:hover { background: var(--row-hover); }
.gt-sticky {
  position: sticky; left: 0; width: 240px; box-sizing: border-box; flex-shrink: 0;
  background: var(--surface); border-right: 1px solid var(--border); padding: 7px 10px; z-index: 2;
}
.gt-head-lbl { font-size: 12px; font-weight: 700; color: var(--ink-soft); background: var(--surface-2); }
.gt-t-name { font-size: 12.5px; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.gt-timeline-wrap { display: flex; flex-direction: column; flex-shrink: 0; background: var(--surface-2); }
.gt-timeline-months { display: flex; border-bottom: 1px solid var(--border); }
.gt-month-cell { height: 22px; display: flex; align-items: center; padding: 0 6px; font-size: 11px; font-weight: 700; color: var(--ink-soft); border-right: 1px solid var(--border); white-space: nowrap; overflow: hidden; flex-shrink: 0; }
.gt-timeline-head { display: flex; background: var(--surface-2); }
.gt-grp-row { cursor: default; background: var(--surface-2); }
.gt-grp-lbl { font-size: 12px; font-weight: 700; color: var(--ink); background: var(--surface-2); display: flex; align-items: center; }
.gt-grp-track { background: var(--surface-2); }
.gt-diamond { position: absolute; top: 8px; width: 12px; height: 12px; padding: 0; transform: rotate(45deg); background: var(--accent); border: 1px solid var(--surface); cursor: pointer; }
.gt-diamond.done { background: var(--ok); }
.gt-diamond.overdue { background: var(--danger); }
.gt-legend { display: flex; flex-wrap: wrap; gap: 10px 16px; padding: 8px 14px; border-top: 1px solid var(--border); background: var(--surface-2); font-size: 12px; color: var(--ink-soft); }
.gt-lg { display: inline-flex; align-items: center; gap: 5px; }
.sw { display: inline-block; width: 14px; height: 10px; border-radius: 2px; border: 1px solid var(--border-strong); }
.sw.info { background: var(--info-soft); border-color: var(--info-border); }
.sw.done { background: var(--ok-soft); border-color: var(--ok-border); }
.sw.overdue { background: var(--danger-soft); border-color: var(--danger-border); }
.sw.nodue { border-style: dashed; background: transparent; }
.sw.dm { width: 9px; height: 9px; transform: rotate(45deg); background: var(--accent); border-color: var(--accent); }
.sw.line { height: 2px; border: none; background: var(--ink-faint); }
.sw.line-bad { height: 2px; border: none; background: var(--danger); }
.gt-tick { height: 32px; display: flex; align-items: center; justify-content: center; font-size: 10.5px; color: var(--ink-faint); border-right: 1px solid var(--grid-line); flex-shrink: 0; }
.gt-tick.weekend { background: var(--surface-3); }
.gt-tick.today { background: var(--accent-soft); color: var(--accent-strong); font-weight: 700; }
.gt-body { position: relative; }
.gt-deps-svg { position: absolute; top: 0; pointer-events: none; z-index: 1; overflow: visible; }
.gt-dep-path { fill: none; stroke: var(--ink-faint); stroke-width: 1.5; opacity: 0.72; pointer-events: stroke; }
.gt-dep-path.bad { stroke: var(--danger); stroke-width: 2; opacity: 0.95; }
.gt-track { position: relative; height: 44px; flex-shrink: 0; }
.gt-today-line { position: absolute; top: 0; bottom: 0; width: 2px; background: var(--accent); opacity: 0.45; }
.gt-bar-item {
  position: absolute; top: 10px; height: 24px; border-radius: var(--r-xs);
  background: var(--info-soft); border: 1px solid var(--info-border); overflow: hidden; display: flex; align-items: center;
}
.gt-bar-item.done { background: var(--ok-soft); border-color: var(--ok-border); }
.gt-bar-item.overdue { background: var(--danger-soft); border-color: var(--danger-border); }
.gt-bar-item.nodue { border-style: dashed; }
.gt-bar-fill { position: absolute; left: 0; top: 0; bottom: 0; background: var(--accent); opacity: 0.35; }
.gt-bar-item.done .gt-bar-fill { background: var(--ok); }
.gt-bar-item.overdue .gt-bar-fill { background: var(--danger); }
.gt-bar-txt { position: relative; z-index: 1; font-size: 10.5px; font-weight: 700; padding: 0 5px; color: var(--ink); }
.gt-ms-row .gt-track { height: 28px; }
.gt-diamond { position: absolute; top: 7px; width: 12px; height: 12px; transform: rotate(45deg); background: var(--accent); border: 1px solid var(--surface); }
.gt-diamond.done { background: var(--ok); }
.gt-diamond.overdue { background: var(--danger); }
</style>
