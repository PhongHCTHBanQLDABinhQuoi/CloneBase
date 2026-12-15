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
      <StatTile label="Đang theo dõi" :value="counts.follow ?? counts.following ?? 0" icon="eye" tone="info" hint="Phối hợp xem" />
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
      <div v-else-if="detail">
        <div class="kv-list">
          <div class="kv"><span class="kv-k">Loại đề xuất</span><span class="kv-v">{{ detail.type_name || '—' }}</span></div>
          <div class="kv"><span class="kv-k">Người đề xuất</span><span class="kv-v">{{ detail.requester_name || detail.user_name || '—' }}</span></div>
          <div class="kv"><span class="kv-k">Ngày tạo</span><span class="kv-v mono">{{ formatDate(detail.submitted_at || detail.created_at) }}</span></div>
          <template v-if="detailFields.length">
            <div v-for="df in detailFields" :key="df.key" class="kv">
              <span class="kv-k">{{ df.label }}</span>
              <span class="kv-v">{{ df.value }}</span>
            </div>
          </template>
          <div v-else-if="detail.data?.note || detail.note || detail.summary" class="kv">
            <span class="kv-k">Nội dung</span>
            <span class="kv-v">{{ detail.data?.note || detail.note || detail.summary }}</span>
          </div>
          <div v-if="detail.decided_note" class="kv"><span class="kv-k">Ý kiến xử lý</span><span class="kv-v">{{ detail.decided_note }}</span></div>
        </div>

        <div v-if="detail.steps?.length" style="margin-top: 18px">
          <div class="sec-kicker">Luồng phê duyệt</div>
          <div class="step-list">
            <div v-for="st in detail.steps" :key="st.id || st.step_no" class="step-item">
              <div style="display: flex; justify-content: space-between; gap: 8px; align-items: center">
                <strong>Bước {{ st.step_no }}: {{ st.name }}</strong>
                <StatusChip :tone="statusTone(st.status)">{{ stepStatusLabel(st.status) }}</StatusChip>
              </div>
              <div v-if="st.pending_names || st.approver_names" class="faint" style="margin-top: 4px">
                {{ st.pending_names ? `Đang chờ: ${st.pending_names}` : st.approver_names }}
              </div>
            </div>
          </div>
        </div>
      </div>

      <template #footer>
        <template v-if="detail?.perm">
          <BaseButton v-if="canSubmit" variant="accent" size="sm" :loading="acting" @click="doAction('submit')">Gửi duyệt</BaseButton>
          <BaseButton v-if="detail.perm.edit" variant="secondary" size="sm" :loading="acting" @click="openEdit(detail)">Chỉnh sửa</BaseButton>
          <BaseButton v-if="detail.perm.edit && detail.status === 'draft'" variant="danger" size="sm" :loading="acting" @click="confirmDeleteOpen = true">Xóa nháp</BaseButton>
          <BaseButton v-if="canDecide" variant="ok" size="sm" :loading="acting" @click="doAction('approve')">Phê duyệt</BaseButton>
          <BaseButton v-if="canDecide" variant="warn" size="sm" :loading="acting" @click="openActionPrompt('return')">Trả lại</BaseButton>
          <BaseButton v-if="canDecide" variant="danger" size="sm" :loading="acting" @click="openActionPrompt('reject')">Từ chối</BaseButton>
          <BaseButton v-if="detail.perm.cancel" variant="ghost" size="sm" :loading="acting" @click="openActionPrompt('cancel')">Hủy phiếu</BaseButton>
          <BaseButton variant="secondary" size="sm" :loading="acting" @click="toggleFollow">
            {{ detail.perm.following ? 'Bỏ theo dõi' : 'Theo dõi' }}
          </BaseButton>
          <span v-if="!canSubmit && !detail.perm.edit && !canDecide && !detail.perm.cancel" class="faint">Chỉ xem theo phạm vi quyền</span>
        </template>
      </template>
    </DetailDrawer>

    <BaseModal :open="confirmDeleteOpen" title="Xác nhận xóa đề xuất nháp" width="420px" @close="confirmDeleteOpen = false">
      <p style="margin: 0; color: var(--ink-soft)">Bạn có chắc muốn xóa đề xuất nháp <strong>{{ detail?.title }}</strong>?</p>
      <template #footer>
        <BaseButton variant="ghost" @click="confirmDeleteOpen = false">Đóng</BaseButton>
        <BaseButton variant="danger" :loading="acting" @click="deleteRequest">Xóa nháp</BaseButton>
      </template>
    </BaseModal>

    <BaseModal :open="actionModal.open" :title="actionModalTitle" width="440px" @close="actionModal.open = false">
      <div class="field-group" style="margin-bottom: 0">
        <label for="rq-act-note">{{ actionModalLabel }}</label>
        <NInput v-model:value="actionModal.text" type="textarea" :autosize="{ minRows: 3, maxRows: 5 }" placeholder="Nhập nội dung ý kiến..." :input-props="{ id: 'rq-act-note' }" />
      </div>
      <template #footer>
        <BaseButton variant="ghost" @click="actionModal.open = false">Đóng</BaseButton>
        <BaseButton :variant="actionModal.act === 'reject' ? 'danger' : 'warn'" :loading="acting" @click="confirmActionPrompt">Xác nhận</BaseButton>
      </template>
    </BaseModal>

    <BaseModal :open="createOpen" :title="editingId ? 'Chỉnh sửa đề xuất' : 'Tạo đề xuất mới'" @close="closeForm">
      <form id="req-create-form" @submit.prevent="submitCreate(true)">
        <div class="field-group">
          <label for="rq-type">Loại đề xuất *</label>
          <NSelect v-model:value="form.type_id" :disabled="!!editingId" :options="types" label-field="name" value-field="id" placeholder="Chọn loại đề xuất" />
        </div>
        <div class="field-group">
          <label for="rq-title">Tiêu đề đề xuất *</label>
          <NInput v-model:value="form.title" placeholder="VD: Đề xuất cấp bổ sung văn phòng phẩm quý IV" :input-props="{ id: 'rq-title', required: true }" />
        </div>
        <template v-if="selectedTypeFields.length">
          <div v-for="f in selectedTypeFields" :key="f.key" class="field-group">
            <label :for="`rq-f-${f.key}`">{{ f.label || f.key }}<span v-if="f.required"> *</span></label>
            <NSelect
              v-if="f.type === 'select'"
              :value="form.data[f.key] ?? null"
              @update:value="(v) => { form.data[f.key] = v; }"
              :options="(f.options || []).map((o) => ({ label: o, value: o }))"
              :input-props="{ id: `rq-f-${f.key}` }"
            />
            <NInput
              v-else-if="f.type === 'textarea'"
              :value="form.data[f.key] ?? ''"
              @update:value="(v) => { form.data[f.key] = v; }"
              type="textarea"
              :autosize="{ minRows: 2, maxRows: 4 }"
              :input-props="{ id: `rq-f-${f.key}`, required: !!f.required }"
            />
            <NInput
              v-else
              :value="form.data[f.key] ?? ''"
              @update:value="(v) => { form.data[f.key] = v; }"
              :input-props="{ id: `rq-f-${f.key}`, type: f.type === 'number' ? 'number' : f.type === 'date' ? 'date' : 'text', required: !!f.required }"
            />
          </div>
        </template>
        <div v-else class="field-group" style="margin-bottom: 0">
          <label for="rq-note">Nội dung trình duyệt *</label>
          <NInput v-model:value="form.note" type="textarea" :autosize="{ minRows: 3, maxRows: 5 }" placeholder="Trình bày rõ lý do và căn cứ..." :input-props="{ id: 'rq-note', required: true }" />
        </div>
      </form>
      <template #footer>
        <BaseButton variant="ghost" @click="closeForm">Hủy</BaseButton>
        <BaseButton variant="secondary" :loading="creating" @click="submitCreate(false)">Lưu nháp</BaseButton>
        <BaseButton type="submit" form="req-create-form" :loading="creating">{{ editingId ? 'Lưu & Gửi duyệt' : 'Gửi đề xuất' }}</BaseButton>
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
const counts = ref({ mine: 0, todo: 0, draft: 0, follow: 0 });
const types = ref([]);
const drawerOpen = ref(false);
const detailLoading = ref(false);
const detail = ref(null);
const acting = ref(false);
const confirmDeleteOpen = ref(false);
const actionModal = reactive({ open: false, act: 'reject', text: '' });
const createOpen = ref(false);
const editingId = ref(null);
const creating = ref(false);
const form = reactive({ type_id: 1, title: '', note: '', data: {} });

