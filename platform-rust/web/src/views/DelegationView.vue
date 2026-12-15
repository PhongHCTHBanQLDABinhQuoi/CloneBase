<template>
  <div>
    <PageHeader
      title="Ủy quyền xử lý"
      subtitle="Ủy quyền ký duyệt đề xuất, đơn nghỉ phép hoặc xử lý quy trình trong thời gian công tác / nghỉ phép"
      badge="delegation"
    >
      <template #actions>
        <BaseButton variant="secondary" size="sm" :loading="loading" @click="loadAll">
          <AppIcon name="refresh" :size="15" />
          <span>Tải lại</span>
        </BaseButton>
        <BaseButton @click="openCreate">
          <AppIcon name="plus" :size="16" />
          <span>Tạo ủy quyền</span>
        </BaseButton>
      </template>
    </PageHeader>

    <div class="stat-grid">
      <StatTile label="Tổng lượt ủy quyền" :value="rows.length" icon="key" tone="accent" hint="Trong phạm vi xem" />
      <StatTile label="Đang hiệu lực" :value="currentRows.length" icon="check" tone="ok" hint="Có thể thực thi ngay" />
      <StatTile label="Tôi ủy quyền" :value="givenCount" icon="send" tone="info" hint="Đã giao xử lý thay" />
      <StatTile label="Tôi được nhận" :value="receivedCount" icon="inbox" tone="warn" hint="Đang thay mặt duyệt" />
    </div>

    <SubNav v-model="activeTab" :tabs="navTabs" aria-label="Phân mục ủy quyền" />

    <FilterBar v-model="search" placeholder="Tìm người ủy quyền, người nhận, phạm vi...">
      <NSelect v-model:value="statusFilter" :options="statusOptions" aria-label="Lọc trạng thái" class="filter-sel" />
    </FilterBar>

    <div v-if="loadError" class="error-banner" role="alert">
      <span><strong>Không tải được dữ liệu ủy quyền:</strong> {{ loadError }}</span>
      <BaseButton variant="secondary" size="sm" @click="loadTab">Thử lại</BaseButton>
    </div>

    <SkeletonBlock v-else-if="loading" :count="4" :height="58" />

    <EmptyState
      v-else-if="!filteredRows.length"
      icon="key"
      :title="search || statusFilter !== 'all' ? 'Không có bản ghi phù hợp' : 'Chưa có ủy quyền nào'"
      description="Tạo ủy quyền tạm thời khi đi công tác hoặc nghỉ phép."
    >
      <template #action>
        <div style="display: flex; gap: 8px; flex-wrap: wrap; justify-content: center">
          <BaseButton v-if="search || statusFilter !== 'all'" variant="secondary" size="sm" @click="resetFilters">Xóa bộ lọc</BaseButton>
          <BaseButton size="sm" @click="openCreate">Tạo ủy quyền</BaseButton>
        </div>
      </template>
    </EmptyState>

    <DataTable
      v-else
      :columns="columns"
      :rows="filteredRows"
      :selected-key="detail?.id ?? null"
      @row-click="openDetail"
    >
      <template #cell-delegate_name="{ row }">
        <div class="cell-primary">{{ row.delegate_name || row.delegatee_name || '—' }}</div>
        <div class="faint cell-sub">Từ: {{ row.principal_name || row.delegator_name || '—' }}</div>
      </template>
      <template #cell-scope_text="{ row }">
        <span>{{ formatScopes(row) }}</span>
      </template>
      <template #cell-span="{ row }">
        <span class="mono">{{ formatDate(row.start_at) }} → {{ formatDate(row.end_at) }}</span>
      </template>
      <template #cell-state="{ row }">
        <StatusChip :tone="statusTone(row.state || row.status)">{{ statusLabel(row.state || row.status) }}</StatusChip>
      </template>
    </DataTable>

    <DetailDrawer :open="drawerOpen" title="Chi tiết ủy quyền" @close="drawerOpen = false">
      <template #header>
        <div>
          <h3 style="font-size: 16.5px; font-weight: 700; margin: 0">Ủy quyền: {{ detail?.delegate_name || detail?.delegatee_name || '—' }}</h3>
          <div v-if="detail" style="display: flex; align-items: center; gap: 8px; margin-top: 6px">
            <StatusChip :tone="statusTone(detail.state || detail.status)">{{ statusLabel(detail.state || detail.status) }}</StatusChip>
          </div>
        </div>
      </template>

      <SkeletonBlock v-if="detailLoading" :count="3" :height="48" />
      <div v-else-if="detail" class="kv-list">
        <div class="kv"><span class="kv-k">Người ủy quyền</span><span class="kv-v">{{ detail.principal_name || detail.delegator_name || '—' }}</span></div>
        <div class="kv"><span class="kv-k">Người nhận</span><span class="kv-v">{{ detail.delegate_name || detail.delegatee_name || '—' }}</span></div>
        <div class="kv"><span class="kv-k">Từ ngày</span><span class="kv-v mono">{{ formatDate(detail.start_at) }}</span></div>
        <div class="kv"><span class="kv-k">Đến ngày</span><span class="kv-v mono">{{ formatDate(detail.end_at) }}</span></div>
        <div class="kv"><span class="kv-k">Phạm vi</span><span class="kv-v">{{ formatScopes(detail) }}</span></div>
        <div v-if="detail.note" class="kv"><span class="kv-k">Lý do / Ghi chú</span><span class="kv-v">{{ detail.note }}</span></div>
        <div v-if="detail.cancel_reason" class="kv"><span class="kv-k">Lý do thu hồi</span><span class="kv-v">{{ detail.cancel_reason }}</span></div>
      </div>

      <template #footer>
        <BaseButton v-if="detail?.can_cancel || detail?.perm?.cancel" variant="danger" size="sm" :loading="acting" @click="openCancelModal">
          Thu hồi ủy quyền
        </BaseButton>
        <span v-else class="faint">Quyền thu hồi kiểm soát từ máy chủ</span>
      </template>
    </DetailDrawer>

    <BaseModal :open="cancelModalOpen" title="Thu hồi ủy quyền" width="420px" @close="cancelModalOpen = false">
      <div class="field-group" style="margin-bottom: 0">
        <label for="dl-cancel-reason">Lý do thu hồi (tùy chọn)</label>
        <NInput v-model:value="cancelReason" type="textarea" :autosize="{ minRows: 2, maxRows: 4 }" placeholder="Nhập lý do thu hồi..." :input-props="{ id: 'dl-cancel-reason' }" />
      </div>
      <template #footer>
        <BaseButton variant="ghost" @click="cancelModalOpen = false">Đóng</BaseButton>
        <BaseButton variant="danger" :loading="acting" @click="cancelDelegation">Xác nhận thu hồi</BaseButton>
      </template>
    </BaseModal>

    <BaseModal :open="createOpen" title="Tạo ủy quyền xử lý" @close="createOpen = false">
      <form id="dl-create-form" @submit.prevent="submitCreate">
        <div class="field-group">
          <label for="dl-user">Người nhận ủy quyền *</label>
          <NSelect v-model:value="form.delegate_id" filterable :options="userOptions" placeholder="Chọn cán bộ tiếp nhận..." :input-props="{ id: 'dl-user' }" />
        </div>
        <div class="field-group">
          <label for="dl-scopes">Phạm vi ủy quyền *</label>
          <NSelect v-model:value="form.scopes" multiple :options="scopeOptions" placeholder="Chọn phân hệ được ủy quyền..." :input-props="{ id: 'dl-scopes' }" />
        </div>
        <div class="field-row">
          <div class="field-group">
            <label for="dl-start">Từ ngày</label>
            <NInput v-model:value="form.start_at" placeholder="" :input-props="{ id: 'dl-start', type: 'date' }" />
          </div>
          <div class="field-group">
            <label for="dl-end">Đến ngày *</label>
            <NInput v-model:value="form.end_at" placeholder="" :input-props="{ id: 'dl-end', type: 'date', required: true }" />
          </div>
        </div>
        <div class="field-group" style="margin-bottom: 0">
          <label for="dl-note">Lý do / Ghi chú</label>
          <NInput v-model:value="form.note" type="textarea" :autosize="{ minRows: 3, maxRows: 5 }" placeholder="VD: Đi công tác hiện trường từ ngày..." :input-props="{ id: 'dl-note' }" />
        </div>
      </form>
      <template #footer>
        <BaseButton variant="ghost" @click="createOpen = false">Hủy</BaseButton>
        <BaseButton type="submit" form="dl-create-form" :loading="creating">Xác nhận ủy quyền</BaseButton>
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

