<template>
  <div>
    <PageHeader
      title="Hội nhập &amp; Thử việc"
      subtitle="Quản lý lộ trình tiếp nhận nhân sự mới, danh mục bàn giao công cụ và theo dõi hạn thử việc"
      badge="onboarding"
    >
      <template #actions>
        <BaseButton variant="secondary" size="sm" :loading="loading" @click="loadAll">
          <AppIcon name="refresh" :size="15" />
          <span>Tải lại</span>
        </BaseButton>
        <BaseButton v-if="canManageOb" @click="openCreate">
          <AppIcon name="plus" :size="16" />
          <span>Khởi tạo hội nhập</span>
        </BaseButton>
      </template>
    </PageHeader>

    <div class="stat-grid">
      <StatTile label="Đợt đang chạy" :value="counts.all ?? activeCount" icon="userCheck" tone="accent" hint="Toàn đơn vị" />
      <StatTile label="Tôi phụ trách" :value="counts.mine ?? 0" icon="tasks" tone="info" hint="Đầu mục được giao" />
      <StatTile label="Hồ sơ của tôi" :value="counts.me ?? 0" icon="inbox" tone="ok" hint="Lộ trình cá nhân" />
      <StatTile label="Mẫu checklist" :value="templates.length" icon="list" tone="warn" hint="Quy trình chuẩn" />
    </div>

    <SubNav v-model="activeTab" :tabs="navTabs" aria-label="Phân mục hội nhập" />

    <FilterBar v-model="search" placeholder="Tìm theo tên nhân sự, mẫu quy trình...">
      <NSelect v-if="activeTab !== 'templates'" v-model:value="statusFilter" :options="statusOptions" aria-label="Lọc trạng thái" class="filter-sel" />
    </FilterBar>

    <div v-if="loadError" class="error-banner" role="alert">
      <span><strong>Không tải được dữ liệu hội nhập:</strong> {{ loadError }}</span>
      <BaseButton variant="secondary" size="sm" @click="loadTab">Thử lại</BaseButton>
    </div>

    <SkeletonBlock v-else-if="loading" :count="4" :height="58" />

    <EmptyState
      v-else-if="!filteredRows.length"
      icon="userCheck"
      :title="search || statusFilter !== 'all' ? 'Không có bản ghi phù hợp' : 'Chưa có đợt hội nhập nào'"
      description="Nhấn Khởi tạo hội nhập để bắt đầu quy trình tiếp nhận hoặc bàn giao."
    >
      <template #action>
        <div style="display: flex; gap: 8px; flex-wrap: wrap; justify-content: center">
          <BaseButton v-if="search || statusFilter !== 'all'" variant="secondary" size="sm" @click="resetFilters">Xóa bộ lọc</BaseButton>
          <BaseButton v-if="canManageOb" size="sm" @click="openCreate">Khởi tạo hội nhập</BaseButton>
        </div>
      </template>
    </EmptyState>

    <DataTable
      v-else
      :columns="activeColumns"
      :rows="filteredRows"
      :selected-key="detail?.id ?? null"
      @row-click="openDetail"
    >
      <template #cell-employee_name="{ row }">
        <div class="cell-primary">{{ row.employee_name || row.full_name || '—' }}</div>
        <div class="faint cell-sub">{{ row.template_name || 'Quy trình chuẩn' }}</div>
      </template>
      <template #cell-start_date="{ value }"><span class="mono">{{ formatDate(value) }}</span></template>
      <template #cell-pct="{ row }">
        <span class="tabular">{{ row.pct != null ? `${row.pct}%` : '—' }}</span>
      </template>
      <template #cell-status="{ value }">
        <StatusChip :tone="statusTone(value)">{{ statusLabel(value) }}</StatusChip>
      </template>
    </DataTable>

    <!-- Ngăn chi tiết quy trình hội nhập -->
    <DetailDrawer :open="drawerOpen" :title="detail?.employee_name || detail?.name || 'Chi tiết hội nhập'" @close="drawerOpen = false">
      <template #header>
        <div>
          <h3 style="font-size: 16.5px; font-weight: 700; margin: 0">{{ detail?.employee_name || detail?.name || 'Chi tiết hội nhập' }}</h3>
          <div v-if="detail" style="display: flex; align-items: center; gap: 8px; margin-top: 6px; flex-wrap: wrap">
            <span class="faint">{{ detail.template_name || detail.kind || 'Hội nhập' }}</span>
            <StatusChip v-if="detail.status" :tone="statusTone(detail.status)">{{ statusLabel(detail.status) }}</StatusChip>
          </div>
        </div>
      </template>

      <SkeletonBlock v-if="detailLoading" :count="3" :height="48" />
      <div v-else-if="detail">
        <div class="kv-list">
          <div class="kv"><span class="kv-k">Mẫu áp dụng</span><span class="kv-v">{{ detail.template_name || detail.name || '—' }}</span></div>
          <div v-if="detail.start_date" class="kv"><span class="kv-k">Ngày bắt đầu</span><span class="kv-v mono">{{ formatDate(detail.start_date) }}</span></div>
          <div v-if="detail.probation_end" class="kv"><span class="kv-k">Hạn thử việc</span><span class="kv-v mono">{{ formatDate(detail.probation_end) }}</span></div>
          <div v-if="detail.pct != null" class="kv"><span class="kv-k">Tiến độ</span><span class="kv-v tabular">{{ detail.pct }}%</span></div>
          <div v-if="detail.note || detail.description" class="kv"><span class="kv-k">Ghi chú</span><span class="kv-v">{{ detail.note || detail.description }}</span></div>
        </div>

        <div v-if="detail.items?.length" style="margin-top: 20px">
          <div class="sec-kicker">Danh mục đầu việc</div>
          <div class="ob-items">
            <div v-for="it in detail.items" :key="it.id" class="ob-item">
              <div style="flex: 1; min-width: 0">
                <strong>{{ it.title }}</strong>
                <div class="faint">Hạn: {{ formatDate(it.due_date) }} · {{ itemStatusLabel(it.status) }}</div>
              </div>
              <div style="display: flex; gap: 6px; flex-wrap: wrap">
                <BaseButton v-if="it.can?.start" size="sm" variant="secondary" :loading="acting" @click="itemAct(it.id, 'start')">Bắt đầu</BaseButton>
                <BaseButton v-if="it.can?.done" size="sm" variant="ok" :loading="acting" @click="itemAct(it.id, 'done')">Hoàn tất</BaseButton>
                <BaseButton v-if="it.can?.skip" size="sm" variant="ghost" :loading="acting" @click="itemAct(it.id, 'skip')">Bỏ qua</BaseButton>
              </div>
            </div>
          </div>
        </div>
      </div>

      <template #footer>
        <template v-if="detail?.can?.cancel">
          <BaseButton variant="danger" size="sm" :loading="acting" @click="cancelProcess">Hủy quy trình</BaseButton>
        </template>
        <span v-else class="faint">Thao tác đầu việc theo thẩm quyền từ backend</span>
      </template>
    </DetailDrawer>

    <!-- Modal khởi tạo quy trình -->
    <BaseModal :open="createOpen" title="Khởi tạo quy trình hội nhập" @close="createOpen = false">
      <form id="ob-create-form" @submit.prevent="submitCreate">
        <div class="field-group">
          <label for="ob-emp">Nhân sự áp dụng *</label>
          <NSelect v-model:value="form.employee_id" filterable :options="userOptions" placeholder="Chọn nhân sự..." :input-props="{ id: 'ob-emp' }" />
        </div>
        <div class="field-group">
          <label for="ob-tpl">Mẫu quy trình *</label>
          <NSelect v-model:value="form.template_id" :options="templateOptions" placeholder="Chọn mẫu checklist..." :input-props="{ id: 'ob-tpl' }" />
        </div>
        <div class="field-row">
          <div class="field-group">
            <label for="ob-start">Ngày bắt đầu *</label>
            <NInput v-model:value="form.start_date" placeholder="" :input-props="{ id: 'ob-start', type: 'date', required: true }" />
          </div>
          <div class="field-group">
            <label for="ob-prob">Hạn thử việc</label>
            <NInput v-model:value="form.probation_end" placeholder="" :input-props="{ id: 'ob-prob', type: 'date' }" />
          </div>
        </div>
        <div class="field-group" style="margin-bottom: 0">
          <label for="ob-note">Ghi chú</label>
          <NInput v-model:value="form.note" type="textarea" :autosize="{ minRows: 3, maxRows: 5 }" placeholder="Thông tin bàn giao bổ sung..." :input-props="{ id: 'ob-note' }" />
        </div>
      </form>
      <template #footer>
        <BaseButton variant="ghost" @click="createOpen = false">Hủy</BaseButton>
        <BaseButton type="submit" form="ob-create-form" :loading="creating">Khởi tạo</BaseButton>
      </template>
    </BaseModal>
  </div>
