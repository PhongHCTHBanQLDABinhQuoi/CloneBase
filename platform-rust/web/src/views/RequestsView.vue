<template>
  <div>
    <PageHeader
      title="Đề xuất &amp; Tờ trình"
      subtitle="Lập đề xuất theo biểu mẫu chuẩn, trình duyệt nhiều cấp và theo dõi tiến độ xử lý"
      badge="requests"
    >
      <template #actions>
        <BaseButton variant="secondary" size="sm" :loading="loading" @click="loadAll">
          <AppIcon name="refresh" :size="15" />
          <span>Tải lại</span>
        </BaseButton>
        <BaseButton @click="openCreate">
          <AppIcon name="plus" :size="16" />
          <span>Tạo đề xuất</span>
        </BaseButton>
      </template>
    </PageHeader>

    <div class="stat-grid">
      <StatTile label="Đề xuất của tôi" :value="counts.mine ?? rows.length" icon="send" tone="accent" hint="Đang theo dõi" />
      <StatTile label="Cần tôi duyệt" :value="counts.todo ?? 0" icon="clock" tone="warn" hint="Đang chờ ý kiến" />
      <StatTile label="Đang theo dõi" :value="counts.following ?? 0" icon="eye" tone="info" hint="Phối hợp xem" />
      <StatTile label="Loại đề xuất" :value="types.length" icon="list" tone="ok" hint="Biểu mẫu sẵn có" />
    </div>

    <SubNav v-model="activeTab" :tabs="navTabs" aria-label="Phân mục đề xuất" />

    <FilterBar v-model="search" placeholder="Tìm theo mã phiếu, tiêu đề, người gửi...">
      <NSelect v-model:value="statusFilter" :options="statusOptions" aria-label="Lọc trạng thái" class="filter-sel" />
    </FilterBar>

    <div v-if="loadError" class="error-banner" role="alert">
      <span><strong>Không tải được danh sách đề xuất:</strong> {{ loadError }}</span>
      <BaseButton variant="secondary" size="sm" @click="loadRequests">Thử lại</BaseButton>
    </div>

    <SkeletonBlock v-else-if="loading" :count="4" :height="60" />

    <EmptyState
      v-else-if="!filteredRows.length"
      icon="send"
      :title="search || statusFilter !== 'all' ? 'Không có đề xuất khớp bộ lọc' : 'Chưa có đề xuất nào'"
      description="Tạo đề xuất mới từ danh mục biểu mẫu chuẩn của cơ quan."
    >
      <template #action>
        <div style="display: flex; gap: 8px; flex-wrap: wrap; justify-content: center">
          <BaseButton v-if="search || statusFilter !== 'all'" variant="secondary" size="sm" @click="resetFilters">Xóa bộ lọc</BaseButton>
          <BaseButton size="sm" @click="openCreate">Tạo đề xuất</BaseButton>
        </div>
      </template>
    </EmptyState>

    <DataTable v-else :columns="columns" :rows="filteredRows" :selected-key="detail?.id ?? null" @row-click="openDetail">
      <template #cell-title="{ row }">
        <div class="cell-primary">{{ row.title }}</div>
        <div class="faint cell-sub">{{ row.code || `#${row.id}` }} · {{ row.type_name || 'Đề xuất' }}</div>
      </template>
      <template #cell-created_at="{ value }"><span class="mono">{{ formatDate(value) }}</span></template>
      <template #cell-status="{ value }">
        <StatusChip :tone="statusTone(value)">{{ statusLabel(value) }}</StatusChip>
      </template>
    </DataTable>

    <DetailDrawer :open="drawerOpen" :title="detail?.title || 'Chi tiết đề xuất'" @close="drawerOpen = false">
      <template #header>
        <div>
          <h3 style="font-size: 17px; font-weight: 700; margin: 0">{{ detail?.title || 'Chi tiết đề xuất' }}</h3>
          <div v-if="detail" style="display: flex; align-items: center; gap: 8px; margin-top: 6px">
            <span class="mono">{{ detail.code || `#${detail.id}` }}</span>
            <StatusChip :tone="statusTone(detail.status)">{{ statusLabel(detail.status) }}</StatusChip>
          </div>
        </div>
      </template>

      <SkeletonBlock v-if="detailLoading" :count="3" :height="48" />
      <div v-else-if="detail" class="kv-list">
        <div class="kv"><span class="kv-k">Loại đề xuất</span><span class="kv-v">{{ detail.type_name || '—' }}</span></div>
        <div class="kv"><span class="kv-k">Người đề xuất</span><span class="kv-v">{{ detail.requester_name || detail.user_name || '—' }}</span></div>
        <div class="kv"><span class="kv-k">Ngày tạo</span><span class="kv-v mono">{{ formatDate(detail.created_at) }}</span></div>
        <div v-if="detail.data?.note || detail.note || detail.summary" class="kv"><span class="kv-k">Nội dung</span><span class="kv-v">{{ detail.data?.note || detail.note || detail.summary }}</span></div>
      </div>

      <template #footer>
        <template v-if="detail?.perm">
          <BaseButton v-if="canSubmit" variant="accent" size="sm" :loading="acting" @click="doAction('submit')">Gửi duyệt</BaseButton>
          <BaseButton v-if="canDecide" variant="ok" size="sm" :loading="acting" @click="doAction('approve')">Phê duyệt</BaseButton>
          <BaseButton v-if="canDecide" variant="warn" size="sm" :loading="acting" @click="doAction('return')">Trả lại</BaseButton>
          <BaseButton v-if="canDecide" variant="danger" size="sm" :loading="acting" @click="doAction('reject')">Từ chối</BaseButton>
          <BaseButton v-if="detail.perm.cancel" variant="ghost" size="sm" :loading="acting" @click="doAction('cancel')">Hủy phiếu</BaseButton>
          <span v-if="!canSubmit && !canDecide && !detail.perm.cancel" class="faint">Chỉ xem theo phạm vi quyền</span>
        </template>
      </template>
    </DetailDrawer>

    <BaseModal :open="createOpen" title="Tạo đề xuất mới" @close="createOpen = false">
      <form id="req-create-form" @submit.prevent="submitCreate">
        <div class="field-group">
          <label for="rq-type">Loại đề xuất *</label>
          <NSelect v-model:value="form.type_id" :options="types" label-field="name" value-field="id" placeholder="Chọn loại đề xuất" />
        </div>
        <div class="field-group">
          <label for="rq-title">Tiêu đề đề xuất *</label>
          <NInput v-model:value="form.title" placeholder="VD: Đề xuất cấp bổ sung văn phòng phẩm quý IV" :input-props="{ id: 'rq-title', required: true }" />
        </div>
        <div class="field-group" style="margin-bottom: 0">
          <label for="rq-note">Nội dung trình duyệt *</label>
          <NInput v-model:value="form.note" type="textarea" :autosize="{ minRows: 3, maxRows: 5 }" placeholder="Trình bày rõ lý do và căn cứ..." :input-props="{ id: 'rq-note', required: true }" />
        </div>
      </form>
      <template #footer>
        <BaseButton variant="ghost" @click="createOpen = false">Hủy</BaseButton>
        <BaseButton type="submit" form="req-create-form" :loading="creating">Gửi đề xuất</BaseButton>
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

