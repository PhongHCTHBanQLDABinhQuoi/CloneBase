<template>
  <div>
    <PageHeader
      title="Bảng điều hành"
      subtitle="Tổng hợp số liệu vận hành theo thời gian thực, bảng điều hành tùy chỉnh và thư viện widget"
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
      <StatTile label="Công việc đang mở" :value="tasksOpenText" icon="tasks" tone="accent" :hint="scopeLabel" />
      <StatTile label="Đề xuất chờ duyệt" :value="reqPendingText" icon="send" tone="warn" hint="Đang chờ ý kiến" />
      <StatTile label="Bảng tùy chỉnh" :value="boards.length" icon="chart" tone="info" hint="Dashboard cá nhân & chia sẻ" />
      <StatTile label="Widget khả dụng" :value="widgets.length" icon="grid" tone="ok" hint="Khối dữ liệu nguồn" />
    </div>

    <SubNav v-model="activeTab" :tabs="navTabs" aria-label="Phân mục bảng điều hành" />

    <div v-if="loadError" class="error-banner" role="alert" style="margin-bottom: 16px">
      <span><strong>Không tải được bảng điều hành:</strong> {{ loadError }}</span>
      <BaseButton variant="secondary" size="sm" @click="loadAll">Thử lại</BaseButton>
    </div>

    <template v-if="activeTab === 'overview'">
      <SkeletonBlock v-if="loading" :count="2" :height="110" />
      <EmptyState
        v-else-if="!overviewCards.length"
        icon="chart"
        title="Chưa có số liệu tổng hợp"
        description="Số liệu sẽ hiển thị theo phạm vi phòng được phân công phụ trách hoặc trong thẻ Bảng tùy chỉnh."
      />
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
      <EmptyState
        v-else-if="!filteredRows.length"
        icon="chart"
        :title="search ? 'Không tìm thấy mục phù hợp' : 'Chưa có bảng / widget nào'"
        description="Nhấn Tạo bảng mới để cấu hình không gian theo dõi."
      >
        <template #action>
          <BaseButton v-if="search" variant="secondary" size="sm" @click="search = ''">Xóa tìm kiếm</BaseButton>
          <BaseButton v-else size="sm" @click="createOpen = true">Tạo bảng mới</BaseButton>
        </template>
      </EmptyState>
      <DataTable
        v-else
        :columns="columns"
        :rows="filteredRows"
        :clickable="activeTab === 'boards'"
        :selected-key="detail?.id ?? null"
        @row-click="openBoardDetail"
      >
        <template #cell-name="{ row }">
          <div class="cell-primary">{{ row.name || row.label }}</div>
          <div v-if="row.owner_name || row.scope" class="faint cell-sub">{{ row.owner_name || row.scope }}</div>
        </template>
        <template #cell-status="{ row }">
          <StatusChip :tone="row.available === false ? 'todo' : 'done'">
            {{ row.available === false ? 'Chưa bật quyền' : (row.status || 'Hoạt động') }}
          </StatusChip>
        </template>
      </DataTable>
    </template>

    <DetailDrawer :open="drawerOpen" :title="detail?.name || 'Chi tiết bảng điều hành'" @close="drawerOpen = false">
      <div v-if="detail" class="kv-list">
        <div class="kv"><span class="kv-k">Tên bảng</span><span class="kv-v">{{ detail.name }}</span></div>
        <div class="kv"><span class="kv-k">Chủ sở hữu</span><span class="kv-v">{{ detail.owner_name || '—' }}</span></div>
        <div class="kv"><span class="kv-k">Kỳ mặc định</span><span class="kv-v">{{ detail.preset || 'month' }}</span></div>
        <div v-if="detail.description" class="kv"><span class="kv-k">Mô tả</span><span class="kv-v">{{ detail.description }}</span></div>
      </div>
      <template #footer>
        <BaseButton v-if="detail?.can_edit" variant="danger" size="sm" :loading="acting" @click="deleteBoard">Xóa bảng</BaseButton>
        <span v-else class="faint">Chỉ người tạo bảng được phép sửa hoặc xóa</span>
      </template>
    </DetailDrawer>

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
import DetailDrawer from '@/components/ui/DetailDrawer.vue';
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
const summary = ref(null);
const boards = ref([]);
const widgets = ref([]);
const drawerOpen = ref(false);
const detail = ref(null);
const acting = ref(false);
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

const scopeLabel = computed(() => summary.value?.scope?.label || 'Toàn phạm vi được xem');
const tasksTotals = computed(() => summary.value?.tasks?.totals || null);
const reqTotals = computed(() => summary.value?.requests?.totals || null);
const docsTotals = computed(() => summary.value?.docs?.totals || null);

const tasksOpenText = computed(() => {
  const v = tasksTotals.value?.open ?? summary.value?.tasks_open;
  return v != null ? v : '—';
});
const reqPendingText = computed(() => {
  const v = reqTotals.value?.pending ?? summary.value?.requests_pending;
  return v != null ? v : '—';
});