const navTabs = computed(() => [
  { key: 'mine', label: 'Của tôi', count: counts.value.mine || null },
  { key: 'todo', label: 'Cần tôi duyệt', count: counts.value.todo || null },
  { key: 'follow', label: 'Theo dõi', count: counts.value.follow || null },
  { key: 'draft', label: 'Bản nháp', count: counts.value.draft || null },
  { key: 'all', label: 'Tất cả' }
]);

const selectedType = computed(() => types.value.find((t) => t.id === form.type_id) || null);
const selectedTypeFields = computed(() => {
  const f = selectedType.value?.fields;
  if (Array.isArray(f)) return f;
  if (typeof f === 'string') {
    try { const parsed = JSON.parse(f); return Array.isArray(parsed) ? parsed : []; } catch { return []; }
  }
  return [];
});

const detailFields = computed(() => {
  if (!detail.value?.data || typeof detail.value.data !== 'object') return [];
  const fArr = Array.isArray(detail.value.fields) ? detail.value.fields : [];
  const labelMap = {};
  for (const f of fArr) labelMap[f.key] = f.label || f.key;
  return Object.entries(detail.value.data)
    .filter(([, v]) => v !== null && v !== undefined && v !== '')
    .map(([k, v]) => ({ key: k, label: labelMap[k] || k, value: Array.isArray(v) ? v.join(', ') : String(v) }));
});

