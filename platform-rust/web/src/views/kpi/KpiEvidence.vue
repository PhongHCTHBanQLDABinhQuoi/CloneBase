<template>
  <BaseModal :open="open" :title="title" width="720px" @close="$emit('close')">
    <div class="ev-tabs" role="tablist" aria-label="Loại căn cứ">
      <button v-for="t in tabs" :key="t.key" type="button" role="tab" class="ev-tab" :class="{ on: tab === t.key }" :aria-selected="tab === t.key" @click="tab = t.key">
        {{ t.label }} ({{ t.count }})
      </button>
    </div>
    <StateView :state="view.state" :message="view.message" @retry="load">
      <template v-if="data">
        <p v-if="data.frozen" class="faint">Ảnh chụp lúc phê duyệt ({{ fmtDateTime(data.takenAt) }}) — không đổi theo dữ liệu về sau.</p>
        <p v-else-if="data.snapshotMissing" class="kpi-warn">Phiếu này được duyệt trước khi hệ thống lưu ảnh chụp: dưới đây là số liệu hiện tại, có thể khác lúc chấm.</p>
        <p v-else class="faint">Số liệu hiện tại, lấy lúc {{ fmtDateTime(data.takenAt) }}.</p>
        <p v-if="cut" class="kpi-warn">Đang hiện {{ cut.shown }} trên tổng {{ cut.total }} dòng.</p>

        <template v-if="tab === 'tasks'">
          <div class="ev-tabs">
            <button v-for="f in TASK_FILTERS" :key="f.key" type="button" class="ev-tab" :class="{ on: filter === f.key }" :aria-pressed="filter === f.key" @click="filter = f.key">{{ f.label }} ({{ data.tasks.rows.filter(f.test).length }})</button>
          </div>
          <p v-if="!taskRows.length" class="faint">Không có công việc.</p>
          <ul class="ev-list">
            <li v-for="(r, i) in taskRows" :key="i">
              <RouterLink v-if="r.id" :to="`/tasks/${r.id}`">{{ r.title }}</RouterLink>
              <span v-else class="faint">Công việc bạn không có quyền xem</span>
              <span class="faint">Hạn {{ fmtDateTime(r.due_date) }}<template v-if="r.submitted_at || r.completed_at"> · xong {{ fmtDateTime(r.submitted_at || r.completed_at) }}</template></span>
              <StatusChip :tone="taskTone(r)">{{ taskLabel(r) }}</StatusChip>
              <StatusChip v-if="r.flags.done && r.quality" :tone="r.quality === 'dat' ? 'done' : 'danger'">{{ r.quality === 'dat' ? 'Đạt' : 'Không đạt' }}</StatusChip>
            </li>
          </ul>
        </template>

        <ul v-else-if="tab === 'meetings'" class="ev-list">
          <li v-if="!data.meetings.rows.length" class="faint">Không có cuộc họp.</li>
          <li v-for="(r, i) in data.meetings.rows" :key="i">
            <RouterLink v-if="r.id" :to="`/meetings/${r.id}`">{{ r.title }}</RouterLink>
            <span v-else class="faint">Cuộc họp bạn không có quyền xem</span>
            <span class="faint">{{ fmtDateTime(r.start_at) }}</span>
            <StatusChip :tone="ATTEND[r.attendance]?.tone || 'todo'">{{ ATTEND[r.attendance]?.label || 'Chưa điểm danh' }}<template v-if="r.attendance === 'late' && r.late_minutes"> {{ r.late_minutes }} phút</template></StatusChip>
            <StatusChip v-if="r.excused" tone="info">Có lý do</StatusChip>
          </li>
        </ul>

        <ul v-else-if="tab === 'leave'" class="ev-list">
          <li v-if="!data.leave.rows.length" class="faint">Không có ngày nghỉ đã duyệt.</li>
          <li v-for="(r, i) in data.leave.rows" :key="i">
            <RouterLink v-if="r.id" :to="`/timeoff/${r.id}`">{{ r.type_name || `Đơn nghỉ #${r.id}` }}</RouterLink>
            <span v-else class="faint">Đơn nghỉ bạn không có quyền xem</span>
            <span class="faint">{{ fmtDate(r.date) }} · {{ num(r.portion) }} ngày</span>
            <StatusChip :tone="r.counts_as_working ? 'info' : 'review'">{{ r.counts_as_working ? 'Tính công' : 'Không tính công' }}</StatusChip>
          </li>
        </ul>

        <ul v-else-if="tab === 'violations'" class="ev-list">
          <li v-if="!violationRows.length" class="faint">Sổ theo dõi không ghi vi phạm nào {{ criterion ? 'cho tiêu chí này' : 'trong tháng' }}.</li>
          <li v-for="v in violationRows" :key="v.id">
            <span>{{ v.label }} × {{ v.times }}</span>
            <span class="faint">{{ fmtDate(v.date) }} · {{ v.excused ? 'không trừ điểm' : `trừ ${num(v.points)}/lần` }}</span>
          </li>
        </ul>

        <ul v-else class="ev-list">
          <li v-if="!data.ideas.rows.length" class="faint">Không có sáng kiến được ghi nhận áp dụng.</li>
          <li v-for="r in data.ideas.rows" :key="r.id"><span>{{ r.title }}</span><span class="faint">Áp dụng {{ fmtDate(r.date) }}</span></li>
        </ul>
      </template>
    </StateView>
    <template #footer><BaseButton variant="secondary" @click="$emit('close')">Đóng</BaseButton></template>
  </BaseModal>
