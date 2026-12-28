<template>
  <div class="kb-board">
    <div
      v-for="col in columns"
      :key="col.key"
      :class="['kb-col', { over: dragOverCol === col.key }]"
      @dragover.prevent="dragOverCol = col.key"
      @dragleave="dragOverCol = ''"
      @drop.prevent="onDrop(col)"
    >
      <div class="kb-col-head">
        <b>{{ col.label }}</b>
        <span class="kb-cnt tabular">{{ col.items.length }}</span>
      </div>
      <div class="kb-cards">
        <article
          v-for="t in col.items"
          :key="t.id"
          class="kb-card"
          draggable="true"
          tabindex="0"
          role="button"
          :aria-label="`Mở công việc ${t.title}`"
          @dragstart="onDragStart(t)"
          @click="$emit('open', t)"
          @keydown.enter.prevent="$emit('open', t)"
        >
          <div class="kb-card-top">
            <span v-if="t.code" class="mono">{{ t.code }}</span>
            <span class="kb-chips">
              <StatusChip v-if="t.is_urgent" tone="danger">Khẩn cấp</StatusChip>
              <StatusChip v-if="t.overdue" tone="danger">Quá hạn</StatusChip>
              <StatusChip :tone="statusMeta(TASK_PRIORITY, t.priority).tone">{{ statusMeta(TASK_PRIORITY, t.priority).label }}</StatusChip>
            </span>
          </div>
          <div class="kb-title">{{ t.title }}</div>
          <div class="kb-prog">
            <div class="kb-prog-fill" :style="{ width: `${Math.min(100, Number(t.progress) || 0)}%` }" />
          </div>
          <div class="kb-foot">
            <span class="kb-assignee">
              <span class="kb-av" :style="t.assignee_color ? { background: t.assignee_color, color: '#fff' } : null">{{ userInitials(t.assignee_name || '?') }}</span>
              <span class="faint">{{ t.assignee_name || '—' }}</span>
            </span>
            <span class="kb-meta-r">
              <span v-if="t.comment_count" class="kb-cmt faint tabular" :title="`${t.comment_count} bình luận`">
                <AppIcon name="comment" :size="12" />{{ t.comment_count }}
              </span>
              <span :class="['faint tabular', { 'kb-late': t.overdue }]">{{ fmtDate(t.due_date, '') }}</span>
            </span>
          </div>
        </article>
        <div v-if="!col.items.length" class="kb-empty">Kéo thẻ vào đây</div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed, ref } from 'vue';
import { tasksApi } from '@/api/tasks';
import { useToastStore } from '@/stores/toast';
import { fmtDate, userInitials } from '@/utils/format';
import { statusMeta } from '@/utils/status';
import { showWarnings, TASK_PRIORITY, TASK_STATUS } from './tasksShared';
import AppIcon from '@/components/ui/AppIcon.vue';
import StatusChip from '@/components/ui/StatusChip.vue';

const props = defineProps({
  tasks: { type: Array, default: () => [] },
  sections: { type: Array, default: () => [] }, // if non-empty, group by section_id
  mode: { type: String, default: 'status' } // status | section
});

const emit = defineEmits(['open', 'moved']);
const toast = useToastStore();

const dragTask = ref(null);
const dragOverCol = ref('');

const columns = computed(() => {
  if (props.mode === 'section') {
    const cols = props.sections.map((s) => ({
      key: `sec-${s.id}`,
      sectionId: s.id,
      label: s.name,
      items: props.tasks.filter((t) => Number(t.section_id) === Number(s.id))
    }));
    cols.push({
      key: 'sec-none',
      sectionId: null,
      label: 'Chưa phân nhóm',
      items: props.tasks.filter((t) => !t.section_id)
    });
    return cols;
  }
  return ['todo', 'doing', 'review', 'done'].map((st) => ({
    key: st,
    status: st,
    label: TASK_STATUS[st].label,
    items: props.tasks.filter((t) => t.status === st)
  }));
});

function onDragStart(t) {
  dragTask.value = t;
}

async function onDrop(col) {
  dragOverCol.value = '';
  const t = dragTask.value;
  dragTask.value = null;
  if (!t) return;

  if (props.mode === 'section') {
    if (Number(t.section_id || 0) === Number(col.sectionId || 0)) return;
    try {
      const res = await tasksApi.move(t.id, { section_id: col.sectionId });
      showWarnings(toast, res);
      emit('moved');
    } catch (e) { toast.push(e.message || 'Không chuyển nhóm được.', 'error'); }
    return;
  }

  if (t.status === col.status) return;
  if (col.status === 'review' || col.status === 'done') {
    toast.push('Vui lòng mở chi tiết và dùng nút “Báo cáo kết quả” hoặc “Duyệt hoàn thành”.', 'warning', 4500);
    return;
  }
  try {
    const res = await tasksApi.move(t.id, { status: col.status });
    showWarnings(toast, res);
    emit('moved');
  } catch (e) { toast.push(e.message || 'Không đổi trạng thái được.', 'error'); }
}
</script>

<style scoped>
.kb-board { display: flex; gap: 12px; overflow-x: auto; padding-bottom: 10px; align-items: flex-start; }
.kb-col {
  flex: 0 0 272px;
  background: var(--surface-2);
  border: 1px solid var(--border);
  border-radius: var(--r-lg);
  padding: 10px;
  transition: border-color var(--t-fast), background var(--t-fast);
}
.kb-col.over { border-color: var(--accent); background: var(--accent-soft); }
.kb-col-head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 10px; padding: 0 4px; font-size: 13.5px; }
.kb-cnt { font-size: 11.5px; padding: 1px 7px; border-radius: var(--r-pill); background: var(--surface-3); color: var(--ink-soft); font-weight: 700; }
.kb-cards { display: flex; flex-direction: column; gap: 8px; min-height: 80px; }
.kb-card {
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: var(--r);
  padding: 10px 11px;
  cursor: pointer;
  box-shadow: var(--sh-1);
}
.kb-card:hover, .kb-card:focus-visible { border-color: var(--accent); }
.kb-chips { display: inline-flex; flex-wrap: wrap; gap: 4px; justify-content: flex-end; margin-left: auto; }
.kb-card-top { display: flex; align-items: center; justify-content: space-between; gap: 6px; margin-bottom: 4px; }
.kb-title { font-size: 13.5px; font-weight: 600; color: var(--ink); line-height: 1.35; }
.kb-prog { height: 4px; border-radius: 4px; background: var(--surface-3); overflow: hidden; margin: 8px 0; }
.kb-prog-fill { height: 100%; background: var(--accent); }
.kb-foot { display: flex; align-items: center; justify-content: space-between; gap: 6px; font-size: 12px; }
.kb-assignee { display: inline-flex; align-items: center; gap: 5px; min-width: 0; overflow: hidden; }
.kb-assignee .faint { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.kb-av { width: 20px; height: 20px; border-radius: 50%; background: var(--accent-soft); color: var(--accent-strong); font-size: 10px; font-weight: 700; display: inline-flex; align-items: center; justify-content: center; flex-shrink: 0; }
.kb-meta-r { display: inline-flex; align-items: center; gap: 6px; flex-shrink: 0; }
.kb-cmt { display: inline-flex; align-items: center; gap: 2px; }
.kb-late { color: var(--danger); font-weight: 600; }
.kb-empty { padding: 18px 8px; text-align: center; font-size: 12px; color: var(--ink-faint); border: 1px dashed var(--border-strong); border-radius: var(--r-sm); }
</style>
