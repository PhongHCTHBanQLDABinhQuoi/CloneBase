<template>
  <div>
    <PageHeader
      title="Ký số &amp; Trình ký điện tử"
      subtitle="Quản lý hồ sơ trình ký PDF theo thứ tự tuần tự/song song, lưu vết phiên bản SHA-256 và xác minh tính toàn vẹn"
      badge="esign"
    >
      <template #actions>
        <BaseButton variant="secondary" size="sm" :loading="loading" @click="loadAll">
          <AppIcon name="refresh" :size="15" />
          <span>Tải lại</span>
        </BaseButton>
        <BaseButton variant="secondary" size="sm" @click="verifyModalOpen = true">
          <AppIcon name="shield" :size="15" />
          <span>Xác minh mã</span>
        </BaseButton>
        <BaseButton @click="openCreate">
          <AppIcon name="plus" :size="16" />
          <span>Tạo hồ sơ trình ký</span>
        </BaseButton>
      </template>
    </PageHeader>

    <div class="stat-grid">
      <StatTile label="Đến lượt tôi ký" :value="counts.my_turn ?? 0" icon="pen" tone="warn" hint="Cần ký số ngay" />
      <StatTile label="Chờ tôi xác nhận" :value="counts.my_confirm ?? 0" icon="check" tone="accent" hint="Phê duyệt nội dung" />
      <StatTile label="Tôi đã trình" :value="counts.created ?? rows.length" icon="send" tone="info" hint="Theo dõi tiến độ" />
      <StatTile label="Đã ký / hoàn tất" :value="counts.signed ?? 0" icon="shield" tone="ok" hint="Lưu vết toàn vẹn" />
    </div>

    <SubNav v-model="activeTab" :tabs="navTabs" aria-label="Hộp thư trình ký" />

    <!-- Tab chữ ký mẫu -->
    <template v-if="activeTab === 'signatures'">
      <div v-if="loadError" class="error-banner" role="alert">
        <span><strong>Không tải được mẫu chữ ký:</strong> {{ loadError }}</span>
        <BaseButton variant="secondary" size="sm" @click="loadList">Thử lại</BaseButton>
      </div>
      <SkeletonBlock v-else-if="loading" :count="3" :height="58" />
      <EmptyState
        v-else-if="!signatures.length"
        icon="pen"
        title="Chưa có mẫu chữ ký cá nhân"
        description="Các mẫu chữ ký số / ký nháy đã lưu trên hệ thống sẽ hiển thị tại đây."
      />
      <DataTable v-else :columns="sigColumns" :rows="signatures" :clickable="false">
        <template #cell-kind="{ value }">
          <StatusChip :tone="value === 'initial' ? 'info' : 'accent'">{{ value === 'initial' ? 'Ký nháy' : 'Chữ ký chính' }}</StatusChip>
        </template>
        <template #cell-is_default="{ value }">
          <StatusChip :tone="value ? 'done' : 'todo'">{{ value ? 'Mặc định' : 'Phụ' }}</StatusChip>
        </template>
      </DataTable>
    </template>

    <!-- Các tab hồ sơ trình ký -->
    <template v-else>
      <FilterBar v-model="search" placeholder="Tìm mã hồ sơ, tiêu đề, người trình...">
        <NSelect v-model:value="statusFilter" :options="statusOptions" aria-label="Lọc trạng thái" class="filter-sel" />
      </FilterBar>

      <div v-if="loadError" class="error-banner" role="alert">
        <span><strong>Không tải được danh sách trình ký:</strong> {{ loadError }}</span>
        <BaseButton variant="secondary" size="sm" @click="loadList">Thử lại</BaseButton>
      </div>

      <SkeletonBlock v-else-if="loading" :count="4" :height="60" />

      <EmptyState
        v-else-if="!filteredRows.length"
        icon="pen"
        :title="search || statusFilter !== 'all' ? 'Không có hồ sơ ký phù hợp' : 'Chưa có hồ sơ trình ký nào'"
        description="Khởi tạo hồ sơ trình ký mới từ tệp PDF nguồn hoặc đổi bộ lọc hộp thư."
      >
        <template #action>
          <div style="display: flex; gap: 8px; flex-wrap: wrap; justify-content: center">
            <BaseButton v-if="search || statusFilter !== 'all'" variant="secondary" size="sm" @click="resetFilters">Xóa bộ lọc</BaseButton>
            <BaseButton size="sm" @click="openCreate">Tạo hồ sơ trình ký</BaseButton>
          </div>
        </template>
      </EmptyState>

      <DataTable
        v-else
        :columns="docColumns"
        :rows="filteredRows"
        :selected-key="detail?.doc?.id ?? detail?.id ?? null"
        @row-click="openDetail"
      >
        <template #cell-title="{ row }">
          <div class="cell-primary">{{ row.title }}</div>
          <div class="faint cell-sub">{{ row.code || `#${row.id}` }} · {{ row.creator_name || 'Nội bộ' }}</div>
        </template>
        <template #cell-progress="{ row }">
          <span class="tabular">{{ row.done_count ?? 0 }}/{{ row.signer_count ?? 0 }}</span>
        </template>
        <template #cell-due_date="{ value }">
          <span class="mono">{{ formatDate(value) }}</span>
        </template>
        <template #cell-status="{ value }">
          <StatusChip :tone="statusTone(value)">{{ statusLabel(value) }}</StatusChip>
        </template>
      </DataTable>
    </template>

    <!-- Ngăn chi tiết hồ sơ ký -->
    <DetailDrawer
      :open="drawerOpen"
      :title="detailDoc?.title || 'Chi tiết hồ sơ trình ký'"
      @close="drawerOpen = false"
    >
      <template #header>
        <div>
          <h3 style="font-size: 16.5px; font-weight: 700; margin: 0">{{ detailDoc?.title || 'Chi tiết hồ sơ trình ký' }}</h3>
          <div v-if="detailDoc" style="display: flex; align-items: center; gap: 8px; margin-top: 6px; flex-wrap: wrap">
            <span class="mono">{{ detailDoc.code || `#${detailDoc.id}` }}</span>
            <StatusChip :tone="statusTone(detailDoc.status)">{{ statusLabel(detailDoc.status) }}</StatusChip>
            <StatusChip v-if="detailDoc.overdue" tone="danger">Quá hạn</StatusChip>
          </div>
        </div>
      </template>

      <SkeletonBlock v-if="detailLoading" :count="3" :height="48" />
      <div v-else-if="detailDoc">
        <div class="kv-list">
          <div class="kv"><span class="kv-k">Người trình</span><span class="kv-v">{{ detail?.creator_name || detailDoc.creator_name || '—' }}</span></div>
          <div class="kv"><span class="kv-k">Luồng ký</span><span class="kv-v">{{ detailDoc.sign_order === 'parallel' ? 'Song song' : 'Tuần tự theo bước' }}</span></div>
          <div class="kv"><span class="kv-k">Hạn ký</span><span class="kv-v mono">{{ formatDate(detailDoc.due_date) }}</span></div>
          <div v-if="detailDoc.description" class="kv"><span class="kv-k">Mô tả</span><span class="kv-v">{{ detailDoc.description }}</span></div>
        </div>

        <div v-if="detail?.signers?.length" style="margin-top: 20px">
          <div class="sec-kicker">Danh sách người ký / xác nhận</div>
          <div class="signer-list">
            <div v-for="s in detail.signers" :key="s.id || s.user_id" class="signer-row">
              <div>
                <strong>{{ s.full_name || s.signer_name || `#${s.user_id}` }}</strong>
                <div class="faint">Bước {{ s.step }} · {{ roleLabel(s.role) }}</div>
              </div>
              <StatusChip :tone="signerTone(s.status)">{{ signerLabel(s.status) }}</StatusChip>
            </div>
          </div>
        </div>

        <div v-if="detail?.history?.length" style="margin-top: 20px">
          <div class="sec-kicker">Nhật ký trình ký</div>
          <div class="hist-list">
            <div v-for="(h, idx) in detail.history" :key="idx" class="hist-row">
              <span class="hist-dot" aria-hidden="true"></span>
              <div class="hist-content">
                <div class="hist-actor">
                  <b>{{ h.user_name || 'Hệ thống' }}</b>
                  <span class="mono">{{ String(h.created_at || '').slice(0, 16).replace('T', ' ') }}</span>
                </div>
                <div class="hist-note">{{ h.detail || h.note || h.action }}</div>
              </div>
            </div>
          </div>
        </div>
      </div>

      <template #footer>
        <template v-if="detail?.perm">
          <BaseButton v-if="detail.perm.sign" variant="ok" size="sm" :loading="acting" @click="doAction('sign')">
            <AppIcon name="pen" :size="15" />
            <span>Ký số</span>
          </BaseButton>
          <BaseButton v-if="detail.perm.approve" variant="ok" size="sm" :loading="acting" @click="doAction('approve')">
            <AppIcon name="check" :size="15" />
            <span>Xác nhận</span>
          </BaseButton>
          <BaseButton v-if="detail.perm.finalize" variant="accent" size="sm" :loading="acting" @click="doAction('finalize')">Hoàn tất hồ sơ</BaseButton>
          <BaseButton v-if="detail.perm.remind" variant="secondary" size="sm" :loading="acting" @click="doAction('remind')">Nhắc ký</BaseButton>
          <BaseButton v-if="detail.perm.reject" variant="warn" size="sm" :loading="acting" @click="openReasonModal('reject')">Từ chối</BaseButton>
          <BaseButton v-if="detail.perm.void" variant="danger" size="sm" :loading="acting" @click="openReasonModal('void')">Hủy bỏ</BaseButton>
          <span v-if="!hasAnyPerm(detail.perm)" class="faint">Chỉ xem theo phạm vi quyền</span>
        </template>
      </template>
    </DetailDrawer>

    <!-- Modal tạo hồ sơ trình ký -->
    <BaseModal :open="createOpen" title="Tạo hồ sơ trình ký điện tử" @close="createOpen = false">
      <form id="esign-create-form" @submit.prevent="submitCreate">
        <div class="field-group">
          <label for="es-title">Tiêu đề hồ sơ trình ký *</label>
          <NInput v-model:value="form.title" placeholder="VD: Tờ trình phê duyệt kế hoạch lựa chọn nhà thầu" :input-props="{ id: 'es-title', required: true }" />
        </div>
        <div class="field-row">
          <div class="field-group">
            <label for="es-order">Thứ tự ký</label>
            <NSelect v-model:value="form.sign_order" :options="orderOptions" :input-props="{ id: 'es-order' }" />
          </div>
          <div class="field-group">
            <label for="es-due">Hạn hoàn thành ký</label>
            <NInput v-model:value="form.due_date" placeholder="" :input-props="{ id: 'es-due', type: 'date' }" />
          </div>
        </div>
        <div class="field-group">
          <label for="es-file">Tệp PDF nguồn *</label>
          <NSelect
            v-model:value="form.file_id"
            :options="sourceFileOptions"
            filterable
            placeholder="Chọn tệp PDF từ đề xuất / văn thư / quy trình..."
            :input-props="{ id: 'es-file' }"
          />
        </div>
        <div class="field-group">
          <label for="es-signers">Người ký / xác nhận *</label>
          <NSelect
            v-model:value="form.signer_ids"
            multiple
            filterable
            :options="userOptions"
            placeholder="Chọn danh sách người ký theo thứ tự..."
            :input-props="{ id: 'es-signers' }"
          />
        </div>
        <div class="field-group" style="margin-bottom: 0">
          <label for="es-desc">Ghi chú trình ký</label>
          <NInput v-model:value="form.description" type="textarea" :autosize="{ minRows: 3, maxRows: 5 }" placeholder="Nội dung tóm tắt cho người ký..." :input-props="{ id: 'es-desc' }" />
        </div>
      </form>
      <template #footer>
        <BaseButton variant="ghost" @click="createOpen = false">Hủy</BaseButton>
        <BaseButton type="submit" form="esign-create-form" :loading="creating">Gửi trình ký</BaseButton>
      </template>
    </BaseModal>

    <!-- Modal nhập lý do Từ chối / Hủy bỏ -->
    <BaseModal :open="!!reasonKind" :title="reasonKind === 'reject' ? 'Từ chối ký hồ sơ' : 'Vô hiệu hóa hồ sơ ký'" width="460px" @close="reasonKind = ''">
      <div class="field-group" style="margin-bottom: 0">
        <label for="es-reason">Lý do *</label>
        <NInput v-model:value="reasonText" type="textarea" :autosize="{ minRows: 3, maxRows: 5 }" :input-props="{ id: 'es-reason', required: true }" />
      </div>
      <template #footer>
        <BaseButton variant="ghost" @click="reasonKind = ''">Đóng</BaseButton>
        <BaseButton :variant="reasonKind === 'void' ? 'danger' : 'warn'" :loading="acting" @click="submitReason">Xác nhận</BaseButton>
      </template>
    </BaseModal>

    <!-- Modal xác minh mã trình ký -->
    <BaseModal :open="verifyModalOpen" title="Xác minh hồ sơ ký số theo mã" width="480px" @close="verifyModalOpen = false">
      <div class="field-group">
        <label for="es-vcode">Mã xác minh hồ sơ</label>
        <NInput v-model:value="verifyCode" placeholder="Nhập mã xác minh trên trang ký..." :input-props="{ id: 'es-vcode' }" />
      </div>
      <div v-if="verifyResult" class="verify-box">
        <strong>{{ verifyResult.code || 'Kết quả tra cứu' }}:</strong> {{ verifyResult.status_label || verifyResult.title || 'Hợp lệ' }}
      </div>
      <template #footer>
        <BaseButton variant="ghost" @click="verifyModalOpen = false">Đóng</BaseButton>
        <BaseButton :loading="verifying" @click="runVerify">Kiểm tra</BaseButton>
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

