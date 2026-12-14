<template>
  <div>
    <PageHeader
      title="Bảng điều hành"
      subtitle="Tổng hợp số liệu vận hành theo thời gian thực, bảng điều hành tùy chỉnh và widget"
      badge="dashboard"
    >
      <template #actions>
        <BaseButton variant="secondary" size="sm" :loading="loading" @click="loadAll">
          <AppIcon name="refresh" :size="15" />
          <span>Tải lại</span>
        </BaseButton>
        <BaseButton @click="createOpen = true">
          <AppIcon name="plus" :size="16" />
          <span>Tạo bảng mới</span>
        </BaseButton>
      </template>
    </PageHeader>

    <div class="stat-grid">
      <StatTile label="Công việc đang mở" :value="summary.tasks_open ?? '—'" icon="tasks" tone="accent" hint="Toàn phạm vi được xem" />
      <StatTile label="Đề xuất chờ duyệt" :value="summary.requests_pending ?? '—'" icon="send" tone="warn" hint="Cần xử lý" />
      <StatTile label="Bảng tùy chỉnh" :value="boards.length" icon="chart" tone="info" hint="Dashboard cá nhân & Ban" />
      <StatTile label="Widget khả dụng" :value="widgets.length" icon="grid" tone="ok" hint="Khối dữ liệu nguồn" />
    </div>

    <SubNav v-model="activeTab" :tabs="navTabs" aria-label="Phân mục bảng điều hành" />

    <div v-if="loadError" class="error-banner" role="alert" style="margin-bottom: 16px">
      <span><strong>Không tải được bảng điều hành:</strong> {{ loadError }}</span>
      <BaseButton variant="secondary" size="sm" @click="loadAll">Thử lại</BaseButton>
    </div>

    <template v-if="activeTab === 'overview'">
      <SkeletonBlock v-if="loading" :count="2" :height="110" />
      <div v-else class="kpi-cards">
        <BaseCard v-for="(item, idx) in overviewCards" :key="idx">
          <div class="kcard-top">
            <span class="faint">{{ item.group }}</span>
            <StatusChip :tone="item.tone || 'accent'">{{ item.badge }}</StatusChip>
          </div>
          <div class="kcard-val tabular">{{ item.value }}</div>
          <div class="kcard-title">{{ item.title }}</div>
        </BaseCard>
      </div>
    </template>

    <template v-else>
      <FilterBar v-model="search" placeholder="Tìm tên bảng điều hành hoặc widget..." />
      <SkeletonBlock v-if="loading" :count="3" :height="58" />
      <EmptyState v-else-if="!filteredRows.length" icon="chart" title="Chưa có bảng / widget nào" description="Nhấn Tạo bảng mới để cấu hình không gian theo dõi." />
      <DataTable v-else :columns="columns" :rows="filteredRows" :clickable="false">
        <template #cell-status="{ value }">
          <StatusChip tone="done">{{ value || 'Hoạt động' }}</StatusChip>
        </template>
      </DataTable>
    </template>

    <BaseModal :open="createOpen" title="Tạo bảng điều hành mới" width="480px" @close="createOpen = false">
      <form id="db-create-form" @submit.prevent="submitBoard">
        <div class="field-group">
          <label for="db-name">Tên bảng điều hành *</label>
          <NInput v-model:value="form.name" placeholder="VD: Tổng hợp tiến độ công việc quý IV" :input-props="{ id: 'db-name', required: true }" />
        </div>
        <div class="field-group" style="margin-bottom: 0">
          <label for="db-desc">Mô tả</label>
          <NInput v-model:value="form.description" type="textarea" :autosize="{ minRows: 3, maxRows: 5 }" placeholder="Phạm vi chỉ số theo dõi..." :input-props="{ id: 'db-desc' }" />
        </div>
      </form>
      <template #footer>
        <BaseButton variant="ghost" @click="createOpen = false">Hủy</BaseButton>
        <BaseButton type="submit" form="db-create-form" :loading="creating">Tạo bảng</BaseButton>
      </template>
    </BaseModal>
  </div>
</template>

<script setup>
import { computed, onMounted, reactive, ref } from 'vue';
import { NInput } from 'naive-ui';
import { api } from '@/api/client';
import { useAuthStore } from '@/stores/auth';
import { useToastStore } from '@/stores/toast';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseCard from '@/components/ui/BaseCard.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import DataTable from '@/components/ui/DataTable.vue';
import EmptyState from '@/components/ui/EmptyState.vue';
import FilterBar from '@/components/ui/FilterBar.vue';
import PageHeader from '@/components/ui/PageHeader.vue';
import SkeletonBlock from '@/components/ui/SkeletonBlock.vue';
import StatTile from '@/components/ui/StatTile.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import SubNav from '@/components/ui/SubNav.vue';