</template>

<script setup>
import { computed, onMounted, reactive, ref, watch } from 'vue';
import { NInput, NSelect } from 'naive-ui';
import { api } from '@/api/client';
import { useAuthStore } from '@/stores/auth';
import { useToastStore } from '@/stores/toast';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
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

const activeTab = ref('processes');
const search = ref('');
const statusFilter = ref('all');
const loading = ref(false);
const loadError = ref('');

const processes = ref([]);
const templates = ref([]);
const counts = ref({});
const users = ref([]);
const metaCanManage = ref(null);
const canManageOb = computed(() => {
  if (auth.previewMode) return true;
  if (typeof metaCanManage.value === 'boolean') return metaCanManage.value;
  return auth.hasPerm('onboarding.manage');
});

const drawerOpen = ref(false);
const detailLoading = ref(false);
const detail = ref(null);
const acting = ref(false);

const createOpen = ref(false);
const creating = ref(false);
const form = reactive({ employee_id: null, template_id: null, start_date: '', probation_end: '', note: '' });

const navTabs = computed(() => [
  { key: 'processes', label: 'Đợt đang chạy', count: counts.value.all || null },
  { key: 'mine', label: 'Đầu việc tôi giữ', count: counts.value.mine || null },
  { key: 'templates', label: 'Mẫu checklist' }
]);

