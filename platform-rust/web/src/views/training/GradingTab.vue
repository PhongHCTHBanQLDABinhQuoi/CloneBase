<template>
  <div class="tr-toolbar"><NSelect v-model:value="status" :options="OPTS" class="tr-sel" @update:value="() => load()" /></div>
  <StateView :state="state" :message="message" icon="check" :title="state === 'empty' ? 'Không có bài nào' : ''" @retry="load">
    <DataTable :columns="cols" :rows="data || []" @row-click="(r) => nav.openAttempt(r.id)">
      <template #cell-user_name="{ row }"><div class="tr-strong">{{ row.user_name }}</div><div class="faint">{{ row.department_name }}</div></template>
      <template #cell-quiz_title="{ row }"><div>{{ row.quiz_title }}</div><div class="faint">{{ row.course_title }} · lần {{ row.attempt_no }}</div></template>
      <template #cell-submitted_at="{ value }">{{ fmtDateTime(value) }}</template>
      <template #cell-percent="{ row }">
        <span class="tabular">{{ pct(row.percent) }}</span>
        <div v-if="row.graded_by_name" class="faint">{{ row.graded_by_name }}</div>
      </template>
    </DataTable>
    <TruncationNotice :truncated="trunc.truncated" :shown="data?.length || 0" :total="trunc.total" />
  </StateView>
</template>

<script setup>
import { onMounted, reactive, ref } from 'vue';
import { NSelect } from 'naive-ui';
import DataTable from '@/components/ui/DataTable.vue';
import StateView from '@/components/shared/StateView.vue';
import TruncationNotice from '@/components/shared/TruncationNotice.vue';
import { fmtDateTime } from '@/utils/format';
import { trainingApi } from '@/api/training';
import { pct, useLoader, useNav } from './trainingShared';

const nav = useNav();
const OPTS = [{ value: 'pending_grading', label: 'Chờ chấm' }, { value: 'graded', label: 'Đã chấm' }];
const status = ref('pending_grading');
const trunc = reactive({ total: null, truncated: false });
const { data, state, message, load } = useLoader(async () => {
  const r = await trainingApi.gradingMeta(status.value);
  trunc.total = r.total;
  trunc.truncated = r.truncated;
  return r.data;
}, { isEmpty: (d) => !d?.length });
const cols = [
  { key: 'user_name', label: 'Học viên', minWidth: 180 },
  { key: 'quiz_title', label: 'Bài kiểm tra', minWidth: 240 },
  { key: 'submitted_at', label: 'Nộp lúc', width: 150 },
  { key: 'percent', label: 'Kết quả', width: 140, align: 'right' }
];
onMounted(() => load());
</script>
