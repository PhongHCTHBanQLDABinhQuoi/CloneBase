<template>
  <div>
    <FilterBar v-model="search" placeholder="Tìm toàn sổ: số vào sổ, họ tên, số CCCD, nội dung...">
      <NSelect v-model:value="catFilter" :options="catOptions" aria-label="Lọc theo nội dung" class="filter-sel" />
      <NSelect v-model:value="kindFilter" :options="kindOptions" aria-label="Lọc theo hình thức tiếp" class="filter-sel" />
      <NSelect v-model:value="resultFilter" :options="resultOptions" aria-label="Lọc theo hướng xử lý" class="filter-sel" />
      <BaseButton v-if="canCreate" size="sm" @click="openCreate">
        <AppIcon name="plus" :size="15" />
        <span>Vào sổ tiếp dân</span>
      </BaseButton>
    </FilterBar>

    <div v-if="forbidden" class="ct-deny">
      <EmptyState icon="shield" title="Bạn không đủ quyền xem sổ tiếp công dân" :description="forbidden" />
    </div>

    <div v-else-if="loadError" class="error-banner" role="alert">
      <span><strong>Không tải được sổ tiếp công dân:</strong> {{ loadError }}</span>
      <BaseButton variant="secondary" size="sm" @click="load">Thử lại</BaseButton>
    </div>

    <SkeletonBlock v-else-if="loading" :count="4" :height="60" />

    <EmptyState
      v-else-if="!filteredRows.length && noAccess && !hasFilter"
      icon="shield"
      title="Bạn không đủ quyền xem sổ tiếp công dân"
      description="Sổ tiếp công dân chỉ mở cho Tổ Tiếp dân và người được cấp quyền xem. Quyền quản trị hệ thống không tự bao gồm quyền xem dữ liệu công dân."
    />

    <EmptyState
      v-else-if="!filteredRows.length"
      icon="users"
      :title="hasFilter ? 'Không tìm thấy lượt tiếp phù hợp' : 'Chưa có lượt tiếp công dân nào'"
      :description="hasFilter ? 'Thử đổi từ khóa hoặc điều kiện lọc.' : 'Các lượt tiếp được vào sổ sẽ hiển thị tại đây.'"
    >
      <template #action>
        <div class="ct-empty-act">
          <BaseButton v-if="hasFilter" variant="secondary" size="sm" @click="resetFilters">Xóa bộ lọc</BaseButton>
          <BaseButton v-if="canCreate" size="sm" @click="openCreate">
            <AppIcon name="plus" :size="15" />
            <span>Vào sổ tiếp dân</span>
          </BaseButton>
        </div>
      </template>
    </EmptyState>

    <template v-else>
      <DataTable :columns="columns" :rows="filteredRows" :selected-key="detail?.id ?? null" @row-click="openDetail">
        <template #cell-code="{ row }">
          <div class="cell-primary mono-strong">{{ row.code }}</div>
          <div class="faint cell-sub tabular">{{ fmtDateTime(row.received_at) }}</div>
        </template>
        <template #cell-full_name="{ row }">
          <div class="cell-primary">{{ row.full_name || (row.is_group ? 'Đoàn đông người' : '—') }}</div>
          <div class="faint cell-sub cell-clip">{{ row.content }}</div>
          <div v-if="row.is_group || row.confidential" class="chip-row">
            <StatusChip v-if="row.is_group" tone="info" icon="users">Đoàn {{ row.group_size || '' }} người</StatusChip>
            <StatusChip v-if="row.confidential" tone="danger" icon="shield">Giữ bí mật</StatusChip>
          </div>
        </template>
        <template #cell-category="{ row }">
          <StatusChip :tone="catTone(row.category)">{{ shortLabel(L(meta, 'reception_category', row.category)) }}</StatusChip>
        </template>
        <template #cell-kind="{ row }">{{ shortLabel(L(meta, 'reception_kind', row.kind)) }}</template>
        <template #cell-result="{ row }">
          <div>{{ L(meta, 'reception_result', row.result) }}</div>
          <div v-if="row.petition_code" class="faint cell-sub">Đơn <span class="mono-strong">{{ row.petition_code }}</span></div>
        </template>
        <template #cell-receiver_name="{ row }">{{ row.receiver_name || '—' }}</template>
      </DataTable>
      <p v-if="total > rows.length" class="faint ct-foot-note">
        Đang hiển thị {{ rows.length }}/{{ total }} lượt tiếp mới nhất theo bộ lọc; thu hẹp bằng bộ lọc để xem các lượt còn lại.
      </p>
    </template>

    <DetailDrawer :open="drawerOpen" :width="640" @close="drawerOpen = false">
      <template #header>
        <div>
          <h3 class="dr-title">Lượt tiếp {{ detail?.code || '' }}</h3>
          <div v-if="detail" class="chip-row" style="margin-top: 6px">
            <StatusChip :tone="catTone(detail.category)">{{ shortLabel(L(meta, 'reception_category', detail.category)) }}</StatusChip>
            <StatusChip tone="todo">{{ shortLabel(L(meta, 'reception_kind', detail.kind)) }}</StatusChip>
            <StatusChip v-if="detail.confidential" tone="danger" icon="shield">Giữ bí mật danh tính</StatusChip>
          </div>
        </div>
      </template>

      <SkeletonBlock v-if="detailLoading" :count="4" :height="52" />
      <div v-else-if="detail">
        <div v-for="(w, i) in detail.warnings || []" :key="i" class="secret-box" style="margin: 0 0 10px">
          <AppIcon name="alert" :size="16" />
          <span>{{ w }}</span>
        </div>

        <div class="sec-kicker" style="margin-top: 0">Buổi tiếp</div>
        <div class="kv-list">
          <div class="kv"><span class="kv-k">Thời gian tiếp</span><span class="kv-v tabular">{{ fmtDateTime(detail.received_at) }}</span></div>
          <div class="kv"><span class="kv-k">Hình thức</span><span class="kv-v">{{ L(meta, 'reception_kind', detail.kind) }}</span></div>
          <div class="kv"><span class="kv-k">Người tiếp</span><span class="kv-v">{{ dash(detail.receiver_name) }}</span></div>
          <div v-if="detail.host_name" class="kv"><span class="kv-k">Lãnh đạo chủ trì</span><span class="kv-v">{{ detail.host_name }}</span></div>
          <div v-if="detail.schedule" class="kv">
            <span class="kv-k">Theo lịch tiếp</span>
            <span class="kv-v">{{ detail.schedule.title }} · <span class="tabular">{{ fmtDate(detail.schedule.date) }} {{ detail.schedule.start_time }}–{{ detail.schedule.end_time }}</span></span>
          </div>
        </div>

        <div class="sec-kicker">Công dân</div>
        <div v-if="detail.identity_hidden" class="secret-box" style="margin-top: 0">
          <AppIcon name="shield" :size="16" />
          <span>{{ detail.full_name || 'Danh tính được giữ bí mật' }} — bạn không có quyền xem danh tính công dân của lượt tiếp này.</span>
        </div>
        <div v-else class="people" style="margin-top: 0">
          <div class="person">
            <div class="person-name">
              <strong>{{ detail.full_name || '—' }}</strong>
              <StatusChip v-if="detail.is_group" tone="info" icon="users">Đoàn {{ detail.group_size || '' }} người</StatusChip>
            </div>
            <div class="person-grid">
              <span class="kv-k">CCCD</span><span class="tabular">{{ dash(detail.id_number) }}</span>
              <span class="kv-k">Địa chỉ</span><span>{{ dash(detail.address) }}</span>
              <span class="kv-k">Điện thoại</span><span class="tabular">{{ dash(detail.phone) }}</span>
            </div>
          </div>
          <div v-for="(x, i) in detail.representatives || []" :key="i" class="person">
            <div class="person-name"><strong>{{ x.full_name || '—' }}</strong><StatusChip tone="accent">Đại diện</StatusChip></div>
            <div class="person-grid">
              <span class="kv-k">CCCD</span><span class="tabular">{{ dash(x.id_number) }}</span>
              <span class="kv-k">Địa chỉ</span><span>{{ dash(x.address) }}</span>
              <span class="kv-k">Điện thoại</span><span class="tabular">{{ dash(x.phone) }}</span>
            </div>
          </div>
        </div>
        <p v-if="Number(detail.visits) > 0" class="faint basis">Công dân này đã có {{ detail.visits }} lượt tiếp khác trong sổ.</p>

        <div class="sec-kicker">Nội dung, hướng xử lý</div>
        <div class="kv-list">
          <div v-if="detail.field" class="kv"><span class="kv-k">Lĩnh vực</span><span class="kv-v">{{ detail.field }}</span></div>
          <div v-if="detail.project_name" class="kv"><span class="kv-k">Dự án liên quan</span><span class="kv-v">{{ detail.project_name }}</span></div>
          <div class="kv"><span class="kv-k">Nội dung trình bày</span><span class="kv-v pre">{{ detail.content }}</span></div>
          <div class="kv">
            <span class="kv-k">Hướng xử lý</span>
            <span class="kv-v">
              {{ L(meta, 'reception_result', detail.result) }}
              <div v-if="detail.refuse_reason" class="faint">{{ L(meta, 'refuse_reason', detail.refuse_reason) }}</div>
              <div v-if="detail.to_org" class="faint">Cơ quan có thẩm quyền: {{ detail.to_org }}</div>
            </span>
          </div>
          <div v-if="detail.result_note" class="kv"><span class="kv-k">Hướng dẫn, trả lời</span><span class="kv-v pre">{{ detail.result_note }}</span></div>
          <div v-if="detail.petition_code" class="kv"><span class="kv-k">Đơn đã vào sổ</span><span class="kv-v mono-strong">{{ detail.petition_code }}</span></div>
          <div class="kv"><span class="kv-k">Người vào sổ</span><span class="kv-v">{{ dash(detail.created_by_name) }} · <span class="tabular">{{ fmtDateTime(detail.created_at) }}</span></span></div>
        </div>

        <template v-if="(detail.files || []).length || Number(detail.files_hidden) > 0">
          <div class="sec-kicker">Tệp đính kèm</div>
          <div v-if="Number(detail.files_hidden) > 0" class="secret-box" style="margin-top: 0">
            <AppIcon name="shield" :size="16" />
            <span>Có {{ detail.files_hidden }} tệp — chỉ người được xem danh tính mới mở được.</span>
          </div>
          <div v-if="(detail.files || []).length" class="sub-list">
            <div v-for="x in detail.files" :key="x.id" class="sub-item">
              <AppIcon name="file" :size="15" />
              <div class="sub-main">{{ x.original_name }}</div>
            </div>
          </div>
        </template>

        <template v-if="(detail.history || []).length">
          <div class="sec-kicker">Lịch sử</div>
          <div class="hist-list">
            <div v-for="h in detail.history" :key="h.id" class="hist-row">
              <span class="hist-dot" aria-hidden="true"></span>
              <div class="hist-content">
                <div class="hist-actor">
                  <b>{{ h.user_name || 'Hệ thống' }}</b>
                  <span class="mono">{{ fmtDateTime(h.created_at) }}</span>
                </div>
                <div v-if="h.text" class="hist-note">{{ h.text }}</div>
              </div>
            </div>
          </div>
        </template>
      </div>

      <template #footer>
        <template v-if="detail && !detailLoading">
          <BaseButton v-if="detail.can_petition" size="sm" @click="openPetition">
            <AppIcon name="inbox" :size="15" />
            <span>Vào sổ đơn thư</span>
          </BaseButton>
          <BaseButton v-if="detail.can_edit" variant="secondary" size="sm" @click="openEdit">
            <AppIcon name="pen" :size="15" />
            <span>Sửa</span>
          </BaseButton>
          <BaseButton v-if="detail.can_delete" variant="danger" size="sm" @click="openDelete">
            <AppIcon name="x" :size="15" />
            <span>Xóa</span>
          </BaseButton>
          <span v-if="!detail.can_petition && !detail.can_edit && !detail.can_delete" class="faint">Chỉ xem theo phạm vi quyền</span>
        </template>
      </template>
    </DetailDrawer>

    <ReceptionForm :open="formOpen" :meta="meta" :reception="formReception" :user-options="userOptions" @close="formOpen = false" @saved="onSaved" />

    <PetitionForm
      :open="petitionOpen"
      :meta="meta"
      :from-reception="detail"
      :user-options="userOptions"
      @close="petitionOpen = false"
      @saved="onPetitionSaved"
    />

    <FormDialog
      :open="delOpen"
      :title="`Xóa lượt tiếp ${detail?.code || ''}`"
      intro="Lượt tiếp sẽ bị loại khỏi sổ tiếp công dân và các báo cáo. Chỉ dùng khi vào sổ nhầm hoặc trùng bản ghi."
      intro-tone="warn"
      :fields="delFields"
      submit-text="Xóa lượt tiếp"
      variant="danger"
      :busy="acting"
      :error="delError"
      form-id="ct-reception-del"
      @close="delOpen = false"
      @submit="submitDelete"
    />
  </div>
