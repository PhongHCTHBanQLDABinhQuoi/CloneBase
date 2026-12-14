<template>
  <div>
    <PageHeader
      title="Văn thư (NĐ 30)"
      subtitle="Quản lý sổ văn bản đến/đi, vào số tự động, chuyển bút phê và phát hành"
      badge="docs"
    >
      <template #actions>
        <BaseButton variant="secondary" size="sm" :loading="loading" @click="loadAll">
          <AppIcon name="refresh" :size="15" />
          <span>Tải lại</span>
        </BaseButton>
        <BaseButton @click="openCreate">
          <AppIcon name="plus" :size="16" />
          <span>{{ activeTab === 'incoming' ? 'Tiếp nhận VB đến' : 'Soạn VB đi' }}</span>
        </BaseButton>
      </template>
    </PageHeader>

    <div class="stat-grid">
      <StatTile label="Văn bản đến" :value="countsIn.total ?? (activeTab === 'incoming' ? rows.length : 0)" icon="inbox" tone="accent" hint="Trong sổ đến" />
      <StatTile label="Đến chờ xử lý" :value="countsIn.pending ?? 0" icon="clock" tone="warn" hint="Chờ bút phê / phân công" />
      <StatTile label="Văn bản đi" :value="countsOut.total ?? (activeTab === 'outgoing' ? rows.length : 0)" icon="send" tone="info" hint="Dự thảo & phát hành" />
      <StatTile label="Chuẩn thể thức" :value="'NĐ 30'" icon="file" tone="ok" hint="Nghị định 30/2020/NĐ-CP" />
    </div>

    <SubNav v-model="activeTab" :tabs="navTabs" aria-label="Sổ văn bản" />

    <FilterBar v-model="search" placeholder="Tìm số ký hiệu, trích yếu, cơ quan ban hành...">
      <NSelect v-model:value="statusFilter" :options="statusOptions" aria-label="Lọc trạng thái" class="filter-sel" />
    </FilterBar>

    <div v-if="loadError" class="error-banner" role="alert">
      <span><strong>Không tải được sổ văn bản:</strong> {{ loadError }}</span>
      <BaseButton variant="secondary" size="sm" @click="loadDocs">Thử lại</BaseButton>
    </div>

    <SkeletonBlock v-else-if="loading" :count="4" :height="60" />

    <EmptyState
      v-else-if="!filteredRows.length"
      icon="file"
      :title="search || statusFilter !== 'all' ? 'Không có văn bản phù hợp' : 'Chưa có văn bản nào trong mục này'"
      description="Nhấn nút phía trên để tiếp nhận văn bản đến hoặc lập dự thảo văn bản đi."
    >
      <template #action>
        <div style="display: flex; gap: 8px; flex-wrap: wrap; justify-content: center">
          <BaseButton v-if="search || statusFilter !== 'all'" variant="secondary" size="sm" @click="resetFilters">Xóa bộ lọc</BaseButton>
          <BaseButton size="sm" @click="openCreate">{{ activeTab === 'incoming' ? 'Tiếp nhận VB đến' : 'Soạn VB đi' }}</BaseButton>
        </div>
      </template>
    </EmptyState>

    <DataTable v-else :columns="columns" :rows="filteredRows" :selected-key="detail?.id ?? null" @row-click="openDetail">
      <template #cell-doc_no="{ row }">
        <div class="mono">{{ row.doc_no || row.symbol || `#${row.id}` }}</div>
        <div class="faint">{{ row.issuer || row.recipient || 'Nội bộ' }}</div>
      </template>
      <template #cell-doc_date="{ value }"><span class="mono">{{ formatDate(value) }}</span></template>
      <template #cell-status="{ value }">
        <StatusChip :tone="statusTone(value)">{{ statusLabel(value) }}</StatusChip>
      </template>
    </DataTable>

    <DetailDrawer :open="drawerOpen" :title="detail?.summary || 'Chi tiết văn bản'" @close="drawerOpen = false">
      <template #header>
        <div>
          <h3 style="font-size: 16.5px; font-weight: 700; margin: 0">{{ detail?.summary || 'Chi tiết văn bản' }}</h3>
          <div v-if="detail" style="display: flex; align-items: center; gap: 8px; margin-top: 6px">
            <span class="mono">{{ detail.doc_no || detail.symbol || `#${detail.id}` }}</span>
            <StatusChip :tone="statusTone(detail.status)">{{ statusLabel(detail.status) }}</StatusChip>
          </div>
        </div>
      </template>

      <SkeletonBlock v-if="detailLoading" :count="3" :height="48" />
      <div v-else-if="detail" class="kv-list">
        <div class="kv"><span class="kv-k">Số / Ký hiệu</span><span class="kv-v mono">{{ detail.symbol || detail.doc_no || '—' }}</span></div>
        <div class="kv"><span class="kv-k">Trích yếu</span><span class="kv-v">{{ detail.summary || detail.title || '—' }}</span></div>
        <div class="kv"><span class="kv-k">{{ activeTab === 'incoming' ? 'Cơ quan gửi' : 'Nơi nhận' }}</span><span class="kv-v">{{ detail.issuer || detail.recipient || '—' }}</span></div>
        <div class="kv"><span class="kv-k">Ngày văn bản</span><span class="kv-v mono">{{ formatDate(detail.doc_date || detail.received_date || detail.created_at) }}</span></div>
      </div>

      <template #footer>
        <template v-if="detail?.perm">
          <BaseButton v-if="detail.perm.submit" variant="accent" size="sm" :loading="acting" @click="doDocAct('submit')">Trình xử lý</BaseButton>
          <BaseButton v-if="detail.perm.do_direct || detail.perm.direct" variant="ok" size="sm" :loading="acting" @click="doDocAct('direct')">Cho bút phê</BaseButton>
          <BaseButton v-if="detail.perm.review" variant="accent" size="sm" :loading="acting" @click="doDocAct('review')">Kiểm duyệt</BaseButton>
          <BaseButton v-if="detail.perm.sign" variant="ok" size="sm" :loading="acting" @click="doDocAct('sign')">Ký duyệt</BaseButton>
          <BaseButton v-if="detail.perm.issue" variant="accent" size="sm" :loading="acting" @click="doDocAct('issue')">Phát hành</BaseButton>
          <BaseButton v-if="detail.perm.complete" variant="ok" size="sm" :loading="acting" @click="doDocAct('complete')">Hoàn tất xử lý</BaseButton>
          <BaseButton v-if="detail.perm.return_back || detail.perm.return" variant="warn" size="sm" :loading="acting" @click="doDocAct('return')">Trả lại</BaseButton>
          <span v-if="!hasPerm(detail.perm)" class="faint">Chỉ xem theo phạm vi quyền</span>
        </template>
      </template>
    </DetailDrawer>

    <BaseModal :open="createOpen" :title="activeTab === 'incoming' ? 'Tiếp nhận văn bản đến' : 'Soạn dự thảo văn bản đi'" @close="createOpen = false">
      <form id="doc-create-form" @submit.prevent="submitCreate">
        <div class="field-row">
          <div class="field-group">
            <label for="dc-no">Số / Ký hiệu *</label>
            <NInput v-model:value="form.doc_no" placeholder="VD: 125/CV-UBND" :input-props="{ id: 'dc-no', required: true }" />
          </div>
          <div class="field-group">
            <label for="dc-date">Ngày văn bản *</label>
            <NInput v-model:value="form.doc_date" placeholder="" :input-props="{ id: 'dc-date', type: 'date', required: true }" />
          </div>
        </div>
        <div class="field-group">
          <label for="dc-org">{{ activeTab === 'incoming' ? 'Cơ quan ban hành' : 'Nơi nhận' }}</label>
          <NInput v-model:value="form.org" placeholder="Nhập tên cơ quan / đơn vị..." :input-props="{ id: 'dc-org' }" />
        </div>
        <div class="field-group" style="margin-bottom: 0">
          <label for="dc-sum">Trích yếu nội dung *</label>
          <NInput v-model:value="form.summary" type="textarea" :autosize="{ minRows: 3, maxRows: 5 }" placeholder="Nhập trích yếu ngắn gọn rõ ý..." :input-props="{ id: 'dc-sum', required: true }" />
        </div>
      </form>
      <template #footer>
        <BaseButton variant="ghost" @click="createOpen = false">Hủy</BaseButton>
        <BaseButton type="submit" form="doc-create-form" :loading="creating">Lưu vào sổ</BaseButton>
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