const actionModalTitle = computed(() => ({
  return: 'Trả lại đề xuất bổ sung',
  reject: 'Từ chối đề xuất',
  cancel: 'Hủy đề xuất'
})[actionModal.act] || 'Xác nhận');

const actionModalLabel = computed(() => ({
  return: 'Nội dung cần bổ sung *',
  reject: 'Lý do từ chối *',
  cancel: 'Lý do hủy (tùy chọn)'
})[actionModal.act] || 'Ghi chú');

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
function stepStatusLabel(s) {
  return ({ pending: 'Đang chờ', approved: 'Đã duyệt', rejected: 'Từ chối', returned: 'Trả lại', waiting: 'Chờ lượt', cancelled: 'Đã hủy', skipped: 'Bỏ qua' })[s] || s || '—';
}
function formatDate(s) { if (!s) return '—'; const p = String(s).slice(0, 10).split('-'); return p.length === 3 ? `${p[2]}/${p[1]}/${p[0]}` : s; }
function resetFilters() { search.value = ''; statusFilter.value = 'all'; }

const canSubmit = computed(() => !!(detail.value?.perm?.submit || (detail.value?.perm?.edit && ['draft', 'returned'].includes(detail.value?.status))));
const canDecide = computed(() => !!(detail.value?.perm?.approve || (detail.value?.perm?.act && detail.value?.status === 'pending')));

function loadSample() {
  counts.value = { mine: 2, todo: 1, follow: 1, draft: 0 };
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
    const scope = activeTab.value === 'all' ? '' : `?scope=${activeTab.value}`;
    const res = await api.get(`/api/requests${scope}`);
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
    types.value = Array.isArray(tRes.value) ? tRes.value : (tRes.value.types || tRes.value.items || []);
    if (types.value.length && !types.value.some((t) => t.id === form.type_id)) form.type_id = types.value[0].id;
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
  editingId.value = null;
  form.title = '';
  form.note = '';
  form.data = {};
  if (types.value.length && !types.value.some((t) => t.id === form.type_id)) form.type_id = types.value[0].id;
  createOpen.value = true;
}

function openEdit(row) {
  editingId.value = row.id;
  form.type_id = row.type_id || form.type_id;
  form.title = row.title || '';
  form.note = row.data?.note || row.note || '';
  form.data = row.data && typeof row.data === 'object' ? { ...row.data } : {};
  createOpen.value = true;
}

function closeForm() {
  createOpen.value = false;
  editingId.value = null;
}