</template>

<script setup>
// Sổ tiếp công dân: danh sách, chi tiết, vào sổ / sửa, xóa (quản lý), vào sổ đơn thư từ lượt tiếp.
import { computed, onMounted, ref, watch } from 'vue';
import { NSelect } from 'naive-ui';
import { api } from '@/api/client';
import { useAuthStore } from '@/stores/auth';
import { useToastStore } from '@/stores/toast';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import DataTable from '@/components/ui/DataTable.vue';
import DetailDrawer from '@/components/ui/DetailDrawer.vue';
import EmptyState from '@/components/ui/EmptyState.vue';
import FilterBar from '@/components/ui/FilterBar.vue';
import SkeletonBlock from '@/components/ui/SkeletonBlock.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import FormDialog from './FormDialog.vue';
import PetitionForm from './PetitionForm.vue';
import ReceptionForm from './ReceptionForm.vue';
import { L, apiDelete, catTone, dash, fmtDate, fmtDateTime, optsOf, shortLabel } from './shared';
import { SAMPLE_USERS, sampleReception, sampleReceptions } from './sample';

const props = defineProps({
  meta: { type: Object, default: null }
});
const emit = defineEmits(['changed']);

const auth = useAuthStore();
const toast = useToastStore();

const PAGE_SIZE = 500;
const search = ref('');
const catFilter = ref('all');
const kindFilter = ref('all');
const resultFilter = ref('all');
const loading = ref(false);
const loadError = ref('');
const forbidden = ref('');
const rows = ref([]);
const total = ref(0);
const canCreate = ref(false);

