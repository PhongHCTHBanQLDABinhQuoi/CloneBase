<template>
  <div>
    <PageHeader
      title="Quy trình nghiệp vụ"
      subtitle="Điều phối phiếu quy trình nhiều bước, chuyển tiếp, trả lại, giám sát hạn bước và mẫu chuẩn"
      badge="workflow"
    >
      <template #actions>
        <BaseButton variant="secondary" size="sm" :loading="loading" @click="loadAll">
          <AppIcon name="refresh" :size="15" />
          <span>Tải lại</span>
        </BaseButton>
        <BaseButton @click="openCreate">
          <AppIcon name="plus" :size="16" />
          <span>Khởi tạo phiếu</span>
        </BaseButton>
      </template>
    </PageHeader>

    <div class="stat-grid">
      <StatTile label="Tổng phiếu quy trình" :value="jobs.length" icon="workflow" tone="accent" hint="Trong phạm vi xem" />
      <StatTile label="Đang xử lý" :value="activeCount" icon="clock" tone="doing" hint="Đang luân chuyển bước" />
      <StatTile label="Hoàn thành" :value="doneCount" icon="check" tone="ok" hint="Đã kết thúc luồng" />
      <StatTile label="Mẫu quy trình" :value="templates.length" icon="list" tone="info" hint="Luồng chuẩn hóa" />
    </div>

    <SubNav v-model="activeTab" :tabs="navTabs" aria-label="Phân mục quy trình" />

    <FilterBar v-model="search" placeholder="Tìm mã phiếu, tiêu đề, tên quy trình...">
      <NSelect v-if="activeTab !== 'templates'" v-model:value="statusFilter" :options="statusOptions" aria-label="Lọc trạng thái" class="filter-sel" />
    </FilterBar>

    <div v-if="loadError" class="error-banner" role="alert">
      <span><strong>Không tải được dữ liệu quy trình:</strong> {{ loadError }}</span>
      <BaseButton variant="secondary" size="sm" @click="loadTab">Thử lại</BaseButton>
    </div>

    <SkeletonBlock v-else-if="loading" :count="4" :height="58" />

    <EmptyState
      v-else-if="!filteredRows.length"
      icon="workflow"
      :title="search || statusFilter !== 'all' ? 'Không có phiếu phù hợp' : 'Chưa có phiếu quy trình nào'"
      description="Nhấn Khởi tạo phiếu để mở luồng xử lý từ mẫu quy trình có sẵn."
    >
      <template #action>
        <div style="display: flex; gap: 8px; flex-wrap: wrap; justify-content: center">
          <BaseButton v-if="search || statusFilter !== 'all'" variant="secondary" size="sm" @click="resetFilters">Xóa bộ lọc</BaseButton>
          <BaseButton size="sm" @click="openCreate">Khởi tạo phiếu</BaseButton>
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
      <template #cell-title="{ row }">
        <div class="cell-primary">{{ row.title || row.name }}</div>
        <div class="faint cell-sub">{{ row.code || `#${row.id}` }}{{ row.template_name ? ` · ${row.template_name}` : '' }}</div>
      </template>
      <template #cell-step_due_at="{ value }"><span class="mono">{{ formatDate(value) }}</span></template>
      <template #cell-status="{ row }">
        <div style="display: flex; gap: 6px; flex-wrap: wrap">
          <StatusChip :tone="statusTone(row.status)">{{ row.status_label || statusLabel(row.status) }}</StatusChip>
          <StatusChip v-if="row.urgent" tone="danger">Khẩn</StatusChip>
        </div>
      </template>
    </DataTable>

    <DetailDrawer :open="drawerOpen" :title="detail?.title || detail?.name || 'Chi tiết quy trình'" @close="drawerOpen = false">
      <template #header>
        <div>
          <h3 style="font-size: 16.5px; font-weight: 700; margin: 0">{{ detail?.title || detail?.name || 'Chi tiết quy trình' }}</h3>
          <div v-if="detail" style="display: flex; align-items: center; gap: 8px; margin-top: 6px; flex-wrap: wrap">
            <span class="mono">{{ detail.code || `#${detail.id}` }}</span>
            <StatusChip v-if="detail.status" :tone="statusTone(detail.status)">{{ detail.status_label || statusLabel(detail.status) }}</StatusChip>
          </div>
        </div>
      </template>

      <SkeletonBlock v-if="detailLoading" :count="3" :height="48" />
      <div v-else-if="detail">
        <div class="kv-list">
          <div v-if="detail.template_name" class="kv"><span class="kv-k">Quy trình</span><span class="kv-v">{{ detail.template_name }}</span></div>
          <div v-if="detail.step?.name" class="kv"><span class="kv-k">Bước hiện tại</span><span class="kv-v">Bước {{ detail.step.step_no }} · {{ detail.step.name }}</span></div>
          <div v-if="detail.step_due_at" class="kv"><span class="kv-k">Hạn bước</span><span class="kv-v mono">{{ formatDate(detail.step_due_at) }}</span></div>
          <div v-if="detail.description" class="kv"><span class="kv-k">Mô tả</span><span class="kv-v">{{ detail.description }}</span></div>
        </div>

        <div v-if="detail.history?.length" style="margin-top: 20px">
          <div class="sec-kicker">Lịch sử luân chuyển</div>
          <div class="hist-list">
            <div v-for="(h, i) in detail.history" :key="i" class="hist-row">
              <span class="hist-dot" aria-hidden="true"></span>
              <div class="hist-content">
                <div class="hist-actor">
                  <b>{{ h.action }}</b>
                  <span class="mono">{{ String(h.created_at || '').slice(0, 16).replace('T', ' ') }}</span>
                </div>
                <div v-if="h.text || h.note" class="hist-note">{{ h.text || h.note }}</div>
              </div>
            </div>
          </div>
        </div>
      </div>

      <template #footer>
        <template v-if="detail && activeTab !== 'templates' && detail.status === 'active' && canActWorkflow">
          <BaseButton variant="ok" size="sm" :loading="acting" @click="doJobAct('forward')">
            <AppIcon name="check" :size="15" />
            <span>Chuyển bước kế</span>
          </BaseButton>
          <BaseButton variant="secondary" size="sm" :loading="acting" @click="doJobAct('back')">Trả bước trước</BaseButton>
          <BaseButton v-if="detail.step?.is_final" variant="accent" size="sm" :loading="acting" @click="doJobAct('complete')">Hoàn tất</BaseButton>
          <BaseButton variant="danger" size="sm" :loading="acting" @click="doJobAct('cancel')">Hủy phiếu</BaseButton>
        </template>
        <span v-else class="faint">Thao tác bước được kiểm soát thẩm quyền trên máy chủ</span>
      </template>
    </DetailDrawer>

    <BaseModal :open="createOpen" title="Khởi tạo phiếu quy trình" @close="createOpen = false">
      <form id="wf-create-form" @submit.prevent="submitCreate">
        <div class="field-group">
          <label for="wf-tpl">Mẫu quy trình *</label>
          <NSelect v-model:value="form.template_id" :options="templateOptions" placeholder="Chọn quy trình áp dụng..." :input-props="{ id: 'wf-tpl' }" />
        </div>
        <div class="field-group">
          <label for="wf-title">Tiêu đề phiếu *</label>
          <NInput v-model:value="form.title" placeholder="VD: Thẩm định hồ sơ thanh toán đợt 1" :input-props="{ id: 'wf-title', required: true }" />
        </div>
        <div class="field-group" style="margin-bottom: 0">
          <label for="wf-desc">Nội dung khởi tạo</label>
          <NInput v-model:value="form.description" type="textarea" :autosize="{ minRows: 3, maxRows: 5 }" placeholder="Ghi chú hồ sơ đính kèm..." :input-props="{ id: 'wf-desc' }" />
        </div>
      </form>
      <template #footer>
        <BaseButton variant="ghost" @click="createOpen = false">Hủy</BaseButton>
        <BaseButton type="submit" form="wf-create-form" :loading="creating">Khởi tạo</BaseButton>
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