const activeTab = ref('my_turn');
const search = ref('');
const statusFilter = ref('all');
const loading = ref(false);
const loadError = ref('');

const rows = ref([]);
const counts = ref({});
const signatures = ref([]);
const sourceFiles = ref([]);
const users = ref([]);

const drawerOpen = ref(false);
const detailLoading = ref(false);
const detail = ref(null);
const acting = ref(false);

const createOpen = ref(false);
const creating = ref(false);
const form = reactive({
  title: '',
  sign_order: 'sequential',
  due_date: '',
  file_id: null,
  signer_ids: [],
  description: ''
});

const reasonKind = ref('');
const reasonText = ref('');

const verifyModalOpen = ref(false);
const verifyCode = ref('');
const verifying = ref(false);
const verifyResult = ref(null);

const navTabs = computed(() => [
  { key: 'my_turn', label: 'Đến lượt ký', count: counts.value.my_turn || null },
  { key: 'my_confirm', label: 'Chờ xác nhận', count: counts.value.my_confirm || null },
  { key: 'created', label: 'Tôi trình' },
  { key: 'waiting', label: 'Đang chờ lượt' },
  { key: 'signed', label: 'Đã hoàn tất' },
  { key: 'signatures', label: 'Chữ ký mẫu' }
]);

const statusOptions = [
  { label: 'Mọi trạng thái', value: 'all' },
  { label: 'Đang trình ký', value: 'pending' },
  { label: 'Hoàn tất ký', value: 'completed' },
  { label: 'Từ chối', value: 'rejected' },
  { label: 'Đã hủy bỏ', value: 'voided' }
];