const activeTab = ref('incoming');
const search = ref('');
const statusFilter = ref('all');
const loading = ref(false);
const loadError = ref('');

const rows = ref([]);
const countsIn = ref({});
const countsOut = ref({});
const drawerOpen = ref(false);
const detailLoading = ref(false);
const detail = ref(null);
const acting = ref(false);
const createOpen = ref(false);
const creating = ref(false);
const form = reactive({ doc_no: '', doc_date: '', org: '', summary: '' });

const navTabs = [
  { key: 'incoming', label: 'Văn bản đến' },
  { key: 'outgoing', label: 'Văn bản đi' }
];

const statusOptions = [
  { label: 'Mọi trạng thái', value: 'all' },
  { label: 'Mới tiếp nhận / Nháp', value: 'pending' },
  { label: 'Đang xử lý', value: 'doing' },
  { label: 'Đã phát hành / Xong', value: 'done' }
];

const columns = [
  { key: 'doc_no', label: 'Số ký hiệu / Đơn vị' },
  { key: 'summary', label: 'Trích yếu nội dung' },
  { key: 'doc_date', label: 'Ngày VB' },
  { key: 'status', label: 'Trạng thái' }
];

const filteredRows = computed(() => {
  const q = search.value.trim().toLowerCase();
  return rows.value.filter((d) => {
    if (statusFilter.value !== 'all' && d.status !== statusFilter.value) return false;
    if (!q) return true;
    return `${d.doc_no || ''} ${d.symbol || ''} ${d.summary || ''} ${d.issuer || ''}`.toLowerCase().includes(q);
  });
});

