<template>
  <div>
    <PageHeader
      title="Công việc &amp; Dự án"
      subtitle="Theo dõi đầu việc được giao, checklist nghiệm thu, tiến độ và phê duyệt hoàn thành"
      badge="tasks"
    >
      <template #actions>
        <BaseButton variant="secondary" size="sm" :loading="loading" @click="loadAll">
          <AppIcon name="refresh" :size="15" />
          <span>Tải lại</span>
        </BaseButton>
        <BaseButton v-if="canCreateTask" @click="openCreate">
          <AppIcon name="plus" :size="16" />
          <span>Giao việc mới</span>
        </BaseButton>
      </template>
    </PageHeader>

    <div class="stat-grid">
      <StatTile label="Việc của tôi" :value="counts.mine ?? rows.length" icon="tasks" tone="accent" hint="Đang phụ trách" />
      <StatTile label="Tôi đã giao" :value="counts.assigned ?? 0" icon="send" tone="info" hint="Theo dõi phối hợp" />
      <StatTile label="Việc nhóm / phòng" :value="counts.team ?? reviewCount" icon="clock" tone="warn" hint="Nhân sự trực thuộc" />
      <StatTile label="Dự án đang mở" :value="projects.length" icon="kanban" tone="ok" hint="Danh mục dự án" />
    </div>

    <SubNav v-model="activeTab" :tabs="navTabs" aria-label="Phân mục công việc" />

    <template v-if="activeTab === 'projects'">
      <div v-if="loadError" class="error-banner" role="alert" style="margin-bottom: 16px">
        <span><strong>Không tải được danh sách dự án:</strong> {{ loadError }}</span>
        <BaseButton variant="secondary" size="sm" @click="loadAll">Thử lại</BaseButton>
      </div>
      <SkeletonBlock v-else-if="loading" :count="3" :height="58" />
      <EmptyState v-else-if="!projects.length" icon="kanban" title="Chưa có dự án nào" description="Tạo dự án để gom nhóm các đầu việc chuyên môn." />
      <DataTable v-else :columns="projCols" :rows="projects" :clickable="false">
        <template #cell-status="{ value }">
          <StatusChip :tone="value === 'done' ? 'done' : 'doing'">{{ value === 'done' ? 'Hoàn tất' : 'Đang triển khai' }}</StatusChip>
        </template>
      </DataTable>
    </template>

    <template v-else>
      <FilterBar v-model="search" placeholder="Tìm theo mã việc, tiêu đề, người xử lý...">
        <NSelect v-model:value="statusFilter" :options="statusOptions" aria-label="Lọc trạng thái" class="filter-sel" />
      </FilterBar>

      <div v-if="loadError" class="error-banner" role="alert">
        <span><strong>Không tải được danh sách công việc:</strong> {{ loadError }}</span>
        <BaseButton variant="secondary" size="sm" @click="loadTasks">Thử lại</BaseButton>
      </div>

      <SkeletonBlock v-else-if="loading" :count="4" :height="60" />

      <EmptyState
        v-else-if="!filteredRows.length"
        icon="tasks"
        :title="search || statusFilter !== 'all' ? 'Không tìm thấy công việc phù hợp' : 'Chưa có công việc nào trong mục này'"
        description="Tạo đầu việc mới hoặc thay đổi bộ lọc trạng thái."
      >
        <template #action>
          <div style="display: flex; gap: 8px; flex-wrap: wrap; justify-content: center">
            <BaseButton v-if="search || statusFilter !== 'all'" variant="secondary" size="sm" @click="resetFilters">Xóa bộ lọc</BaseButton>
            <BaseButton v-if="canCreateTask" size="sm" @click="openCreate">Giao việc mới</BaseButton>
          </div>
        </template>
      </EmptyState>

      <DataTable v-else :columns="columns" :rows="filteredRows" :selected-key="detail?.id ?? null" @row-click="openDetail">
        <template #cell-title="{ row }">
          <div class="cell-primary">{{ row.title }}</div>
          <div class="faint cell-sub">{{ row.code || `#${row.id}` }} · {{ row.assignee_name || 'Chưa gán' }}</div>
        </template>
        <template #cell-due_date="{ value }"><span class="mono">{{ formatDate(value) }}</span></template>
        <template #cell-status="{ value }">
          <StatusChip :tone="statusTone(value)">{{ statusLabel(value) }}</StatusChip>
        </template>
      </DataTable>
    </template>

    <DetailDrawer :open="drawerOpen" :title="detail?.title || 'Chi tiết công việc'" @close="drawerOpen = false">
      <template #header>
        <div>
          <h3 style="font-size: 17px; font-weight: 700; margin: 0">{{ detail?.title || 'Chi tiết công việc' }}</h3>
          <div v-if="detail" style="display: flex; align-items: center; gap: 8px; margin-top: 6px">
            <span class="mono">{{ detail.code || `#${detail.id}` }}</span>
            <StatusChip :tone="statusTone(detail.status)">{{ statusLabel(detail.status) }}</StatusChip>
          </div>
        </div>
      </template>

      <SkeletonBlock v-if="detailLoading" :count="3" :height="48" />
      <div v-else-if="detail">
        <div class="kv-list">
          <div class="kv"><span class="kv-k">Người thực hiện</span><span class="kv-v">{{ detail.assignee_name || '—' }}</span></div>
          <div class="kv"><span class="kv-k">Người giao</span><span class="kv-v">{{ detail.assigner_name || detail.creator_name || '—' }}</span></div>
          <div class="kv"><span class="kv-k">Hạn hoàn thành</span><span class="kv-v mono">{{ formatDate(detail.due_date) }}</span></div>
          <div v-if="detail.description" class="kv"><span class="kv-k">Mô tả</span><span class="kv-v">{{ detail.description }}</span></div>
        </div>

        <div v-if="detail.checklist?.length" style="margin-top: 20px">
          <div class="sec-kicker">Danh mục kiểm tra</div>
          <div class="chk-list">
            <div v-for="c in detail.checklist" :key="c.id" class="chk-item">
              <NCheckbox :checked="!!c.done" @update:checked="(val) => toggleCheck(c, val)">
                <span :class="{ 'chk-done': c.done }">{{ c.content || c.title }}</span>
              </NCheckbox>
            </div>
          </div>
        </div>
      </div>

      <template #footer>
        <template v-if="detail?.perm">
          <BaseButton v-if="canStart" variant="secondary" size="sm" :loading="acting" @click="doTaskAction('start')">Bắt đầu làm</BaseButton>
          <BaseButton v-if="canSubmit" variant="accent" size="sm" :loading="acting" @click="openActionPrompt('submit')">Nộp duyệt</BaseButton>
          <BaseButton v-if="detail.perm.manage" variant="secondary" size="sm" :loading="acting" @click="openEdit(detail)">Chỉnh sửa</BaseButton>
          <BaseButton v-if="canApprove" variant="ok" size="sm" :loading="acting" @click="openActionPrompt('approve')">Duyệt xong</BaseButton>
          <BaseButton v-if="canApprove" variant="warn" size="sm" :loading="acting" @click="openActionPrompt('return')">Trả lại</BaseButton>
          <BaseButton v-if="canCancel" variant="danger" size="sm" :loading="acting" @click="openActionPrompt('cancel')">Hủy việc</BaseButton>
          <BaseButton v-if="detail.perm.manage" variant="ghost" size="sm" :loading="acting" @click="confirmDeleteOpen = true">Xóa</BaseButton>
          <span v-if="!canStart && !canSubmit && !canApprove && !canCancel && !detail.perm.manage" class="faint">Chỉ xem theo phạm vi quyền</span>
        </template>
      </template>
    </DetailDrawer>

    <BaseModal :open="confirmDeleteOpen" title="Xác nhận xóa công việc" width="420px" @close="confirmDeleteOpen = false">
      <p style="margin: 0; color: var(--ink-soft)">Bạn có chắc muốn xóa công việc <strong>{{ detail?.title }}</strong>?</p>
      <template #footer>
        <BaseButton variant="ghost" @click="confirmDeleteOpen = false">Đóng</BaseButton>
        <BaseButton variant="danger" :loading="acting" @click="deleteTask">Xóa công việc</BaseButton>
      </template>
    </BaseModal>

    <BaseModal :open="actionModal.open" :title="actionModalTitle" width="460px" @close="actionModal.open = false">
      <div v-if="actionModal.act === 'approve'" class="field-group">
        <label for="tk-act-quality">Đánh giá chất lượng *</label>
        <NSelect v-model:value="actionModal.quality" :options="[{ label: 'Đạt yêu cầu', value: 'dat' }, { label: 'Không đạt', value: 'khong_dat' }]" :input-props="{ id: 'tk-act-quality' }" />
      </div>
      <div class="field-group" style="margin-bottom: 0">
        <label for="tk-act-note">{{ actionModalLabel }}</label>
        <NInput v-model:value="actionModal.text" type="textarea" :autosize="{ minRows: 3, maxRows: 5 }" placeholder="Nhập nội dung chi tiết..." :input-props="{ id: 'tk-act-note' }" />
      </div>
      <template #footer>
        <BaseButton variant="ghost" @click="actionModal.open = false">Đóng</BaseButton>
        <BaseButton :variant="actionModal.act === 'approve' ? 'ok' : (actionModal.act === 'submit' ? 'accent' : 'danger')" :loading="acting" @click="confirmActionPrompt">Xác nhận</BaseButton>
      </template>
    </BaseModal>

    <BaseModal :open="createOpen" :title="editingId ? 'Chỉnh sửa công việc' : 'Giao việc mới'" @close="closeForm">
      <form id="task-create-form" @submit.prevent="submitCreate">
        <div class="field-group">
          <label for="tk-title">Tiêu đề công việc *</label>
          <NInput v-model:value="form.title" placeholder="Nhập tên đầu việc cần thực hiện..." :input-props="{ id: 'tk-title', required: true }" />
        </div>
        <div class="field-row">
          <div v-if="!editingId" class="field-group">
            <label for="tk-assignee">Người chủ trì thực hiện *</label>
            <NSelect v-model:value="form.assignee_id" filterable :options="userOptions" placeholder="Chọn cán bộ thực hiện..." :input-props="{ id: 'tk-assignee' }" />
          </div>
          <div class="field-group">
            <label for="tk-priority">Mức ưu tiên</label>
            <NSelect v-model:value="form.priority" :options="priorityOptions" :input-props="{ id: 'tk-priority' }" />
          </div>
        </div>
        <div class="field-row">
          <div class="field-group">
            <label for="tk-proj">Thuộc dự án</label>
            <NSelect v-model:value="form.project_id" clearable :options="projects" label-field="name" value-field="id" placeholder="Không gắn dự án" />
          </div>
          <div class="field-group">
            <label for="tk-due">Hạn hoàn thành</label>
            <NInput v-model:value="form.due_date" placeholder="" :input-props="{ id: 'tk-due', type: 'date' }" />
          </div>
        </div>
        <div class="field-group" style="margin-bottom: 0">
          <label for="tk-desc">Mô tả yêu cầu</label>
          <NInput v-model:value="form.description" type="textarea" :autosize="{ minRows: 3, maxRows: 5 }" placeholder="Mô tả tiêu chí nghiệm thu..." :input-props="{ id: 'tk-desc' }" />
        </div>
      </form>
      <template #footer>
        <BaseButton variant="ghost" @click="closeForm">Hủy</BaseButton>
        <BaseButton type="submit" form="task-create-form" :loading="creating">{{ editingId ? 'Lưu thay đổi' : 'Tạo công việc' }}</BaseButton>
      </template>
    </BaseModal>
  </div>