const orderOptions = [
  { label: 'Ký tuần tự theo bước', value: 'sequential' },
  { label: 'Ký song song đồng thời', value: 'parallel' }
];

const docColumns = [
  { key: 'title', label: 'Hồ sơ trình ký' },
  { key: 'progress', label: 'Tiến độ ký', align: 'right', width: '110px' },
  { key: 'due_date', label: 'Hạn ký' },
  { key: 'status', label: 'Trạng thái' }
];

const sigColumns = [
  { key: 'name', label: 'Tên mẫu chữ ký' },
  { key: 'kind', label: 'Loại' },
  { key: 'is_default', label: 'Mặc định' }
];

const sourceFileOptions = computed(() =>
  sourceFiles.value.map((f) => ({
    label: `${f.original_name || `Tệp #${f.id}`}${f.source_label ? ` (${f.source_label})` : ''}`,
    value: f.id
  }))
);

const userOptions = computed(() =>
  users.value.map((u) => ({
    label: `${u.full_name || u.username}${u.department_name ? ` · ${u.department_name}` : ''}`,
    value: u.id
  }))
);

const detailDoc = computed(() => detail.value?.doc || detail.value);

const filteredRows = computed(() => {
  const q = search.value.trim().toLowerCase();
  return rows.value.filter((r) => {
    if (statusFilter.value !== 'all' && r.status !== statusFilter.value) return false;
    if (!q) return true;
    return `${r.code || ''} ${r.title || ''} ${r.creator_name || ''}`.toLowerCase().includes(q);
  });
});