const drawerOpen = ref(false);
const detailLoading = ref(false);
const detail = ref(null);
const acting = ref(false);

const formOpen = ref(false);
const formReception = ref(null);
const petitionOpen = ref(false);
const userOptions = ref([]);
const delOpen = ref(false);
const delError = ref('');
const delFields = [{ name: 'reason', label: 'Lý do xóa', type: 'textarea', required: true, placeholder: 'Vào sổ nhầm, trùng bản ghi...' }];

const columns = [
  { key: 'code', label: 'Số vào sổ', width: '140px' },
  { key: 'full_name', label: 'Công dân / Nội dung trình bày' },
  { key: 'category', label: 'Nội dung', width: '120px' },
  { key: 'kind', label: 'Hình thức tiếp', width: '150px' },
  { key: 'result', label: 'Hướng xử lý', width: '190px' },
  { key: 'receiver_name', label: 'Người tiếp', width: '150px' }
];

const lb = computed(() => props.meta?.labels || {});
const catOptions = computed(() => [{ label: 'Mọi nội dung', value: 'all' }, ...optsOf(lb.value.reception_category, true)]);
const kindOptions = computed(() => [{ label: 'Mọi hình thức tiếp', value: 'all' }, ...optsOf(lb.value.reception_kind, true)]);
const resultOptions = computed(() => [{ label: 'Mọi hướng xử lý', value: 'all' }, ...optsOf(lb.value.reception_result)]);
const noAccess = computed(() => !props.meta?.perms?.see_all && !props.meta?.perms?.can_receive);
const hasFilter = computed(() => !!search.value.trim() || catFilter.value !== 'all' || kindFilter.value !== 'all' || resultFilter.value !== 'all');