function statusLabel(s) { return ({ registered: 'Mới vào sổ', pending_direction: 'Chờ chỉ đạo', processing: 'Đang xử lý', pending: 'Chờ xử lý', doing: 'Đang xử lý', reviewing: 'Đang trình duyệt', signing: 'Chờ ký', signed: 'Đã ký', done: 'Hoàn tất', issued: 'Đã phát hành', archived: 'Lưu trữ' })[s] || s || '—'; }
function statusTone(s) { return ({ registered: 'info', pending_direction: 'review', pending: 'review', processing: 'doing', doing: 'doing', reviewing: 'review', signing: 'review', signed: 'accent', done: 'done', issued: 'done', archived: 'todo' })[s] || 'todo'; }
function formatDate(s) { if (!s) return '—'; const p = String(s).slice(0, 10).split('-'); return p.length === 3 ? `${p[2]}/${p[1]}/${p[0]}` : s; }
function hasPerm(p) { return !!(p?.submit || p?.direct || p?.do_direct || p?.complete || p?.review || p?.sign || p?.issue || p?.return || p?.return_back); }
function resetFilters() { search.value = ''; statusFilter.value = 'all'; }

function loadSample() {
  countsIn.value = { total: 2, pending: 1 };
  countsOut.value = { total: 1 };
  if (activeTab.value === 'incoming') {
    rows.value = [
      { id: 1, doc_no: '142/UBND-XD', issuer: 'UBND Phường', summary: 'V/v rà soát danh mục công trình hạ tầng năm 2026 (mẫu)', doc_date: '2026-12-11', status: 'pending', perm: { direct: true, complete: false } },
      { id: 2, doc_no: '88/HD-TCKT', issuer: 'Phòng Tài chính', summary: 'Hướng dẫn quyết toán kinh phí hành chính cuối năm (mẫu)', doc_date: '2026-12-09', status: 'done', perm: {} }
    ];
  } else {
    rows.value = [{ id: 11, doc_no: '45/BQLDA-HCTH', recipient: 'Các phòng chuyên môn', summary: 'Thông báo lịch trực và tổng kết công tác tháng 12 (mẫu)', doc_date: '2026-12-10', status: 'issued', perm: {} }];
  }
}