function statusLabel(s) {
  return ({ pending: 'Đang trình ký', completed: 'Hoàn tất', rejected: 'Từ chối', voided: 'Đã vô hiệu' })[s] || s || '—';
}
function statusTone(s) {
  return ({ pending: 'review', completed: 'done', rejected: 'danger', voided: 'cancelled' })[s] || 'todo';
}
function signerLabel(s) {
  return ({ waiting: 'Chờ lượt', pending: 'Đến lượt', signed: 'Đã ký', approved: 'Đã xác nhận', rejected: 'Từ chối', skipped: 'Bỏ qua' })[s] || s || '—';
}
function signerTone(s) {
  return ({ waiting: 'todo', pending: 'review', signed: 'done', approved: 'done', rejected: 'danger', skipped: 'cancelled' })[s] || 'todo';
}
function roleLabel(r) {
  return ({ initial: 'Ký nháy', approve: 'Xác nhận', sign: 'Ký chính' })[r] || 'Ký số';
}
function formatDate(s) {
  if (!s) return '—';
  const p = String(s).slice(0, 10).split('-');
  return p.length === 3 ? `${p[2]}/${p[1]}/${p[0]}` : s;
}
function hasAnyPerm(p) {
  return !!(p?.sign || p?.approve || p?.reject || p?.void || p?.remind || p?.finalize);
}
function resetFilters() {
  search.value = '';
  statusFilter.value = 'all';
}