</template>

<script setup>
import { computed, ref, watch } from 'vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import StateView from '@/components/shared/StateView.vue';
import { kpiApi } from '@/api/kpi';
import { fmtDate, fmtDateTime } from '@/utils/format';
import { num, useLoad } from './kpiShared';

const props = defineProps({
  open: { type: Boolean, default: false },
  evaluationId: { type: Number, required: true },
  /** Tiêu chí đang mở (null = xem tất cả). */
  criterion: { type: Object, default: null },
  violations: { type: Array, default: () => [] }
});
defineEmits(['close']);

const ATTEND = { present: { label: 'Có mặt', tone: 'done' }, late: { label: 'Đến muộn', tone: 'review' }, absent: { label: 'Vắng', tone: 'danger' } };
const TASK_FILTERS = [
  { key: 'all', label: 'Tất cả', test: () => true },
  { key: 'onTime', label: 'Đúng hạn', test: (r) => r.flags.onTime },
  { key: 'late', label: 'Xong trễ', test: (r) => r.flags.late },
  { key: 'overdue', label: 'Quá hạn chưa xong', test: (r) => r.flags.overdue }
];
const taskLabel = (r) => (r.flags.overdue ? 'Quá hạn' : r.flags.late ? 'Xong trễ' : r.flags.early ? 'Sớm hạn' : r.flags.onTime ? 'Đúng hạn' : r.flags.done ? 'Đã xong' : 'Đang làm');
const taskTone = (r) => (r.flags.overdue ? 'danger' : r.flags.late ? 'review' : r.flags.done ? 'done' : 'doing');

const tab = ref('tasks');
const filter = ref('all');
const { data, view, load } = useLoad(() => kpiApi.evidence(props.evaluationId));

const violationRows = computed(() => props.violations.filter((v) => !props.criterion || v.criterion_key === props.criterion.key));
const taskRows = computed(() => (data.value?.tasks.rows || []).filter(TASK_FILTERS.find((f) => f.key === filter.value).test));
const tabs = computed(() => [
  { key: 'tasks', label: 'Công việc', count: data.value?.tasks.total ?? '…' },
  { key: 'meetings', label: 'Họp', count: data.value?.meetings.total ?? '…' },
  { key: 'leave', label: 'Nghỉ phép', count: data.value?.leave.total ?? '…' },
  { key: 'violations', label: 'Sổ vi phạm', count: violationRows.value.length },
  { key: 'ideas', label: 'Sáng kiến', count: data.value?.ideas.total ?? '…' }
]);
const cut = computed(() => {
  const l = data.value?.[tab.value];
  return l?.rows && l.total > l.rows.length ? { shown: l.rows.length, total: l.total } : null;
});
const title = computed(() => (props.criterion ? `Căn cứ tiêu chí ${props.criterion.no}. ${props.criterion.label}` : 'Căn cứ chấm điểm'));

watch(() => props.open, (v) => {
  if (!v) return;
  const c = props.criterion;
  tab.value = !c ? 'tasks' : c.auto === 'sang_tao' ? 'ideas' : c.auto ? 'tasks' : 'violations';
  filter.value = 'all';
  load();
});
</script>

<style scoped>
.ev-tabs { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 10px; }
.ev-tab { border: 1px solid var(--border); background: var(--surface); color: inherit; border-radius: var(--r-sm); padding: 6px 10px; font: inherit; font-size: 13px; cursor: pointer; }
.ev-tab.on { border-color: var(--accent); color: var(--accent); font-weight: 600; }
.ev-list { list-style: none; margin: 0; padding: 0; max-height: 52vh; overflow: auto; }
.ev-list li { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 10px; padding: 8px 0; border-bottom: 1px solid var(--border); font-size: 13.5px; }
.ev-list li > :first-child { flex: 1 1 220px; }
</style>