const statusOptions = [
  { label: 'Mọi trạng thái', value: 'all' },
  { label: 'Đang chạy', value: 'active' },
  { label: 'Hoàn thành', value: 'done' },
  { label: 'Đã hủy', value: 'cancelled' }
];

const procColumns = [
  { key: 'employee_name', label: 'Nhân sự / Mẫu quy trình' },
  { key: 'department_name', label: 'Phòng ban' },
  { key: 'start_date', label: 'Ngày bắt đầu' },
  { key: 'pct', label: 'Tiến độ', align: 'right', width: '100px' },
  { key: 'status', label: 'Trạng thái' }
];

const tplColumns = [
  { key: 'name', label: 'Tên mẫu quy trình' },
  { key: 'kind', label: 'Phân loại' },
  { key: 'status', label: 'Trạng thái' }
];

const activeColumns = computed(() => (activeTab.value === 'templates' ? tplColumns : procColumns));
const activeCount = computed(() => processes.value.filter((p) => p.status === 'active').length);

const userOptions = computed(() => users.value.map((u) => ({ label: u.full_name || u.username, value: u.id })));
const templateOptions = computed(() => templates.value.map((t) => ({ label: t.name, value: t.id })));

const filteredRows = computed(() => {
  const list = activeTab.value === 'templates' ? templates.value : processes.value;
  const q = search.value.trim().toLowerCase();
  return list.filter((r) => {
    if (activeTab.value !== 'templates' && statusFilter.value !== 'all' && r.status !== statusFilter.value) return false;
    if (!q) return true;
    return JSON.stringify(r).toLowerCase().includes(q);
  });
});

function statusLabel(s) {
  return ({ active: 'Đang chạy', done: 'Hoàn thành', cancelled: 'Đã hủy', 1: 'Đang áp dụng' })[s] || s || 'Đang áp dụng';
}
function statusTone(s) {
  return ({ active: 'doing', done: 'done', cancelled: 'cancelled' })[s] || 'done';
}
function itemStatusLabel(s) {
  return ({ open: 'Đang mở', pending: 'Chờ thực hiện', done: 'Đã xong', skipped: 'Bỏ qua' })[s] || s || '—';
}
function formatDate(s) {
  if (!s) return '—';
  const p = String(s).slice(0, 10).split('-');
  return p.length === 3 ? `${p[2]}/${p[1]}/${p[0]}` : s;
}
function resetFilters() {
  search.value = '';
  statusFilter.value = 'all';
}

function loadSample() {
  counts.value = { all: 1, mine: 1, me: 0 };
  templates.value = [{ id: 1, name: 'Quy trình tiếp nhận cán bộ mới (mẫu)', kind: 'onboard', status: 'active' }];
  users.value = [{ id: 1, full_name: 'Nhân sự mẫu C' }];
  processes.value = [
    {
      id: 1,
      employee_name: 'Nhân sự mẫu C (phi-PII)',
      department_name: 'Phòng KT-DA',
      template_name: 'Quy trình tiếp nhận cán bộ mới (mẫu)',
      start_date: '2026-12-01',
      pct: 67,
      status: 'active',
      can: { cancel: true },
      items: [
        { id: 11, title: 'Cấp tài khoản hệ thống & thư điện tử', due_date: '2026-12-02', status: 'done', can: {} },
        { id: 12, title: 'Bàn giao trang thiết bị làm việc', due_date: '2026-12-05', status: 'open', can: { done: true, skip: true } }
      ]
    }
  ];
}

async function loadTab() {
  loadError.value = '';
  loading.value = true;
  if (auth.previewMode) {
    loadSample();
    loading.value = false;
    return;
  }
  try {
    if (activeTab.value === 'templates') {
      const res = await api.get('/api/onboarding/templates');
      templates.value = Array.isArray(res) ? res : (res?.items || []);
    } else {
      const scope = activeTab.value === 'mine' ? '?scope=mine' : '';
      const res = await api.get(`/api/onboarding/processes${scope}`);
      processes.value = Array.isArray(res) ? res : (res?.items || []);
    }
  } catch (e) {
    loadError.value = e?.message || 'Không tải được dữ liệu hội nhập';
  } finally {
    loading.value = false;
  }
}