async function loadDocs() {
  loadError.value = '';
  loading.value = true;
  if (auth.previewMode) { loadSample(); loading.value = false; return; }
  try {
    const ep = activeTab.value === 'incoming' ? '/api/docs/incoming' : '/api/docs/outgoing';
    const res = await api.get(ep);
    rows.value = Array.isArray(res) ? res : (res?.items || res?.incoming || res?.outgoing || res?.docs || []);
  } catch (e) {
    loadError.value = e?.message || 'Không tải được sổ văn bản';
    rows.value = [];
  } finally {
    loading.value = false;
  }
}

async function loadAll() {
  if (auth.previewMode) { loadSample(); return; }
  const [iRes, oRes] = await Promise.allSettled([api.get('/api/docs/incoming/counts'), api.get('/api/docs/outgoing/counts')]);
  if (iRes.status === 'fulfilled' && iRes.value) countsIn.value = iRes.value;
  if (oRes.status === 'fulfilled' && oRes.value) countsOut.value = oRes.value;
  await loadDocs();
}

async function openDetail(row) {
  drawerOpen.value = true;
  if (auth.previewMode) { detail.value = row; return; }
  detailLoading.value = true;
  try {
    const base = activeTab.value === 'incoming' ? '/api/docs/incoming/' : '/api/docs/outgoing/';
    detail.value = await api.get(base + row.id);
  } catch {
    detail.value = row;
  } finally {
    detailLoading.value = false;
  }
}

function openCreate() {
  createOpen.value = true;
}

async function doDocAct(act) {
  if (!detail.value) return;
  if (auth.previewMode) { toast.push('Chế độ xem mẫu: đã mô phỏng xử lý.', 'ok'); drawerOpen.value = false; return; }
  acting.value = true;
  try {
    const base = activeTab.value === 'incoming' ? '/api/docs/incoming/' : '/api/docs/outgoing/';
    await api.post(`${base}${detail.value.id}/${act}`, {});
    toast.push('Đã cập nhật văn bản', 'ok');
    drawerOpen.value = false;
    await loadAll();
  } catch (e) {
    toast.push(e?.message || 'Thao tác thất bại', 'danger');
  } finally {
    acting.value = false;
  }
}

async function submitCreate() {
  if (auth.previewMode) { createOpen.value = false; toast.push('Chế độ xem mẫu: đã đóng.'); return; }
  creating.value = true;
  try {
    const ep = activeTab.value === 'incoming' ? '/api/docs/incoming' : '/api/docs/outgoing';
    await api.post(ep, {
      symbol: form.doc_no,
      doc_no: form.doc_no,
      doc_date: form.doc_date,
      received_date: form.doc_date,
      summary: form.summary,
      issuer: form.org,
      recipient: form.org
    });
    toast.push('Đã lưu văn bản', 'ok');
    createOpen.value = false;
    form.doc_no = '';
    form.summary = '';
    await loadAll();
  } catch (e) {
    toast.push(e?.message || 'Không lưu được văn bản', 'danger');
  } finally {
    creating.value = false;
  }
}

watch(activeTab, loadDocs);
onMounted(loadAll);
</script>

<style scoped>
.stat-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 14px; margin-bottom: 18px; }
.filter-sel { width: 200px; }
.kv-list { display: flex; flex-direction: column; }
.kv { display: flex; gap: 14px; padding: 10px 0; border-bottom: 1px solid var(--border); font-size: 13.5px; }
.kv-k { width: 120px; flex-shrink: 0; color: var(--ink-faint); font-weight: 500; }
.kv-v { flex: 1; color: var(--ink); }
@media (max-width: 1023px) { .stat-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
@media (max-width: 560px) { .stat-grid { grid-template-columns: 1fr; } .filter-sel { width: 100%; } }
</style>