const activeTab = ref('jobs');
const search = ref('');
const statusFilter = ref('all');
const loading = ref(false);
const loadError = ref('');

const jobs = ref([]);
const templates = ref([]);

const drawerOpen = ref(false);
const detailLoading = ref(false);
const detail = ref(null);
const acting = ref(false);

const createOpen = ref(false);
const creating = ref(false);
const form = reactive({ template_id: null, title: '', description: '' });

const navTabs = computed(() => [
  { key: 'jobs', label: 'Tất cả phiếu', count: jobs.value.length || null },
  { key: 'mine', label: 'Phiếu của tôi' },
  { key: 'templates', label: 'Mẫu quy trình' }
]);

const statusOptions = [
  { label: 'Mọi trạng thái', value: 'all' },
  { label: 'Đang xử lý', value: 'active' },
  { label: 'Hoàn thành', value: 'done' },
  { label: 'Thất bại', value: 'failed' },
  { label: 'Đã hủy', value: 'cancelled' }
];

const jobColumns = [
  { key: 'title', label: 'Hồ sơ quy trình' },
  { key: 'step_due_at', label: 'Hạn bước' },
  { key: 'status', label: 'Trạng thái' }
];

const tplColumns = [
  { key: 'name', label: 'Tên mẫu quy trình' },
  { key: 'code_prefix', label: 'Tiền tố mã' },
  { key: 'status', label: 'Trạng thái' }
];

const activeColumns = computed(() => (activeTab.value === 'templates' ? tplColumns : jobColumns));
const activeCount = computed(() => jobs.value.filter((j) => j.status === 'active').length);
const doneCount = computed(() => jobs.value.filter((j) => j.status === 'done').length);
const templateOptions = computed(() => templates.value.map((t) => ({ label: t.name, value: t.id })));
const canActWorkflow = computed(() => {
  if (auth.previewMode) return true;
  if (!detail.value) return false;
  if (detail.value.perm?.act === false) return false;
  return !auth.user?.id || detail.value.assignee_id === auth.user.id || detail.value.created_by === auth.user.id || auth.hasPerm('workflow.manage');
});