async function loadAll() {
  if (auth.previewMode) {
    loadSample();
    return;
  }
  api.get('/api/onboarding/counts').then((c) => { if (c) counts.value = c; }).catch(() => {});
  api.get('/api/onboarding/meta').then((m) => { if (typeof m?.can_manage === 'boolean') metaCanManage.value = m.can_manage; }).catch(() => {});
  api.get('/api/onboarding/templates').then((t) => { templates.value = Array.isArray(t) ? t : (t?.items || []); }).catch(() => {});
  await loadTab();
}

async function openDetail(row) {
  drawerOpen.value = true;
  if (auth.previewMode || activeTab.value === 'templates') {
    detail.value = row;
    return;
  }
  detailLoading.value = true;
  try {
    detail.value = await api.get(`/api/onboarding/processes/${row.id}`);
  } catch {
    detail.value = row;
  } finally {
    detailLoading.value = false;
  }
}

async function openCreate() {
  createOpen.value = true;
  if (auth.previewMode) return;
  try {
    const res = await api.get('/api/_platform/users');
    users.value = Array.isArray(res) ? res : (res?.users || res?.items || []);
  } catch {
    users.value = [];
  }
}

async function submitCreate() {
  if (auth.previewMode) {
    createOpen.value = false;
    toast.push('Chế độ xem mẫu: đã mô phỏng khởi tạo.', 'ok');
    return;
  }
  if (!form.employee_id || !form.template_id) {
    toast.push('Vui lòng chọn nhân sự và mẫu quy trình.', 'danger');
    return;
  }
  creating.value = true;
  try {
    await api.post('/api/onboarding/processes', {
      employee_id: form.employee_id,
      template_id: form.template_id,
      start_date: form.start_date || undefined,
      probation_end: form.probation_end || undefined,
      note: form.note || undefined
    });
    toast.push('Đã khởi tạo quy trình hội nhập', 'ok');
    createOpen.value = false;
    form.note = '';
    await loadAll();
  } catch (e) {
    toast.push(e?.message || 'Không khởi tạo được quy trình', 'danger');
  } finally {
    creating.value = false;
  }
}

async function itemAct(iid, act) {
  if (auth.previewMode) {
    toast.push('Chế độ xem mẫu: đã cập nhật đầu mục.', 'ok');
    return;
  }
  acting.value = true;
  try {
    await api.post(`/api/onboarding/items/${iid}/${act}`, {});
    toast.push('Đã cập nhật đầu việc hội nhập', 'ok');
    if (detail.value?.id) await openDetail({ id: detail.value.id });
    await loadTab();
  } catch (e) {
    toast.push(e?.message || 'Không cập nhật được đầu việc', 'danger');
  } finally {
    acting.value = false;
  }
}

async function cancelProcess() {
  if (!detail.value?.id || auth.previewMode) {
    if (auth.previewMode) { drawerOpen.value = false; toast.push('Chế độ xem mẫu: đã hủy.', 'ok'); }
    return;
  }
  acting.value = true;
  try {
    await api.post(`/api/onboarding/processes/${detail.value.id}/cancel`, {});
    toast.push('Đã hủy quy trình hội nhập', 'ok');
    drawerOpen.value = false;
    await loadAll();
  } catch (e) {
    toast.push(e?.message || 'Không hủy được quy trình', 'danger');
  } finally {
    acting.value = false;
  }
}

watch(activeTab, loadTab);
onMounted(loadAll);
</script>

<style scoped>
.stat-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 14px; margin-bottom: 18px; }
.filter-sel { width: 190px; }
.cell-primary { font-weight: 600; color: var(--ink); }
.cell-sub { margin-top: 2px; }
.kv-list { display: flex; flex-direction: column; }
.kv { display: flex; gap: 14px; padding: 10px 0; border-bottom: 1px solid var(--border); font-size: 13.5px; }
.kv-k { width: 120px; flex-shrink: 0; color: var(--ink-faint); font-weight: 500; }
.kv-v { flex: 1; color: var(--ink); }
.sec-kicker { font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.06em; color: var(--ink-faint); margin-bottom: 10px; }
.ob-items { display: flex; flex-direction: column; gap: 8px; }
.ob-item { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; padding: 10px 12px; border-radius: var(--r-sm); background: var(--surface-2); border: 1px solid var(--border); }
@media (max-width: 1023px) { .stat-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
@media (max-width: 560px) { .stat-grid { grid-template-columns: 1fr; } .filter-sel { width: 100%; } }
</style>