</template>

<script setup>
import { computed, onMounted, reactive, ref, watch } from 'vue';
import { NCheckbox, NInput, NSelect } from 'naive-ui';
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

const activeTab = ref('mine');
const search = ref('');
const statusFilter = ref('all');
const loading = ref(false);
const loadError = ref('');

const rows = ref([]);
const counts = ref({ mine: 0, assigned: 0, team: 0 });
const projects = ref([]);
const users = ref([]);
const drawerOpen = ref(false);
const detailLoading = ref(false);
const detail = ref(null);
const acting = ref(false);
const confirmDeleteOpen = ref(false);
const actionModal = reactive({ open: false, act: 'submit', quality: 'dat', text: '' });
const createOpen = ref(false);
const editingId = ref(null);
const creating = ref(false);
const form = reactive({ title: '', assignee_id: null, priority: 'normal', project_id: null, due_date: '', description: '' });

const canCreateTask = computed(() => !!(auth.previewMode || auth.user?.is_admin || !Array.isArray(auth.user?.perms) || auth.hasPerm('tasks.create')));
const userOptions = computed(() => users.value.map((u) => ({ label: u.full_name || u.username, value: u.id })));
const reviewCount = computed(() => rows.value.filter((t) => t.status === 'review').length);

const priorityOptions = [
  { label: 'Thấp', value: 'low' },
  { label: 'Bình thường', value: 'normal' },
  { label: 'Cao', value: 'high' },
  { label: 'Khẩn cấp', value: 'urgent' }
];