const activeTab = ref('all');
const search = ref('');
const statusFilter = ref('all');
const loading = ref(false);
const loadError = ref('');

const rows = ref([]);
const currentRows = ref([]);
const users = ref([]);
const metaScopes = ref([]);

const drawerOpen = ref(false);
const detailLoading = ref(false);
const detail = ref(null);
const acting = ref(false);
const cancelModalOpen = ref(false);
const cancelReason = ref('');
const createOpen = ref(false);
const creating = ref(false);
const form = reactive({ delegate_id: null, scopes: ['requests', 'timeoff'], start_at: '', end_at: '', note: '' });

const navTabs = computed(() => [
  { key: 'all', label: 'Tất cả ủy quyền', count: rows.value.length || null },
  { key: 'current', label: 'Đang hiệu lực', count: currentRows.value.length || null }
]);

const statusOptions = [
  { label: 'Mọi trạng thái', value: 'all' },
  { label: 'Đang hiệu lực', value: 'active' },
  { label: 'Chưa đến hạn', value: 'upcoming' },
  { label: 'Đã hết hạn', value: 'expired' },
  { label: 'Đã thu hồi', value: 'cancelled' }
];

const DEFAULT_SCOPES = [
  { label: 'Đề xuất – Phê duyệt', value: 'requests' },
  { label: 'Nghỉ phép – Công tác', value: 'timeoff' },
  { label: 'Quy trình', value: 'workflow' }
];