const activeTab = ref('mine');
const search = ref('');
const statusFilter = ref('all');
const loading = ref(false);
const loadError = ref('');

const rows = ref([]);
const counts = ref({ mine: 0, todo: 0, following: 0 });
const types = ref([]);
const drawerOpen = ref(false);
const detailLoading = ref(false);
const detail = ref(null);
const acting = ref(false);
const createOpen = ref(false);
const creating = ref(false);
const form = reactive({ type_id: 1, title: '', note: '' });

const navTabs = computed(() => [
  { key: 'mine', label: 'Của tôi' },
  { key: 'todo', label: 'Cần tôi duyệt', count: counts.value.todo || null },
  { key: 'following', label: 'Theo dõi' },
  { key: 'all', label: 'Tất cả' }
]);

const statusOptions = [
  { label: 'Mọi trạng thái', value: 'all' },
  { label: 'Nháp', value: 'draft' },
  { label: 'Chờ duyệt', value: 'pending' },
  { label: 'Đã duyệt', value: 'approved' },
  { label: 'Từ chối', value: 'rejected' }
];

const columns = [
  { key: 'title', label: 'Đề xuất / Loại phiếu' },
  { key: 'requester_name', label: 'Người lập' },
  { key: 'created_at', label: 'Ngày lập' },
  { key: 'status', label: 'Trạng thái' }
];

const filteredRows = computed(() => {
  const q = search.value.trim().toLowerCase();
  return rows.value.filter((r) => {
    if (statusFilter.value !== 'all' && r.status !== statusFilter.value) return false;
    if (!q) return true;
    return `${r.code || ''} ${r.title || ''} ${r.requester_name || ''}`.toLowerCase().includes(q);
  });
});

const STATUS_MAP = {
  draft: ['Nháp', 'todo'],
  pending: ['Chờ duyệt', 'review'],
  approved: ['Đã duyệt', 'done'],
  rejected: ['Từ chối', 'danger'],
  returned: ['Trả lại', 'review'],
  cancelled: ['Đã hủy', 'cancelled']
};