// Tìm kiếm chạy ở MÁY CHỦ qua POST …/search: từ khóa (họ tên, số CCCD) nằm trong thân yêu cầu chứ không trên URL,
// và tìm được trên toàn sổ. Chế độ xem mẫu lọc tại trình duyệt.
const filteredRows = computed(() => {
  const q = search.value.trim().toLowerCase();
  if (!auth.previewMode || !q) return rows.value;
  return rows.value.filter((r) => `${r.code || ''} ${r.full_name || ''} ${r.content || ''} ${r.receiver_name || ''} ${r.petition_code || ''}`.toLowerCase().includes(q));
});

function sampleFiltered() {
  const res = sampleReceptions();
  res.items = res.items.filter((r) => (catFilter.value === 'all' || r.category === catFilter.value)
    && (kindFilter.value === 'all' || r.kind === kindFilter.value)
    && (resultFilter.value === 'all' || r.result === resultFilter.value));
  res.total = res.items.length;
  return res;
}

let loadSeq = 0;
let searchTimer = 0;

async function load() {
  const seq = ++loadSeq;
  loadError.value = '';
  forbidden.value = '';
  loading.value = true;
  try {
    let res;
    if (auth.previewMode) res = sampleFiltered();
    else {
      const p = { size: String(PAGE_SIZE) };
      if (catFilter.value !== 'all') p.category = catFilter.value;
      if (kindFilter.value !== 'all') p.kind = kindFilter.value;
      if (resultFilter.value !== 'all') p.result = resultFilter.value;
      const q = search.value.trim();
      res = q ? await api.post('/api/citizen/receptions/search', { ...p, q }) : await api.get(`/api/citizen/receptions?${new URLSearchParams(p).toString()}`);
    }
    if (seq !== loadSeq) return;
    rows.value = Array.isArray(res?.items) ? res.items : [];
    total.value = Number(res?.total) || rows.value.length;
    canCreate.value = !!res?.can_create;
  } catch (e) {
    if (seq !== loadSeq) return;
    rows.value = [];
    total.value = 0;
    if (e?.status === 403) forbidden.value = e?.message || 'Tài khoản chưa được cấp quyền phân hệ Tiếp công dân – Đơn thư.';
    else loadError.value = e?.message || 'Lỗi kết nối máy chủ';
  } finally {
    if (seq === loadSeq) loading.value = false;
  }
}