const scopeOptions = computed(() => {
  if (!metaScopes.value.length) return DEFAULT_SCOPES;
  return metaScopes.value;
});

const SCOPE_LABELS = computed(() => {
  const map = { requests: 'Đề xuất – Phê duyệt', timeoff: 'Nghỉ phép – Công tác', workflow: 'Quy trình' };
  for (const s of scopeOptions.value) map[s.value] = s.label;
  return map;
});

const columns = [
  { key: 'delegate_name', label: 'Người nhận / Người ủy quyền' },
  { key: 'scope_text', label: 'Phạm vi' },
  { key: 'span', label: 'Thời hạn' },
  { key: 'state', label: 'Trạng thái' }
];

const userOptions = computed(() => users.value.map((u) => ({ label: u.full_name || u.username, value: u.id })));
const givenCount = computed(() => rows.value.filter((r) => r.principal_id === auth.user?.id).length);
const receivedCount = computed(() => rows.value.filter((r) => r.delegate_id === auth.user?.id).length);

const filteredRows = computed(() => {
  const list = activeTab.value === 'current' ? currentRows.value : rows.value;
  const q = search.value.trim().toLowerCase();
  return list.filter((r) => {
    const st = r.state || r.status;
    if (statusFilter.value !== 'all' && st !== statusFilter.value) return false;
    if (!q) return true;
    return JSON.stringify(r).toLowerCase().includes(q);
  });
});

function formatScopes(row) {
  if (row?.scope_text) return row.scope_text;
  const arr = Array.isArray(row?.scopes) ? row.scopes : [];
  return arr.map((s) => SCOPE_LABELS.value[s] || s).join(', ') || '—';
}
function statusLabel(s) {
  return ({ active: 'Đang hiệu lực', upcoming: 'Chưa hiệu lực', expired: 'Hết hạn', cancelled: 'Đã thu hồi' })[s] || s || '—';
}
function statusTone(s) {
  return ({ active: 'done', upcoming: 'info', expired: 'todo', cancelled: 'cancelled' })[s] || 'todo';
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
  users.value = [{ id: 2, full_name: 'Phó trưởng phòng mẫu (phi-PII)' }];
  rows.value = [
    { id: 1, principal_name: 'Trưởng phòng mẫu', delegate_name: 'Phó phòng mẫu', scope_text: 'Đề xuất, Nghỉ phép', start_at: '2026-12-14', end_at: '2026-12-18', note: 'Đi công tác (mẫu)', status: 'active', perm: { cancel: true } }
  ];
  currentRows.value = [...rows.value];
}