const actionModalTitle = computed(() => ({
  submit: 'Nộp báo cáo kết quả công việc',
  approve: 'Nghiệm thu hoàn thành công việc',
  return: 'Trả lại yêu cầu làm lại',
  cancel: 'Hủy công việc'
})[actionModal.act] || 'Xác nhận');

const actionModalLabel = computed(() => ({
  submit: 'Báo cáo kết quả thực hiện *',
  approve: 'Nhận xét chất lượng (tùy chọn)',
  return: 'Lý do trả lại *',
  cancel: 'Lý do hủy công việc'
})[actionModal.act] || 'Ghi chú');

const navTabs = computed(() => [
  { key: 'mine', label: 'Của tôi', count: counts.value.mine || null },
  { key: 'assigned', label: 'Tôi giao', count: counts.value.assigned || null },
  { key: 'review', label: 'Chờ duyệt' },
  { key: 'all', label: 'Tất cả' },
  { key: 'projects', label: 'Dự án' }
]);

const statusOptions = [
  { label: 'Mọi trạng thái', value: 'all' },
  { label: 'Chưa làm', value: 'todo' },
  { label: 'Đang làm', value: 'doing' },
  { label: 'Chờ duyệt', value: 'review' },
  { label: 'Hoàn thành', value: 'done' },
  { label: 'Đã hủy', value: 'cancelled' }
];

