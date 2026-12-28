<template>
  <section v-for="g in groups" :key="g.key" class="tl-group">
    <h4 v-if="g.label" class="tl-head">{{ g.label }} <span class="faint">({{ g.items.length }})</span></h4>
    <DataTable
      :columns="columns"
      :rows="g.items"
      checkable
      :checked-keys="checkedOf(g)"
      :scroll-x="scrollX"
      @update:checked-keys="(keys) => merge(g, keys)"
      @row-click="(t) => $emit('open', t)"
    >
      <template #cell-code="{ row }"><span class="mono">{{ row.code }}</span></template>
      <template #cell-title="{ row }">
        <div>
          <div class="tl-line">
            <StatusChip v-if="row.is_urgent && !has('flags')" tone="danger">Khẩn</StatusChip>
            <b>{{ row.title }}</b>
          </div>
          <div class="faint tl-meta">
            <span v-if="row.code && !has('code')" class="mono">{{ row.code }}</span>
            <span v-if="row.project_name && !has('project')">{{ row.project_name }}</span>
            <span v-if="row.sub_count">{{ row.sub_done || 0 }}/{{ row.sub_count }} việc con</span>
            <span v-if="row.check_count">{{ row.check_done || 0 }}/{{ row.check_count }} bước</span>
            <span v-if="row.comment_count">{{ row.comment_count }} bình luận</span>
          </div>
        </div>
      </template>
      <template #cell-assignee_name="{ row }">
        <div>{{ row.assignee_name || '—' }}</div>
        <div v-if="row.collaborator_ids?.length" class="faint">+ {{ row.collaborator_ids.map((id) => dir.userName(id)).join(', ') }}</div>
      </template>
      <template #cell-start_date="{ row }">{{ fmtDate(row.start_date) }}</template>
      <template #cell-due_date="{ row }">
        <span :class="{ 'tl-late': row.overdue, 'tl-soon': !row.overdue && isDueSoon(row.due_date) }">{{ fmtDate(row.due_date) }}</span>
      </template>
      <template #cell-priority="{ row }">
        <StatusChip :tone="statusMeta(TASK_PRIORITY, row.priority).tone">{{ statusMeta(TASK_PRIORITY, row.priority).label }}</StatusChip>
      </template>
      <template #cell-is_urgent="{ row }">
        <div class="tl-line">
          <StatusChip v-if="row.is_urgent" tone="danger">Khẩn cấp</StatusChip>
          <StatusChip v-if="row.is_important" tone="review">Quan trọng</StatusChip>
        </div>
      </template>
      <template #cell-label_ids="{ row }">
        <div class="tl-line">
          <span v-for="l in labelsOf(row)" :key="l.id" class="tl-lbl" :style="labelColorStyle(l.tone)">{{ l.name }}</span>
        </div>
      </template>
      <template #cell-progress="{ row }">
        <div class="tl-prog">
          <div class="tl-bar"><div class="tl-fill" :style="{ width: `${Math.min(100, Number(row.progress) || 0)}%` }" /></div>
          <span class="tabular faint">{{ row.progress || 0 }}%</span>
        </div>
      </template>
      <template #cell-status="{ row }">
        <div class="tl-status">
          <span @click.stop @keydown.stop>
            <NDropdown trigger="click" :options="statusActions(row)" @select="(k) => changeStatus(row, k)">
              <button type="button" class="tl-chip-btn" :aria-label="`Đổi trạng thái: ${statusMeta(TASK_STATUS, row.status).label}`">
                <StatusChip :tone="statusMeta(TASK_STATUS, row.status).tone">{{ statusMeta(TASK_STATUS, row.status).label }} ▾</StatusChip>
              </button>
            </NDropdown>
          </span>
          <StatusChip v-if="row.overdue" tone="danger">Quá hạn</StatusChip>
        </div>
      </template>
    </DataTable>
  </section>
</template>

<script setup>
import { computed } from 'vue';
import { NDropdown } from 'naive-ui';
import { tasksApi } from '@/api/tasks';
import { useToastStore } from '@/stores/toast';
import { useDirectoryStore } from '@/stores/directory';
import { fmtDate } from '@/utils/format';
import { labelColorStyle, statusMeta } from '@/utils/status';
import DataTable from '@/components/ui/DataTable.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import { ALL_TASK_COLUMNS, groupTasks, isDueSoon, showWarnings, TASK_PRIORITY, TASK_STATUS } from './tasksShared';

const props = defineProps({
  tasks: { type: Array, default: () => [] },
  cols: { type: Array, required: true },
  groupBy: { type: String, default: '' },
  labels: { type: Array, default: () => [] },
  checked: { type: Array, default: () => [] }
});
const emit = defineEmits(['open', 'update:checked', 'changed']);
const toast = useToastStore();

/** Chỉ đổi thẳng giữa Chưa làm ↔ Đang làm; báo cáo, duyệt cần nhập nội dung nên mở chi tiết. */
function statusActions(t) {
  const open = { label: 'Mở để báo cáo / duyệt', key: 'open' };
  if (t.status === 'todo') return [{ label: 'Bắt đầu làm', key: 'doing' }, open];
  if (t.status === 'doing') return [{ label: 'Chuyển về Chưa làm', key: 'todo' }, open];
  return [open];
}
async function changeStatus(t, key) {
  if (key === 'open') return emit('open', t);
  try {
    showWarnings(toast, key === 'doing' ? await tasksApi.start(t.id) : await tasksApi.move(t.id, { status: key }));
    emit('changed');
  } catch (e) {
    toast.push(e.message, 'danger');
  }
}
const dir = useDirectoryStore();

const columns = computed(() => ALL_TASK_COLUMNS.filter((c) => props.cols.includes(c.id)));
const scrollX = computed(() => columns.value.reduce((s, c) => s + (c.width || c.minWidth || 120), 40));
const groups = computed(() => groupTasks(props.tasks, props.groupBy, props.labels));

const has = (id) => props.cols.includes(id);
const labelsOf = (t) => (t.label_ids || []).map((id) => props.labels.find((l) => l.id === id)).filter(Boolean);
const checkedOf = (g) => g.items.filter((t) => props.checked.includes(t.id)).map((t) => t.id);
function merge(g, keys) {
  const inGroup = new Set(g.items.map((t) => t.id));
  emit('update:checked', [...props.checked.filter((id) => !inGroup.has(id)), ...keys]);
}
</script>

<style scoped>
.tl-group { margin-bottom: 12px; }
.tl-head { margin: 0 0 6px; font-size: 13.5px; }
.tl-line { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.tl-meta { display: flex; gap: 8px; flex-wrap: wrap; }
.tl-chip-btn { border: 0; background: transparent; padding: 0; cursor: pointer; }
.tl-status { display: flex; flex-direction: column; gap: 3px; align-items: flex-start; }
.tl-late { color: var(--danger); font-weight: 600; }
.tl-soon { color: var(--warn); font-weight: 600; }
.tl-lbl { padding: 1px 8px; border-radius: var(--r-pill); border: 1px solid; font-size: 12px; font-weight: 600; }
.tl-prog { display: flex; align-items: center; gap: 7px; }
.tl-bar { flex: 1; min-width: 50px; height: 6px; border-radius: 6px; background: var(--surface-3); overflow: hidden; }
.tl-fill { height: 100%; background: var(--accent); }
</style>