function openActionPrompt(act) {
  actionModal.act = act;
  actionModal.text = '';
  actionModal.open = true;
}

async function confirmActionPrompt() {
  const txt = actionModal.text.trim();
  if ((actionModal.act === 'return' || actionModal.act === 'reject') && !txt) {
    toast.push('Vui lòng nhập nội dung lý do.', 'danger');
    return;
  }
  await doAction(actionModal.act, { note: txt });
  actionModal.open = false;
}

async function toggleFollow() {
  if (!detail.value?.id || auth.previewMode) return;
  const currentlyFollowing = !!detail.value.perm?.following;
  acting.value = true;
  try {
    const res = currentlyFollowing
      ? await api.del(`/api/requests/${detail.value.id}/follow`)
      : await api.post(`/api/requests/${detail.value.id}/follow`, {});
    detail.value.perm.following = res?.following != null ? !!res.following : !currentlyFollowing;
    toast.push(detail.value.perm.following ? 'Đã bật theo dõi đề xuất' : 'Đã hủy theo dõi', 'ok');
    loadAll();
  } catch (e) {
    toast.push(e?.message || 'Thao tác thất bại', 'danger');
  } finally {
    acting.value = false;
  }
}

async function deleteRequest() {
  if (!detail.value?.id) return;
  if (auth.previewMode) {
    confirmDeleteOpen.value = false;
    drawerOpen.value = false;
    return;
  }
  acting.value = true;
  try {
    await api.del(`/api/requests/${detail.value.id}`);
    toast.push('Đã xóa đề xuất nháp', 'ok');
    confirmDeleteOpen.value = false;
    drawerOpen.value = false;
    await loadAll();
  } catch (e) {
    toast.push(e?.message || 'Không xóa được đề xuất', 'danger');
  } finally {
    acting.value = false;
  }
}

async function doAction(act, body = {}) {
  if (!detail.value) return;
  if (auth.previewMode) { toast.push('Chế độ xem mẫu: đã mô phỏng cập nhật.', 'ok'); drawerOpen.value = false; return; }
  acting.value = true;
  try {
    await api.post(`/api/requests/${detail.value.id}/${act}`, body);
    toast.push('Đã cập nhật đề xuất', 'ok');
    drawerOpen.value = false;
    await loadAll();
  } catch (e) {
    toast.push(e?.message || 'Không thực hiện được', 'danger');
  } finally {
    acting.value = false;
  }
}

async function submitCreate(andSubmit = true) {
  if (auth.previewMode) { closeForm(); toast.push('Chế độ xem mẫu: đã đóng.'); return; }
  if (!form.title.trim()) return;
  creating.value = true;
  try {
    const dataPayload = selectedTypeFields.value.length ? { ...form.data } : { note: form.note };
    if (editingId.value) {
      await api.put(`/api/requests/${editingId.value}`, {
        title: form.title.trim(),
        data: dataPayload,
        submit: andSubmit
      });
      toast.push(andSubmit ? 'Đã cập nhật và gửi đề xuất' : 'Đã lưu nháp đề xuất', 'ok');
      drawerOpen.value = false;
    } else {
      const created = await api.post('/api/requests', { type_id: form.type_id, title: form.title.trim(), data: dataPayload });
      if (andSubmit && created?.id) {
        await api.post(`/api/requests/${created.id}/submit`, {});
      }
      toast.push(andSubmit ? 'Đã gửi đề xuất' : 'Đã lưu bản nháp đề xuất', 'ok');
    }
    closeForm();
    form.title = '';
    form.note = '';
    form.data = {};
    await loadAll();
  } catch (e) {
    toast.push(e?.message || 'Không lưu được đề xuất', 'danger');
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
.sec-kicker { font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.06em; color: var(--ink-faint); margin-bottom: 10px; }
.step-list { display: flex; flex-direction: column; gap: 8px; }
.step-item { padding: 10px 12px; border-radius: var(--r-sm); background: var(--surface-2); border: 1px solid var(--border); font-size: 13px; }
@media (max-width: 1023px) { .stat-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
@media (max-width: 560px) { .stat-grid { grid-template-columns: 1fr; } .filter-sel { width: 100%; } }
</style>