const columns = [
  { key: 'title', label: 'Công việc / Người xử lý' },
  { key: 'project_name', label: 'Dự án' },
  { key: 'due_date', label: 'Hạn mốc' },
  { key: 'status', label: 'Trạng thái' }
];

const projCols = [
  { key: 'name', label: 'Tên dự án' },
  { key: 'owner_name', label: 'Phụ trách' },
  { key: 'status', label: 'Trạng thái' }
];

const filteredRows = computed(() => {
  const q = search.value.trim().toLowerCase();
  return rows.value.filter((t) => {
    if (statusFilter.value !== 'all' && t.status !== statusFilter.value) return false;
    if (!q) return true;
    return `${t.code || ''} ${t.title || ''} ${t.assignee_name || ''}`.toLowerCase().includes(q);
  });
});

const STATUS_MAP = {
  todo: ['Chưa làm', 'todo'],
  doing: ['Đang làm', 'doing'],
  review: ['Chờ duyệt', 'review'],
  done: ['Hoàn thành', 'done'],
  cancelled: ['Đã hủy', 'cancelled']
};

function statusLabel(s) { return (STATUS_MAP[s] && STATUS_MAP[s][0]) || s || '—'; }
function statusTone(s) { return (STATUS_MAP[s] && STATUS_MAP[s][1]) || 'todo'; }
function formatDate(s) { if (!s) return '—'; const p = String(s).slice(0, 10).split('-'); return p.length === 3 ? `${p[2]}/${p[1]}/${p[0]}` : s; }
function resetFilters() { search.value = ''; statusFilter.value = 'all'; }

const canStart = computed(() => !!(detail.value?.perm?.start || (detail.value?.perm?.work && detail.value?.status === 'todo')));
const canSubmit = computed(() => !!(detail.value?.perm?.submit || (detail.value?.perm?.work && detail.value?.status === 'doing')));
const canApprove = computed(() => !!(detail.value?.perm?.approve && (auth.previewMode || detail.value?.status === 'review')));
const canCancel = computed(() => !!(detail.value?.perm?.cancel || (detail.value?.perm?.manage && !['done', 'cancelled'].includes(detail.value?.status))));