function loadSample() {
  counts.value = { my_turn: 1, my_confirm: 0, created: 2, signed: 1 };
  signatures.value = [{ id: 1, name: 'Chữ ký chuẩn mẫu (phi-PII)', kind: 'signature', is_default: 1 }];
  sourceFiles.value = [{ id: 10, original_name: 'To-trinh-nghiem-thu-mau.pdf', source_label: 'Đề xuất' }];
  users.value = [{ id: 2, full_name: 'Lãnh đạo mẫu', department_name: 'Ban Giám đốc' }];
  rows.value = [
    {
      id: 1,
      code: 'KS-2026-0012',
      title: 'Biên bản nghiệm thu hồ sơ thiết kế bản vẽ thi công (mẫu)',
      creator_name: 'Phòng KT-DA',
      done_count: 1,
      signer_count: 2,
      due_date: '2026-12-18',
      status: 'pending',
      sign_order: 'sequential',
      signers: [
        { id: 1, full_name: 'Trưởng phòng KT-DA (mẫu)', step: 1, role: 'initial', status: 'signed' },
        { id: 2, full_name: 'Lãnh đạo phê duyệt (mẫu)', step: 2, role: 'sign', status: 'pending' }
      ],
      perm: { sign: true, reject: true, remind: true }
    }
  ];
}