function resetFilters() {
  search.value = '';
  catFilter.value = 'all';
  kindFilter.value = 'all';
  resultFilter.value = 'all';
}
watch([catFilter, kindFilter, resultFilter], load);
watch(search, () => {
  if (auth.previewMode) return;
  clearTimeout(searchTimer);
  searchTimer = setTimeout(load, 350);
});

async function fetchDetail(id) {
  if (auth.previewMode) return sampleReception(id);
  return api.get(`/api/citizen/receptions/${id}`);
}

async function openDetail(row) {
  drawerOpen.value = true;
  detailLoading.value = true;
  detail.value = null;
  try {
    detail.value = await fetchDetail(row.id);
    if (!detail.value) throw new Error('Không tìm thấy lượt tiếp');
  } catch (e) {
    toast.push(e?.status === 403 ? (e?.message || 'Bạn không đủ quyền xem lượt tiếp này') : (e?.message || 'Không tải được chi tiết lượt tiếp'), 'danger');
    drawerOpen.value = false;
  } finally {
    detailLoading.value = false;
  }
}

async function refreshAfterChange() {
  const id = detail.value?.id;
  await load();
  emit('changed');
  if (id && drawerOpen.value) {
    try {
      detail.value = await fetchDetail(id);
    } catch {
      drawerOpen.value = false;
    }
  }
}

async function ensureUsers() {
  if (userOptions.value.length) return;
  try {
    const res = auth.previewMode ? SAMPLE_USERS : await api.get('/api/directory/users');
    const list = Array.isArray(res) ? res : (res?.items || res?.users || []);
    userOptions.value = list
      .filter((u) => !u.status || u.status === 'active')
      .map((u) => ({ value: u.id, label: u.department_name ? `${u.full_name} — ${u.department_name}` : (u.full_name || `#${u.id}`) }));
  } catch {
    toast.push('Không tải được danh bạ người dùng để chọn người tiếp', 'danger');
  }
}

async function openCreate() {
  await ensureUsers();
  formReception.value = null;
  formOpen.value = true;
}
async function openEdit() {
  await ensureUsers();
  formReception.value = detail.value;
  formOpen.value = true;
}
async function onSaved(res) {
  const wasEdit = !!formReception.value;
  formOpen.value = false;
  if (wasEdit) {
    await refreshAfterChange();
    return;
  }
  await load();
  emit('changed');
  if (res?.id) openDetail({ id: res.id });
}

async function openPetition() {
  await ensureUsers();
  petitionOpen.value = true;
}
async function onPetitionSaved() {
  petitionOpen.value = false;
  await refreshAfterChange();
}

function openDelete() {
  delError.value = '';
  delOpen.value = true;
}
async function submitDelete(vals) {
  const x = detail.value;
  if (!x) return;
  if (auth.previewMode) {
    toast.push('Chế độ xem mẫu: thao tác chỉ mô phỏng, không gửi lên máy chủ.', 'ok');
    delOpen.value = false;
    return;
  }
  delError.value = '';
  acting.value = true;
  try {
    await apiDelete(`/api/citizen/receptions/${x.id}`, { reason: vals.reason });
    toast.push(`Đã xóa lượt tiếp ${x.code}`, 'ok');
    delOpen.value = false;
    drawerOpen.value = false;
    detail.value = null;
    await load();
    emit('changed');
  } catch (e) {
    delError.value = e?.status === 403 ? (e?.message || 'Bạn không đủ quyền xóa lượt tiếp') : (e?.message || 'Không xóa được lượt tiếp');
  } finally {
    acting.value = false;
  }
}

onMounted(load);
defineExpose({ openCreate, reload: load });
</script>

<style scoped src="./citizen.css"></style>