function loadSample() {
  counts.value = { mine: 2, assigned: 1, team: 1 };
  users.value = [{ id: 1, full_name: 'Nhân sự mẫu A' }, { id: 2, full_name: 'Nhân sự mẫu B' }];
  projects.value = [{ id: 1, name: 'Số hóa hồ sơ hành chính (mẫu)', owner_name: 'Phòng HC-TH', status: 'doing' }];
  rows.value = [
    { id: 1, code: 'CV-2026-01', title: 'Tổng hợp báo cáo tiến độ tuần 50 (mẫu)', project_name: 'Số hóa hồ sơ', assignee_name: 'Nhân sự mẫu A', creator_name: 'Trưởng phòng mẫu', due_date: '2026-12-15', status: 'doing', description: 'Tổng hợp số liệu báo cáo lãnh đạo.', perm: { submit: true, cancel: false }, checklist: [{ id: 1, title: 'Rà soát số liệu phòng HC-TH', done: true }, { id: 2, title: 'Hoàn thiện phụ lục đính kèm', done: false }] },
    { id: 2, code: 'CV-2026-02', title: 'Kiểm tra danh mục thiết bị văn phòng (mẫu)', project_name: 'Nội bộ', assignee_name: 'Nhân sự mẫu B', creator_name: 'Phó phòng mẫu', due_date: '2026-12-18', status: 'review', perm: { approve: true, return: true }, checklist: [] }
  ];
}

async function loadTasks() {
  if (activeTab.value === 'projects') return;
  loadError.value = '';
  loading.value = true;
  if (auth.previewMode) { loadSample(); loading.value = false; return; }
  try {
    const qs = activeTab.value === 'review' ? 'status=review' : (activeTab.value === 'all' ? '' : `scope=${activeTab.value}`);
    const res = await api.get(`/api/tasks${qs ? `?${qs}` : ''}`);
    rows.value = Array.isArray(res) ? res : (res?.tasks || res?.items || []);
  } catch (e) {
    loadError.value = e?.message || 'Không tải được công việc';
    rows.value = [];
  } finally {
    loading.value = false;
  }
}

async function loadAll() {
  if (auth.previewMode) { loadSample(); return; }
  const [cRes, pRes] = await Promise.allSettled([api.get('/api/tasks/counts'), api.get('/api/tasks/projects')]);
  if (cRes.status === 'fulfilled' && cRes.value) counts.value = cRes.value;
  if (pRes.status === 'fulfilled' && pRes.value) projects.value = Array.isArray(pRes.value) ? pRes.value : (pRes.value.projects || pRes.value.items || []);
  await loadTasks();
}

async function openCreate() {
  editingId.value = null;
  form.title = '';
  form.priority = 'normal';
  form.project_id = null;
  form.due_date = '';
  form.description = '';
  form.assignee_id = auth.user?.id || null;
  createOpen.value = true;
  if (auth.previewMode || users.value.length) return;
  try {
    const res = await api.get('/api/_platform/users');
    users.value = Array.isArray(res) ? res : (res?.users || res?.items || []);
  } catch {
    users.value = auth.user?.id ? [{ id: auth.user.id, full_name: auth.user.full_name || auth.user.username }] : [];
  }
}

function openEdit(row) {
  editingId.value = row.id;
  form.title = row.title || '';
  form.priority = row.priority || 'normal';
  form.project_id = row.project_id ?? null;
  form.due_date = row.due_date ? String(row.due_date).slice(0, 10) : '';
  form.description = row.description || '';
  createOpen.value = true;
}

function closeForm() {
  createOpen.value = false;
  editingId.value = null;
}

async function deleteTask() {
  if (!detail.value?.id) return;
  if (auth.previewMode) {
    confirmDeleteOpen.value = false;
    drawerOpen.value = false;
    return;
  }
  acting.value = true;
  try {
    await api.del(`/api/tasks/${detail.value.id}`);
    toast.push('Đã xóa công việc', 'ok');
    confirmDeleteOpen.value = false;
    drawerOpen.value = false;
    await loadAll();
  } catch (e) {
    toast.push(e?.message || 'Không xóa được công việc', 'danger');
  } finally {
    acting.value = false;
  }
}

async function openDetail(row) {
  drawerOpen.value = true;
  if (auth.previewMode) { detail.value = row; return; }
  detailLoading.value = true;
  try {
    detail.value = await api.get(`/api/tasks/${row.id}`);
  } catch {
    detail.value = row;
  } finally {
    detailLoading.value = false;
  }
}