async function loadList() {
  loadError.value = '';
  loading.value = true;
  if (auth.previewMode) {
    loadSample();
    loading.value = false;
    return;
  }
  try {
    if (activeTab.value === 'signatures') {
      const res = await api.get('/api/esign/signatures');
      signatures.value = Array.isArray(res) ? res : (res?.items || []);
    } else {
      const res = await api.get(`/api/esign?box=${encodeURIComponent(activeTab.value)}`);
      rows.value = Array.isArray(res) ? res : (res?.items || []);
    }
  } catch (e) {
    loadError.value = e?.message || 'Không tải được dữ liệu ký số';
    rows.value = [];
  } finally {
    loading.value = false;
  }
}

async function loadAll() {
  if (auth.previewMode) {
    loadSample();
    return;
  }
  api.get('/api/esign/counts').then((c) => { if (c) counts.value = c; }).catch(() => {});
  await loadList();
}

async function openDetail(row) {
  drawerOpen.value = true;
  if (auth.previewMode) {
    detail.value = row;
    return;
  }
  detailLoading.value = true;
  try {
    detail.value = await api.get(`/api/esign/${row.id}`);
  } catch {
    detail.value = { doc: row };
  } finally {
    detailLoading.value = false;
  }
}

async function openCreate() {
  createOpen.value = true;
  if (auth.previewMode) return;
  const [fRes, uRes] = await Promise.allSettled([
    api.get('/api/esign/source-files'),
    api.get('/api/_platform/users')
  ]);
  if (fRes.status === 'fulfilled') sourceFiles.value = Array.isArray(fRes.value) ? fRes.value : (fRes.value?.items || []);
  if (uRes.status === 'fulfilled') users.value = Array.isArray(uRes.value) ? uRes.value : (uRes.value?.users || uRes.value?.items || []);
}

async function submitCreate() {
  if (auth.previewMode) {
    createOpen.value = false;
    toast.push('Chế độ xem mẫu: đã mô phỏng trình ký.', 'ok');
    return;
  }
  if (!form.title.trim() || !form.file_id || !form.signer_ids.length) {
    toast.push('Vui lòng nhập tiêu đề, chọn tệp PDF và ít nhất 1 người ký.', 'danger');
    return;
  }
  creating.value = true;
  try {
    await api.post('/api/esign', {
      title: form.title.trim(),
      sign_order: form.sign_order,
      due_date: form.due_date || undefined,
      file_id: form.file_id,
      signers: form.signer_ids.map((uid) => ({ user_id: uid, role: 'sign' })),
      description: form.description
    });
    toast.push('Đã tạo hồ sơ trình ký', 'ok');
    createOpen.value = false;
    form.title = '';
    form.description = '';
    form.signer_ids = [];
    await loadAll();
  } catch (e) {
    toast.push(e?.message || 'Không tạo được hồ sơ trình ký', 'danger');
  } finally {
    creating.value = false;
  }
}

async function doAction(act) {
  const id = detailDoc.value?.id;
  if (!id) return;
  if (auth.previewMode) {
    toast.push('Chế độ xem mẫu: thao tác ký mô phỏng thành công.', 'ok');
    drawerOpen.value = false;
    return;
  }
  acting.value = true;
  try {
    await api.post(`/api/esign/${id}/${act}`, {});
    toast.push('Đã cập nhật hồ sơ ký số', 'ok');
    drawerOpen.value = false;
    await loadAll();
  } catch (e) {
    toast.push(e?.message || 'Thao tác ký số không thành công', 'danger');
  } finally {
    acting.value = false;
  }
}

