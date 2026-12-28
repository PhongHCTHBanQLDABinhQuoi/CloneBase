<template>
  <DetailDrawer :open="!!taskId" :width="520" :title="t?.title || 'Công việc'" @close="$emit('close')">
    <StateView :state="state" :message="error" title="" @retry="load">
      <template v-if="t">
        <div class="qd-row">
          <StatusChip :tone="statusMeta(TASK_STATUS, t.status).tone">{{ statusMeta(TASK_STATUS, t.status).label }}</StatusChip>
          <StatusChip v-if="t.overdue" tone="danger">Quá hạn</StatusChip>
          <StatusChip :tone="statusMeta(TASK_PRIORITY, t.priority).tone">{{ statusMeta(TASK_PRIORITY, t.priority).label }}</StatusChip>
          <span v-if="t.code" class="mono faint">{{ t.code }}</span>
        </div>
        <dl class="qd-kv">
          <dt>Chủ trì</dt><dd>{{ t.assignee_name || '—' }}</dd>
          <dt>Người giao</dt><dd>{{ t.assigner_name || '—' }}</dd>
          <dt>Hạn</dt><dd>{{ fmtDate(t.due_date) }}</dd>
          <dt>Tiến độ</dt><dd>{{ t.progress || 0 }}%</dd>
          <template v-if="t.project_name"><dt>Dự án</dt><dd>{{ t.project_name }}</dd></template>
        </dl>
        <p v-if="t.description" class="qd-pre">{{ t.description }}</p>
        <template v-if="t.expected_output"><h4>Kết quả cần đạt</h4><p class="qd-pre">{{ t.expected_output }}</p></template>

        <template v-if="t.checklist?.length">
          <h4>Các bước thực hiện ({{ t.checklist.filter((c) => c.done).length }}/{{ t.checklist.length }})</h4>
          <label v-for="c in t.checklist" :key="c.id" class="qd-check">
            <input type="checkbox" :checked="!!c.done" :disabled="busy" @change="toggle(c, $event)" />
            <span>{{ c.content }}</span>
          </label>
        </template>
        <template v-if="t.subtasks?.length">
          <h4>Việc con</h4>
          <ul><li v-for="s in t.subtasks" :key="s.id"><RouterLink :to="`/tasks/${s.id}`">{{ s.title }}</RouterLink></li></ul>
        </template>
      </template>
    </StateView>
    <template #footer>
      <BaseButton v-if="t?.status === 'todo'" size="sm" :loading="busy" @click="start">Bắt đầu làm</BaseButton>
      <BaseButton variant="secondary" size="sm" @click="$emit('full', taskId)">Mở trang đầy đủ</BaseButton>
    </template>
  </DetailDrawer>
</template>

<script setup>
import { computed, ref, watch } from 'vue';
import { RouterLink } from 'vue-router';
import { tasksApi } from '@/api/tasks';
import { useToastStore } from '@/stores/toast';
import { fmtDate } from '@/utils/format';
import { statusMeta } from '@/utils/status';
import BaseButton from '@/components/ui/BaseButton.vue';
import DetailDrawer from '@/components/ui/DetailDrawer.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import StateView from '@/components/shared/StateView.vue';
import { showWarnings, TASK_PRIORITY, TASK_STATUS } from './tasksShared';

const props = defineProps({ taskId: { type: Number, default: null } });
const emit = defineEmits(['close', 'full', 'changed']);
const toast = useToastStore();
const t = ref(null);
const error = ref('');
const busy = ref(false);
const state = computed(() => (error.value ? 'error' : t.value ? 'ready' : 'loading'));

let seq = 0;
async function load() {
  const my = ++seq;
  const id = props.taskId;
  if (!id) return;
  error.value = '';
  try {
    const r = await tasksApi.detail(id);
    if (my === seq) t.value = r;
  } catch (e) {
    if (my === seq) error.value = e.message;
  }
}
watch(() => props.taskId, () => { t.value = null; load(); }, { immediate: true });

async function act(action) {
  busy.value = true;
  try {
    showWarnings(toast, await action());
    await load();
    emit('changed');
  } catch (e) {
    toast.push(e.message, 'danger');
  } finally {
    busy.value = false;
  }
}
const start = () => act(() => tasksApi.start(props.taskId));
async function toggle(c, ev) {
  const done = ev.target.checked;
  await act(() => tasksApi.updateChecklist(c.id, { done }));
  ev.target.checked = !!t.value?.checklist?.find((x) => x.id === c.id)?.done;
}
</script>

<style scoped>
.qd-row { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; margin-bottom: 10px; }
.qd-kv { display: grid; grid-template-columns: 110px minmax(0, 1fr); gap: 6px 12px; margin: 0 0 12px; font-size: 13.5px; }
.qd-kv dt { color: var(--ink-faint); font-weight: 600; }
.qd-kv dd { margin: 0; }
.qd-pre { white-space: pre-wrap; word-break: break-word; font-size: 13.5px; }
.qd-check { display: flex; gap: 8px; align-items: flex-start; padding: 3px 0; cursor: pointer; }
</style>
