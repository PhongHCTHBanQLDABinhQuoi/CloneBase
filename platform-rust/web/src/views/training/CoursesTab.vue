<template>
  <FilterBar v-model="search" placeholder="Tìm mã, tên khóa, nhóm..." @update:model-value="debounced">
    <NSelect v-model:value="status" :options="toOptions(meta.course_status)" clearable placeholder="Trạng thái" class="tr-sel" @update:value="() => load()" />
    <NSelect v-model:value="kind" :options="toOptions(meta.course_kinds)" clearable placeholder="Loại" class="tr-sel" @update:value="() => load()" />
    <BaseButton v-if="meta.perms.manage" size="sm" @click="formOpen = true"><AppIcon name="plus" :size="15" /><span>Tạo khóa học</span></BaseButton>
  </FilterBar>

  <StateView :state="state" :message="message" icon="book" :title="state === 'empty' ? 'Chưa có khóa học phù hợp' : ''" @retry="load">
    <DataTable :columns="cols" :rows="data || []" @row-click="open">
      <template #cell-code="{ value }"><span class="mono">{{ value || '—' }}</span></template>
      <template #cell-title="{ row }">
        <div class="tr-strong">{{ row.title }}</div>
        <div class="faint">{{ row.category }}</div>
      </template>
      <template #cell-lesson_count="{ value }"><span class="tabular">{{ value ?? 0 }}</span></template>
      <template #cell-quiz_count="{ value }"><span class="tabular">{{ value ?? 0 }}</span></template>
      <template #cell-kind="{ value }">{{ meta.course_kinds[value] || value }}</template>
      <template #cell-enrolled="{ value }"><span class="tabular">{{ value || 0 }}</span></template>
      <template #cell-completed="{ value }"><span class="tabular">{{ value || 0 }}</span></template>
      <template #cell-overdue="{ value }">
        <span :class="['tabular', { 'tr-danger': value > 0 }]"><strong>{{ value || 0 }}</strong></span>
      </template>
      <template #cell-status="{ value }"><StatusChip :tone="COURSE_TONE[value]">{{ meta.course_status[value] || value }}</StatusChip></template>
    </DataTable>
    <TruncationNotice :truncated="trunc.truncated" :shown="data?.length || 0" :total="trunc.total" />
  </StateView>

  <CourseFormModal :open="formOpen" :meta="meta" @close="formOpen = false" @saved="onCreated" />
</template>

<script setup>
import { onBeforeUnmount, onMounted, reactive, ref } from 'vue';
import { NSelect } from 'naive-ui';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import DataTable from '@/components/ui/DataTable.vue';
import FilterBar from '@/components/ui/FilterBar.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import StateView from '@/components/shared/StateView.vue';
import TruncationNotice from '@/components/shared/TruncationNotice.vue';
import CourseFormModal from './CourseFormModal.vue';
import { trainingApi } from '@/api/training';
import { COURSE_TONE, toOptions, useLoader, useNav } from './trainingShared';

const props = defineProps({ meta: { type: Object, required: true } });
const nav = useNav();
const search = ref('');
const status = ref(null);
const kind = ref(null);
const formOpen = ref(false);
let timer = null;

const trunc = reactive({ total: null, truncated: false });
const { data, state, message, load } = useLoader(
  async () => {
    const r = await trainingApi.coursesMeta({ q: search.value.trim(), status: status.value, kind: kind.value });
    trunc.total = r.total;
    trunc.truncated = r.truncated;
    return r.data;
  },
  { isEmpty: (d) => !d?.length }
);
const cols = [
  { key: 'code', label: 'Mã', width: 100 },
  { key: 'title', label: 'Khóa học', minWidth: 240 },
  { key: 'kind', label: 'Loại', width: 150 },
  { key: 'lesson_count', label: 'Bài học', width: 85, align: 'right' },
  { key: 'quiz_count', label: 'Kiểm tra', width: 90, align: 'right' },
  { key: 'enrolled', label: 'Học viên', width: 95, align: 'right' },
  { key: 'completed', label: 'Hoàn thành', width: 110, align: 'right' },
  { key: 'overdue', label: 'Quá hạn', width: 90, align: 'right' },
  { key: 'status', label: 'Trạng thái', width: 130 }
];
const debounced = () => { clearTimeout(timer); timer = setTimeout(() => load(), 300); };
// Trang quản trị khóa dành cho người quản lý; người khác vào trang học (máy chủ trả cờ staff cho người chấm).
const open = (row) => (props.meta.perms.manage ? nav.openCourse(row.id) : nav.openLearn(row.id));
const onCreated = (id) => { formOpen.value = false; nav.openCourse(id); };

onMounted(() => load());
onBeforeUnmount(() => clearTimeout(timer));
</script>
