<template>
  <section v-if="data && (data.can_score || data.score)" class="sc">
    <h4>Chấm điểm</h4>
    <p v-if="data.score">
      <b class="sc-num">{{ data.score.score }}/10</b>
      <span class="faint"> · {{ data.score.scored_by_name }} · {{ fmtDateTime(data.score.scored_at) }}</span>
      <span v-if="data.score.note" class="sc-note">{{ data.score.note }}</span>
    </p>
    <form v-if="data.can_score" class="sc-form" @submit.prevent="save">
      <label :for="`sc-${taskId}`">Điểm (0–10)</label>
      <input :id="`sc-${taskId}`" v-model="score" type="number" min="0" max="10" step="1" required />
      <NInput v-model:value="note" :maxlength="2000" placeholder="Nhận xét (không bắt buộc)" aria-label="Nhận xét" />
      <BaseButton type="submit" size="sm" :loading="saving">{{ data.score ? 'Chấm lại' : 'Lưu điểm' }}</BaseButton>
    </form>
  </section>
</template>

<script setup>
import { ref, watch } from 'vue';
import { NInput } from 'naive-ui';
import { tasksApi } from '@/api/tasks';
import { useToastStore } from '@/stores/toast';
import { fmtDateTime } from '@/utils/format';
import BaseButton from '@/components/ui/BaseButton.vue';

const props = defineProps({ taskId: { type: Number, required: true }, status: { type: String, default: '' } });
const toast = useToastStore();
const data = ref(null);
const score = ref('');
const note = ref('');
const saving = ref(false);

async function load() {
  try {
    data.value = await tasksApi.score(props.taskId);
    score.value = data.value.score?.score ?? '';
    note.value = data.value.score?.note || '';
  } catch {
    data.value = null;
  }
}
watch(() => [props.taskId, props.status], load, { immediate: true });

async function save() {
  saving.value = true;
  try {
    await tasksApi.saveScore(props.taskId, { score: Number(score.value), note: note.value.trim() || null });
    toast.push('Đã lưu điểm', 'ok');
    await load();
  } catch (e) {
    toast.push(e.message, 'danger');
  } finally {
    saving.value = false;
  }
}
</script>

<style scoped>
.sc { border: 1px solid var(--border); border-radius: var(--r-lg); background: var(--surface); padding: 12px 14px; }
.sc h4 { margin: 0 0 8px; }
.sc-num { font-size: 20px; }
.sc-note { display: block; white-space: pre-wrap; }
.sc-form { display: flex; flex-direction: column; gap: 8px; }
.sc-form input { padding: 6px 10px; border: 1px solid var(--border); border-radius: var(--r-sm); background: var(--surface); color: var(--ink); }
</style>