function statusLabel(s) { return (STATUS_MAP[s] && STATUS_MAP[s][0]) || s || '—'; }
function statusTone(s) { return (STATUS_MAP[s] && STATUS_MAP[s][1]) || 'todo'; }
function formatDate(s) { if (!s) return '—'; const p = String(s).slice(0, 10).split('-'); return p.length === 3 ? `${p[2]}/${p[1]}/${p[0]}` : s; }
function resetFilters() { search.value = ''; statusFilter.value = 'all'; }

const canSubmit = computed(() => !!(detail.value?.perm?.submit || (detail.value?.perm?.edit && ['draft', 'returned'].includes(detail.value?.status))));
const canDecide = computed(() => !!(detail.value?.perm?.approve || (detail.value?.perm?.act && detail.value?.status === 'pending')));

function loadSample() {
  counts.value = { mine: 2, todo: 1, following: 1 };
  types.value = [{ id: 1, name: 'Đề xuất mua sắm / cấp phát' }, { id: 2, name: 'Đề xuất thanh toán công tác phí' }];
  rows.value = [
    { id: 1, code: 'DX-2026-011', title: 'Đề xuất cấp vật tư văn phòng tháng 12 (mẫu)', type_name: 'Mua sắm / cấp phát', requester_name: 'Nhân sự mẫu A', created_at: '2026-12-11', status: 'pending', note: 'Phục vụ hồ sơ quyết toán cuối năm.', perm: { approve: true, return: true, reject: true } },
    { id: 2, code: 'DX-2026-009', title: 'Thanh toán công tác phí kiểm tra hiện trường (mẫu)', type_name: 'Công tác phí', requester_name: 'Chế độ xem mẫu', created_at: '2026-12-09', status: 'approved', note: 'Đã kiểm tra chứng từ đính kèm.', perm: {} }
  ];
}

async function loadRequests() {
  loadError.value = '';
  loading.value = true;
  if (auth.previewMode) { loadSample(); loading.value = false; return; }
  try {
    const res = await api.get(`/api/requests?scope=${activeTab.value}`);
    rows.value = Array.isArray(res) ? res : (res?.requests || res?.items || []);
  } catch (e) {
    loadError.value = e?.message || 'Không tải được đề xuất';
    rows.value = [];
  } finally {
    loading.value = false;
  }
}

async function loadAll() {
  if (auth.previewMode) { loadSample(); return; }
  const [cRes, tRes] = await Promise.allSettled([api.get('/api/requests/counts'), api.get('/api/requests/types')]);
  if (cRes.status === 'fulfilled' && cRes.value) counts.value = cRes.value;
  if (tRes.status === 'fulfilled' && tRes.value) {
    types.value = tRes.value.types || tRes.value.items || [];
    if (types.value.length) form.type_id = types.value[0].id;
  }
  await loadRequests();
}

async function openDetail(row) {
  drawerOpen.value = true;
  if (auth.previewMode) { detail.value = row; return; }
  detailLoading.value = true;
  try {
    detail.value = await api.get(`/api/requests/${row.id}`);
  } catch {
    detail.value = row;
  } finally {
    detailLoading.value = false;
  }
}

function openCreate() {
  createOpen.value = true;
}

async function doAction(act) {
  if (!detail.value) return;
  if (auth.previewMode) { toast.push('Chế độ xem mẫu: đã mô phỏng cập nhật.', 'ok'); drawerOpen.value = false; return; }
  acting.value = true;
  try {
    await api.post(`/api/requests/${detail.value.id}/${act}`, {});
    toast.push('Đã cập nhật đề xuất', 'ok');
    drawerOpen.value = false;
    await loadAll();
  } catch (e) {
    toast.push(e?.message || 'Không thực hiện được', 'danger');
  } finally {
    acting.value = false;
  }
}

async function submitCreate() {
  if (auth.previewMode) { createOpen.value = false; toast.push('Chế độ xem mẫu: đã đóng.'); return; }
  if (!form.title.trim()) return;
  creating.value = true;
  try {
    const created = await api.post('/api/requests', { type_id: form.type_id, title: form.title, data: { note: form.note } });
    if (created?.id) {
      await api.post(`/api/requests/${created.id}/submit`, {});
    }
    toast.push('Đã gửi đề xuất', 'ok');
    createOpen.value = false;
    form.title = '';
    form.note = '';
    await loadAll();
  } catch (e) {
    toast.push(e?.message || 'Không tạo được đề xuất', 'danger');
  } finally {
    creating.value = false;
  }
}

watch(activeTab, loadRequests);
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
@media (max-width: 1023px) { .stat-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
@media (max-width: 560px) { .stat-grid { grid-template-columns: 1fr; } .filter-sel { width: 100%; } }
</style>
