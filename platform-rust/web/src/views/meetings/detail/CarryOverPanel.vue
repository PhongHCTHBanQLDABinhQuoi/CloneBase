<template>
  <section v-if="data?.series" class="mt-card">
    <h4 class="mt-h">Rà soát kỳ trước ({{ data.items.length }} việc chưa xong)</h4>
    <p v-if="!data.items.length" class="faint">Không còn kết luận tồn đọng từ các kỳ trước.</p>
    <ul v-else class="co">
      <li v-for="c in data.items" :key="c.id">
        <div class="mt-pre">{{ c.content }}</div>
        <div class="faint">
          Kỳ <RouterLink :to="`/meetings/${c.meeting_id}`">{{ fmtDate(c.meeting_start) }}</RouterLink>
          <template v-if="c.assignee_name"> · {{ c.assignee_name }}</template>
          <template v-if="c.due_date"> · hạn {{ fmtDate(c.due_date) }}</template>
          <template v-if="c.task_id"> · <RouterLink :to="`/tasks/${c.task_id}`">công việc {{ c.task_progress || 0 }}%</RouterLink></template>
          <template v-else> · chưa giao việc</template>
        </div>
      </li>
    </ul>
  </section>
  <p v-else-if="error" class="mt-warn">{{ error }}</p>
</template>

<script setup>
import { ref, watch } from 'vue';
import { RouterLink } from 'vue-router';
import { meetingsApi } from '@/api/meetings';
import { fmtDate } from '@/utils/format';

const props = defineProps({ meetingId: { type: Number, required: true } });
const data = ref(null);
const error = ref('');
watch(() => props.meetingId, async (id) => {
  data.value = null;
  error.value = '';
  try { data.value = await meetingsApi.carryOver(id); } catch (e) { error.value = e.message; }
}, { immediate: true });
</script>

<style scoped>
.co { margin: 0; padding-left: 18px; display: flex; flex-direction: column; gap: 8px; }
</style>