const filteredRows = computed(() => {
  const list = activeTab.value === 'templates' ? templates.value : jobs.value;
  const q = search.value.trim().toLowerCase();
  return list.filter((r) => {
    if (activeTab.value !== 'templates' && statusFilter.value !== 'all' && r.status !== statusFilter.value) return false;
    if (!q) return true;
    return JSON.stringify(r).toLowerCase().includes(q);
  });
});

function statusLabel(s) {
  return ({ active: 'Đang xử lý', done: 'Hoàn thành', failed: 'Thất bại', cancelled: 'Đã hủy' })[s] || s || 'Hoạt động';
}
function statusTone(s) {
  return ({ active: 'doing', done: 'done', failed: 'danger', cancelled: 'cancelled' })[s] || 'done';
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
  templates.value = [{ id: 1, name: 'Quy trình thanh quyết toán 4 bước (mẫu)', code_prefix: 'QT-TT', status: 'done' }];
  jobs.value = [
    {
      id: 1,
      code: 'QT-TT-2026-0004',
      title: 'Thẩm định dự toán gói tư vấn khảo sát (mẫu)',
      template_name: 'Quy trình thanh quyết toán 4 bước',
      step_due_at: '2026-12-18',
      status: 'active',
      step: { step_no: 2, name: 'Kiểm tra hồ sơ kỹ thuật', is_final: false },
      history: [{ action: 'Khởi tạo phiếu', created_at: '2026-12-11T09:00', text: 'Chuyển bước 2' }]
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
      const res = await api.get('/api/workflow/templates');
      templates.value = Array.isArray(res) ? res : (res?.items || []);
    } else {
      const qs = activeTab.value === 'mine' ? '?mine=1' : '';
      const res = await api.get(`/api/workflow/jobs${qs}`);
      jobs.value = Array.isArray(res) ? res : (res?.items || []);
    }
  } catch (e) {
    loadError.value = e?.message || 'Không tải được dữ liệu quy trình';
  } finally {
    loading.value = false;
  }
}

async function loadAll() {
  if (auth.previewMode) {
    loadSample();
    return;
  }
  api.get('/api/workflow/templates').then((t) => { templates.value = Array.isArray(t) ? t : (t?.items || []); }).catch(() => {});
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
    detail.value = await api.get(`/api/workflow/jobs/${row.id}`);
  } catch {
    detail.value = row;
  } finally {
    detailLoading.value = false;
  }
}

function openCreate() {
  createOpen.value = true;
  if (!form.template_id && templates.value.length) form.template_id = templates.value[0].id;
}

async function submitCreate() {
  if (auth.previewMode) {
    createOpen.value = false;
    toast.push('Chế độ xem mẫu: đã đóng.', 'ok');
    return;
  }
  if (!form.template_id || !form.title.trim()) {
    toast.push('Vui lòng chọn mẫu quy trình và nhập tiêu đề.', 'danger');
    return;
  }
  creating.value = true;
  try {
    await api.post('/api/workflow/jobs', { template_id: form.template_id, title: form.title.trim(), description: form.description || undefined });
    toast.push('Đã khởi tạo phiếu quy trình', 'ok');
    createOpen.value = false;
    form.title = '';
    form.description = '';
    await loadAll();
  } catch (e) {
    toast.push(e?.message || 'Không tạo được phiếu', 'danger');
  } finally {
    creating.value = false;
  }
}

async function doJobAct(act) {
  if (!detail.value?.id) return;
  if (auth.previewMode) {
    drawerOpen.value = false;
    toast.push('Chế độ xem mẫu: đã mô phỏng chuyển bước.', 'ok');
    return;
  }
  acting.value = true;
  try {
    await api.post(`/api/workflow/jobs/${detail.value.id}/${act}`, {});
    toast.push('Đã cập nhật phiếu quy trình', 'ok');
    drawerOpen.value = false;
    await loadTab();
  } catch (e) {
    toast.push(e?.message || 'Thao tác không thành công', 'danger');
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
.hist-list { display: flex; flex-direction: column; gap: 12px; position: relative; padding-left: 16px; }
.hist-list::before { content: ''; position: absolute; left: 5px; top: 6px; bottom: 6px; width: 1.5px; background: var(--border-strong); }
.hist-row { position: relative; }
.hist-dot { position: absolute; left: -15px; top: 5px; width: 9px; height: 9px; border-radius: 50%; background: var(--accent); }
.hist-actor { display: flex; gap: 8px; font-size: 13px; }
.hist-note { font-size: 13px; color: var(--ink-soft); margin-top: 2px; }
@media (max-width: 1023px) { .stat-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
@media (max-width: 560px) { .stat-grid { grid-template-columns: 1fr; } .filter-sel { width: 100%; } }
</style>
