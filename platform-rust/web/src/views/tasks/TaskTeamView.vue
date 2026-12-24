<template>
  <AppShell>
    <PageHeader title="Nhân viên của tôi" subtitle="Tổng hợp khối lượng công việc của cấp dưới trực tiếp">
      <template #actions>
        <RouterLink to="/tasks"><BaseButton variant="ghost"><AppIcon name="arrowLeft" :size="14" /><span>Công việc</span></BaseButton></RouterLink>
      </template>
    </PageHeader>
    <StateView :state="viewState" icon="users" title="Bạn chưa có cấp dưới trực tiếp nào" :message="errorMsg" @retry="load">
      <DataTable :columns="cols" :rows="members" @row-click="(m) => router.push({ path: '/tasks', query: { scope: 'team', assignee_id: m.id } })" />
    </StateView>
  </AppShell>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue';
import { RouterLink, useRouter } from 'vue-router';
import { tasksApi } from '@/api/tasks';
import AppShell from '@/components/layout/AppShell.vue';
import PageHeader from '@/components/ui/PageHeader.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import AppIcon from '@/components/ui/AppIcon.vue';
import DataTable from '@/components/ui/DataTable.vue';
import StateView from '@/components/shared/StateView.vue';

const router = useRouter();
const members = ref([]);
const loading = ref(true);
const errorMsg = ref('');
const cols = [
  { key: 'full_name', label: 'Họ và tên', minWidth: 200 },
  { key: 'open', label: 'Đang mở', align: 'right', width: 95 },
  { key: 'todo', label: 'Chưa làm', align: 'right', width: 95 },
  { key: 'doing', label: 'Đang làm', align: 'right', width: 95 },
  { key: 'review', label: 'Chờ duyệt', align: 'right', width: 95 },
  { key: 'overdue', label: 'Quá hạn', align: 'right', width: 90 },
  { key: 'due_week', label: 'Hạn 7 ngày', align: 'right', width: 105 },
  { key: 'done_month', label: 'Xong tháng này', align: 'right', width: 120 }
];
const viewState = computed(() => (loading.value ? 'loading' : errorMsg.value ? 'error' : !members.value.length ? 'empty' : 'ready'));

async function load() {
  loading.value = true; errorMsg.value = '';
  try { const r = await tasksApi.team(); members.value = r?.members || []; }
  catch (e) { errorMsg.value = e.message || 'Không tải được dữ liệu nhóm.'; }
  finally { loading.value = false; }
}
onMounted(load);
</script>