const overviewCards = computed(() => {
  const s = summary.value;
  if (!s) return [];
  const cards = [];
  if (tasksTotals.value || s.on_time_rate != null) {
    const done = tasksTotals.value?.done ?? 0;
    const onTime = tasksTotals.value?.on_time ?? 0;
    const rate = s.on_time_rate ?? (done > 0 ? `${Math.round((onTime / done) * 100)}%` : `${tasksTotals.value?.open ?? 0} việc`);
    cards.push({ group: 'Công việc', title: done > 0 ? 'Tỷ lệ hoàn thành đúng hạn' : 'Đầu việc đang mở', value: rate, badge: `${tasksTotals.value?.overdue ?? 0} quá hạn`, tone: (tasksTotals.value?.overdue ?? 0) > 0 ? 'warn' : 'ok' });
  }
  if (docsTotals.value || s.docs_handled != null) {
    cards.push({ group: 'Văn thư NĐ 30', title: 'Văn bản đến đang xử lý', value: docsTotals.value?.open ?? s.docs_handled ?? 0, badge: `${docsTotals.value?.due_soon ?? 0} sắp hạn`, tone: 'info' });
  }
  if (s.meetings || s.attendance_rate != null) {
    cards.push({ group: 'Lịch họp tuần', title: 'Cuộc họp tuần hiện tại', value: s.meetings?.total ?? s.attendance_rate ?? 0, badge: `${s.meetings?.today ?? 0} hôm nay`, tone: 'accent' });
  }
  return cards;
});

const filteredRows = computed(() => {
  const list = activeTab.value === 'widgets' ? widgets.value : boards.value;
  const q = search.value.trim().toLowerCase();
  if (!q) return list;
  return list.filter((x) => `${x.name || x.label || ''} ${x.description || ''}`.toLowerCase().includes(q));
});

function loadSample() {
  summary.value = {
    scope: { label: 'Chế độ xem mẫu' },
    tasks: { totals: { open: 14, overdue: 1, done: 16, on_time: 15 } },
    requests: { totals: { pending: 3 } },
    docs: { totals: { open: 12, due_soon: 2 } },
    meetings: { total: 5, today: 1 }
  };
  boards.value = [{ id: 1, name: 'Theo dõi điều hành tháng 12 (mẫu)', description: 'Tổng hợp tiến độ toàn Ban', owner_name: 'Lãnh đạo Ban', can_edit: true, status: 'Hoạt động' }];
  widgets.value = [{ key: 'my_work', name: 'Việc cần làm của tôi', description: 'Nguồn tổng hợp cá nhân', available: true, status: 'Sẵn sàng' }];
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
    if (bRes.status === 'fulfilled' && bRes.value) boards.value = Array.isArray(bRes.value) ? bRes.value : (bRes.value.boards || bRes.value.items || []);
    if (wRes.status === 'fulfilled' && wRes.value) widgets.value = Array.isArray(wRes.value) ? wRes.value : (wRes.value.widgets || wRes.value.items || []);
    if (dRes.status === 'rejected' && bRes.status === 'rejected') {
      loadError.value = bRes.reason?.message || dRes.reason?.message || 'Không tải được dữ liệu bảng điều hành';
    }
  } catch (e) {
    loadError.value = e?.message || 'Lỗi tải bảng điều hành';
  } finally {
    loading.value = false;
  }
}

function openBoardDetail(row) {
  if (activeTab.value !== 'boards') return;
  detail.value = row;
  drawerOpen.value = true;
}

async function deleteBoard() {
  if (!detail.value?.id) return;
  if (auth.previewMode) { drawerOpen.value = false; toast.push('Chế độ xem mẫu: đã đóng.', 'ok'); return; }
  acting.value = true;
  try {
    await api.delete(`/api/dashboard/boards/${detail.value.id}`);
    toast.push('Đã xóa bảng điều hành', 'ok');
    drawerOpen.value = false;
    await loadAll();
  } catch (e) {
    toast.push(e?.message || 'Không xóa được bảng', 'danger');
  } finally {
    acting.value = false;
  }
}

async function submitBoard() {
  if (auth.previewMode) { createOpen.value = false; toast.push('Chế độ xem mẫu: đã đóng.'); return; }
  if (!form.name.trim()) return;
  creating.value = true;
  try {
    await api.post('/api/dashboard/boards', { name: form.name.trim(), description: form.description || undefined });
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
.cell-primary { font-weight: 600; color: var(--ink); }
.cell-sub { margin-top: 2px; }
.kv-list { display: flex; flex-direction: column; }
.kv { display: flex; gap: 14px; padding: 10px 0; border-bottom: 1px solid var(--border); font-size: 13.5px; }
.kv-k { width: 120px; flex-shrink: 0; color: var(--ink-faint); font-weight: 500; }
.kv-v { flex: 1; color: var(--ink); }
@media (max-width: 1023px) { .stat-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } .kpi-cards { grid-template-columns: 1fr; } }
@media (max-width: 560px) { .stat-grid { grid-template-columns: 1fr; } }
</style>