const auth = useAuthStore();
const toast = useToastStore();

const activeTab = ref('overview');
const search = ref('');
const loading = ref(false);
const loadError = ref('');
const summary = ref({});
const boards = ref([]);
const widgets = ref([]);
const createOpen = ref(false);
const creating = ref(false);
const form = reactive({ name: '', description: '' });

const navTabs = [
  { key: 'overview', label: 'Tổng quan chỉ số' },
  { key: 'boards', label: 'Bảng tùy chỉnh' },
  { key: 'widgets', label: 'Thư viện Widget' }
];

const columns = [
  { key: 'name', label: 'Tên bảng / Widget' },
  { key: 'description', label: 'Mô tả' },
  { key: 'status', label: 'Trạng thái' }
];

const overviewCards = computed(() => [
  { group: 'Hiệu suất xử lý', title: 'Đầu việc hoàn thành đúng hạn', value: summary.value.on_time_rate || '94%', badge: 'Ổn định', tone: 'ok' },
  { group: 'Văn thư & Điều hành', title: 'Văn bản đến đã phân công', value: summary.value.docs_handled ?? '12', badge: 'Trong kỳ', tone: 'info' },
  { group: 'Nhân sự & Chuyên cần', title: 'Tỷ lệ hiện diện hôm nay', value: summary.value.attendance_rate || '96%', badge: 'Hôm nay', tone: 'accent' }
]);

const filteredRows = computed(() => {
  const list = activeTab.value === 'widgets' ? widgets.value : boards.value;
  const q = search.value.trim().toLowerCase();
  if (!q) return list;
  return list.filter((x) => `${x.name || ''} ${x.description || ''}`.toLowerCase().includes(q));
});

function loadSample() {
  summary.value = { tasks_open: 14, requests_pending: 3, on_time_rate: '94%', docs_handled: 12, attendance_rate: '96%' };
  boards.value = [{ id: 1, name: 'Theo dõi điều hành tháng 12 (mẫu)', description: 'Tổng hợp tiến độ toàn Ban', status: 'Hoạt động' }];
  widgets.value = [{ id: 11, name: 'Biểu đồ tiến độ công việc', description: 'Nguồn /api/tasks', status: 'Sẵn sàng' }];
}

async function loadAll() {
  loadError.value = '';
  loading.value = true;
  if (auth.previewMode) { loadSample(); loading.value = false; return; }
  try {
    const [dRes, bRes, wRes] = await Promise.allSettled([
      api.get('/api/dashboard'),
      api.get('/api/dashboard/boards'),
      api.get('/api/dashboard/widgets')
    ]);
    if (dRes.status === 'fulfilled' && dRes.value) summary.value = dRes.value;
    if (bRes.status === 'fulfilled' && bRes.value) boards.value = bRes.value.boards || bRes.value.items || [];
    if (wRes.status === 'fulfilled' && wRes.value) widgets.value = wRes.value.widgets || wRes.value.items || [];
  } catch (e) {
    loadError.value = e?.message || 'Lỗi tải bảng điều hành';
  } finally {
    loading.value = false;
  }
}

async function submitBoard() {
  if (auth.previewMode) { createOpen.value = false; toast.push('Chế độ xem mẫu: đã đóng.'); return; }
  if (!form.name.trim()) return;
  creating.value = true;
  try {
    await api.post('/api/dashboard/boards', { ...form });
    toast.push('Đã tạo bảng điều hành', 'ok');
    createOpen.value = false;
    form.name = '';
    form.description = '';
    await loadAll();
  } catch (e) {
    toast.push(e?.message || 'Không tạo được bảng', 'danger');
  } finally {
    creating.value = false;
  }
}

onMounted(loadAll);
</script>

<style scoped>
.stat-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 14px; margin-bottom: 18px; }
.kpi-cards { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 16px; }
.kcard-top { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.kcard-val { font-size: 28px; font-weight: 800; letter-spacing: -0.025em; color: var(--ink); margin: 12px 0 4px; }
.kcard-title { font-size: 13.5px; font-weight: 600; color: var(--ink-soft); }
@media (max-width: 1023px) { .stat-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } .kpi-cards { grid-template-columns: 1fr; } }
@media (max-width: 560px) { .stat-grid { grid-template-columns: 1fr; } }
</style>