function openReasonModal(kind) {
  reasonKind.value = kind;
  reasonText.value = '';
}

async function submitReason() {
  const id = detailDoc.value?.id;
  if (!id) return;
  if (auth.previewMode) {
    reasonKind.value = '';
    drawerOpen.value = false;
    toast.push('Chế độ xem mẫu: đã cập nhật.', 'ok');
    return;
  }
  if (!reasonText.value.trim()) {
    toast.push('Vui lòng nhập lý do', 'danger');
    return;
  }
  acting.value = true;
  try {
    await api.post(`/api/esign/${id}/${reasonKind.value}`, { reason: reasonText.value.trim() });
    toast.push('Đã cập nhật trạng thái hồ sơ', 'ok');
    reasonKind.value = '';
    drawerOpen.value = false;
    await loadAll();
  } catch (e) {
    toast.push(e?.message || 'Không thực hiện được', 'danger');
  } finally {
    acting.value = false;
  }
}

async function runVerify() {
  if (!verifyCode.value.trim()) return;
  if (auth.previewMode) {
    verifyResult.value = { code: verifyCode.value.trim(), title: 'Hồ sơ mẫu hợp lệ (phi-PII)' };
    return;
  }
  verifying.value = true;
  try {
    verifyResult.value = await api.get(`/api/esign/verify/${encodeURIComponent(verifyCode.value.trim())}`);
  } catch (e) {
    toast.push(e?.message || 'Không tìm thấy mã xác minh', 'danger');
    verifyResult.value = null;
  } finally {
    verifying.value = false;
  }
}

watch(activeTab, loadList);
onMounted(loadAll);
</script>

<style scoped>
.stat-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 14px;
  margin-bottom: 18px;
}
.filter-sel {
  width: 190px;
}
.cell-primary {
  font-weight: 600;
  color: var(--ink);
}
.cell-sub {
  margin-top: 2px;
}
.kv-list {
  display: flex;
  flex-direction: column;
}
.kv {
  display: flex;
  gap: 14px;
  padding: 10px 0;
  border-bottom: 1px solid var(--border);
  font-size: 13.5px;
}
.kv-k {
  width: 120px;
  flex-shrink: 0;
  color: var(--ink-faint);
  font-weight: 500;
}
.kv-v {
  flex: 1;
  color: var(--ink);
}
.sec-kicker {
  font-size: 11px;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.06em;
  color: var(--ink-faint);
  margin-bottom: 10px;
}
.signer-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.signer-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 10px 12px;
  border-radius: var(--r-sm);
  background: var(--surface-2);
  border: 1px solid var(--border);
}
.hist-list {
  display: flex;
  flex-direction: column;
  gap: 12px;
  position: relative;
  padding-left: 16px;
}
.hist-list::before {
  content: '';
  position: absolute;
  left: 5px;
  top: 6px;
  bottom: 6px;
  width: 1.5px;
  background: var(--border-strong);
}
.hist-row {
  position: relative;
}
.hist-dot {
  position: absolute;
  left: -15px;
  top: 5px;
  width: 9px;
  height: 9px;
  border-radius: 50%;
  background: var(--accent);
}
.hist-actor {
  display: flex;
  gap: 8px;
  font-size: 13px;
}
.hist-note {
  font-size: 13px;
  color: var(--ink-soft);
  margin-top: 2px;
}
.verify-box {
  padding: 12px 14px;
  border-radius: var(--r-sm);
  background: var(--surface-2);
  border: 1px solid var(--border);
  font-size: 13.5px;
}

@media (max-width: 1023px) {
  .stat-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
@media (max-width: 560px) {
  .stat-grid { grid-template-columns: 1fr; }
  .filter-sel { width: 100%; }
}
</style>