async function toggleCheck(c, done) {
  c.done = done;
  if (auth.previewMode) return;
  try {
    await api.put(`/api/tasks/checklist/${c.id}`, { done });
    toast.push(done ? 'Đã đánh dấu xong' : 'Đã bỏ đánh dấu', 'ok');
  } catch (e) {
    toast.push(e?.message || 'Lỗi cập nhật checklist', 'danger');
  }
}

function openActionPrompt(act) {
  actionModal.act = act;
  actionModal.quality = 'dat';
  actionModal.text = '';
  actionModal.open = true;
}

async function confirmActionPrompt() {
  const txt = actionModal.text.trim();
  if ((actionModal.act === 'submit' || actionModal.act === 'return') && !txt) {
    toast.push('Vui lòng nhập đầy đủ nội dung.', 'danger');
    return;
  }
  let body = {};
  if (actionModal.act === 'submit') body = { result: txt };
  else if (actionModal.act === 'approve') body = { quality: actionModal.quality || 'dat', note: txt || undefined };
  else body = { note: txt || 'Hủy công việc' };
  await doTaskAction(actionModal.act, body);
  actionModal.open = false;
}

async function doTaskAction(act, body = {}) {
  if (!detail.value) return;
  if (auth.previewMode) { toast.push('Chế độ xem mẫu: đã mô phỏng cập nhật.', 'ok'); drawerOpen.value = false; return; }
  acting.value = true;
  try {
    await api.post(`/api/tasks/${detail.value.id}/${act}`, body);
    toast.push('Đã cập nhật trạng thái công việc', 'ok');
    drawerOpen.value = false;
    await loadAll();
  } catch (e) {
    toast.push(e?.message || 'Không thực hiện được', 'danger');
  } finally {
    acting.value = false;
  }
}

async function submitCreate() {
  if (auth.previewMode) { closeForm(); toast.push('Chế độ xem mẫu: đã đóng.'); return; }
  if (!form.title.trim() || (!editingId.value && !form.assignee_id)) {
    toast.push('Vui lòng nhập tiêu đề và chọn người chủ trì thực hiện.', 'danger');
    return;
  }
  creating.value = true;
  try {
    if (editingId.value) {
      await api.put(`/api/tasks/${editingId.value}`, {
        title: form.title.trim(),
        priority: form.priority || 'normal',
        due_date: form.due_date || null,
        description: form.description || null
      });
      toast.push('Đã cập nhật công việc', 'ok');
      drawerOpen.value = false;
    } else {
      await api.post('/api/tasks', {
        title: form.title.trim(),
        assignee_id: form.assignee_id,
        priority: form.priority || 'normal',
        project_id: form.project_id || undefined,
        due_date: form.due_date || undefined,
        description: form.description || undefined
      });
      toast.push('Đã tạo công việc mới', 'ok');
    }
    closeForm();
    form.title = '';
    form.description = '';
    await loadAll();
  } catch (e) {
    toast.push(e?.message || 'Không lưu được công việc', 'danger');
  } finally {
    creating.value = false;
  }
}

watch(activeTab, loadTasks);
onMounted(loadAll);
</script>

<style scoped>
.stat-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 14px; margin-bottom: 18px; }
.filter-sel { width: 180px; }
.cell-primary { font-weight: 600; color: var(--ink); }
.cell-sub { margin-top: 2px; }
.kv-list { display: flex; flex-direction: column; }
.kv { display: flex; gap: 14px; padding: 10px 0; border-bottom: 1px solid var(--border); font-size: 13.5px; }
.kv-k { width: 126px; flex-shrink: 0; color: var(--ink-faint); font-weight: 500; }
.kv-v { flex: 1; color: var(--ink); }
.sec-kicker { font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.06em; color: var(--ink-faint); margin-bottom: 10px; }
.chk-list { display: flex; flex-direction: column; gap: 8px; }
.chk-item { display: flex; align-items: center; gap: 10px; font-size: 13.5px; cursor: pointer; }
.chk-done { text-decoration: line-through; color: var(--ink-faint); }
@media (max-width: 1023px) { .stat-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
@media (max-width: 560px) { .stat-grid { grid-template-columns: 1fr; } .filter-sel { width: 100%; } }
</style>