function normalizeCurrent(r) {
  if (Array.isArray(r)) return r;
  if (r?.given || r?.received) return [...(r.given || []), ...(r.received || [])];
  return r?.delegations || r?.items || [];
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
    if (activeTab.value === 'current') {
      const res = await api.get('/api/delegation/current');
      currentRows.value = normalizeCurrent(res);
    } else {
      const res = await api.get('/api/delegation');
      rows.value = Array.isArray(res) ? res : (res?.delegations || res?.items || []);
    }
  } catch (e) {
    loadError.value = e?.message || 'Không tải được dữ liệu ủy quyền';
  } finally {
    loading.value = false;
  }
}

async function loadAll() {
  if (auth.previewMode) {
    loadSample();
    return;
  }
  api.get('/api/delegation/meta').then((m) => {
    if (Array.isArray(m?.scopes)) {
      metaScopes.value = m.scopes.map((s) => (Array.isArray(s) ? { value: s[0], label: s[1] } : { value: s.code || s.value || s.key, label: s.label || s.name || s.value }));
    } else if (m?.scopes && typeof m.scopes === 'object') {
      metaScopes.value = Object.entries(m.scopes).map(([value, label]) => ({ value, label }));
    }
  }).catch(() => {});
  api.get('/api/delegation/current').then((r) => { currentRows.value = normalizeCurrent(r); }).catch(() => {});
  await loadTab();
}

async function openDetail(row) {
  drawerOpen.value = true;
  if (auth.previewMode) {
    detail.value = row;
    return;
  }
  detailLoading.value = true;
  try {
    detail.value = await api.get(`/api/delegation/${row.id}`);
  } catch {
    detail.value = row;
  } finally {
    detailLoading.value = false;
  }
}

function openCancelModal() {
  cancelReason.value = '';
  cancelModalOpen.value = true;
}

async function cancelDelegation() {
  if (!detail.value?.id) return;
  if (auth.previewMode) {
    cancelModalOpen.value = false;
    drawerOpen.value = false;
    toast.push('Chế độ xem mẫu: đã thu hồi ủy quyền.', 'ok');
    return;
  }
  acting.value = true;
  try {
    await api.post(`/api/delegation/${detail.value.id}/cancel`, cancelReason.value.trim() ? { reason: cancelReason.value.trim() } : {});
    toast.push('Đã thu hồi ủy quyền', 'ok');
    cancelModalOpen.value = false;
    drawerOpen.value = false;
    await loadAll();
  } catch (e) {
    toast.push(e?.status === 401 ? 'Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại.' : (e?.message || 'Không thu hồi được ủy quyền'), 'danger');
  } finally {
    acting.value = false;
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
    toast.push('Chế độ xem mẫu: đã đóng.', 'ok');
    return;
  }
  if (!form.delegate_id || !form.end_at || !form.scopes.length) {
    toast.push('Vui lòng chọn người nhận, phạm vi và ngày kết thúc.', 'danger');
    return;
  }
  creating.value = true;
  try {
    await api.post('/api/delegation', {
      delegate_id: form.delegate_id,
      scopes: form.scopes,
      start_at: form.start_at || undefined,
      end_at: form.end_at,
      note: form.note || undefined
    });
    toast.push('Đã tạo ủy quyền mới', 'ok');
    createOpen.value = false;
    form.note = '';
    await loadAll();
  } catch (e) {
    toast.push(e?.status === 401 ? 'Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại.' : (e?.message || 'Không tạo được ủy quyền'), 'danger');
  } finally {
    creating.value = false;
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
.kv-k { width: 130px; flex-shrink: 0; color: var(--ink-faint); font-weight: 500; }
.kv-v { flex: 1; color: var(--ink); }
@media (max-width: 1023px) { .stat-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
@media (max-width: 560px) { .stat-grid { grid-template-columns: 1fr; } .filter-sel { width: 100%; } }
</style>
