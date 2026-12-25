<template>
  <div>
    <FilterBar v-model="search" placeholder="Tìm toàn sổ: số vào sổ, họ tên, số CCCD, nội dung...">
      <NSelect v-model:value="catFilter" :options="catOptions" aria-label="Lọc theo nội dung" class="filter-sel" />
      <NSelect v-model:value="kindFilter" :options="kindOptions" aria-label="Lọc theo hình thức tiếp" class="filter-sel" />
      <NSelect v-model:value="resultFilter" :options="resultOptions" aria-label="Lọc theo hướng xử lý" class="filter-sel" />
      <NInput v-model:value="fromFilter" class="filter-sel" :input-props="{ type: 'date', 'aria-label': 'Tiếp từ ngày' }" />
      <NInput v-model:value="toFilter" class="filter-sel" :input-props="{ type: 'date', 'aria-label': 'Tiếp đến ngày' }" />
      <NCheckbox v-model:checked="groupFilter">Đoàn đông người</NCheckbox>
      <BaseButton v-if="meta?.perms?.see_all" variant="secondary" size="sm" :loading="exporting" title="Xuất theo bộ lọc (không gồm từ khóa tìm kiếm)" @click="exportList">
        <AppIcon name="download" :size="14" />
        <span>Xuất Excel</span>
      </BaseButton>
      <BaseButton v-if="meta?.perms?.can_receive" variant="secondary" size="sm" :disabled="!rows.length" @click="openLedger">
        <AppIcon name="printer" :size="14" />
        <span>In sổ</span>
      </BaseButton>
      <BaseButton v-if="canCreate" size="sm" @click="openCreate">
        <AppIcon name="plus" :size="15" />
        <span>Vào sổ tiếp dân</span>
      </BaseButton>
    </FilterBar>
    <p v-if="meta?.perms?.see_all" class="faint export-note">Xuất Excel theo bộ lọc, không gồm từ khóa tìm kiếm. Tệp có họ tên, địa chỉ, số CCCD — tài liệu nội bộ.</p>
    <ReceptionLedger v-if="ledger.open" :open="ledger.open" :meta="meta" :params="ledger.params" :scope="ledger.scope" @close="closeLedger" />

    <div v-if="forbidden" class="ct-deny">
      <EmptyState icon="shield" title="Bạn không đủ quyền xem sổ tiếp công dân" :description="forbidden" />
    </div>

    <div v-else-if="loadError" class="error-banner" role="alert">
      <span><strong>Không tải được sổ tiếp công dân:</strong> {{ loadError }}</span>
      <BaseButton variant="secondary" size="sm" @click="load">Thử lại</BaseButton>
    </div>

    <SkeletonBlock v-else-if="loading" :count="4" :height="60" />

    <EmptyState
      v-else-if="!rows.length && noAccess && !hasFilter"
      icon="shield"
      title="Bạn không đủ quyền xem sổ tiếp công dân"
      description="Sổ tiếp công dân chỉ mở cho Tổ Tiếp dân và người được cấp quyền xem. Quyền quản trị hệ thống không tự bao gồm quyền xem dữ liệu công dân."
    />

    <EmptyState
      v-else-if="!rows.length"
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
      <DataTable :columns="columns" :rows="rows" :scroll-x="1180" :selected-key="detail?.id ?? null" @row-click="openDetail">
        <template #cell-code="{ row }"><div class="cell-primary mono-strong">{{ row.code }}</div></template>
        <template #cell-received_at="{ row }">
          <div class="tabular">{{ fmtDateTime(row.received_at) }}</div>
          <div class="faint cell-sub">{{ shortLabel(L(meta, 'reception_kind', row.kind)) }}</div>
        </template>
        <template #cell-full_name="{ row }">
          <div v-if="row.identity_hidden" class="chip-row"><StatusChip tone="danger" icon="shield">{{ row.full_name }}</StatusChip></div>
          <template v-else>
            <div class="cell-primary">{{ row.full_name || row.representatives?.[0]?.full_name || '—' }}</div>
            <div v-if="row.address" class="faint cell-sub">{{ row.address }}</div>
          </template>
          <div v-if="row.is_group || (row.confidential && !row.identity_hidden)" class="chip-row">
            <StatusChip v-if="row.is_group" tone="info" icon="users">Đoàn {{ row.group_size || '' }} người</StatusChip>
            <StatusChip v-if="row.confidential && !row.identity_hidden" tone="danger" icon="shield">Giữ bí mật</StatusChip>
          </div>
        </template>
        <template #cell-content="{ row }"><div class="cell-clip">{{ row.content }}</div></template>
        <template #cell-category="{ row }">
          <StatusChip :tone="catTone(row.category)">{{ shortLabel(L(meta, 'reception_category', row.category)) }}</StatusChip>
        </template>
        <template #cell-result="{ row }">
          <div>{{ L(meta, 'reception_result', row.result) }}</div>
          <div v-if="row.petition_code" class="faint cell-sub">Đơn <button type="button" class="link-btn mono-strong" @click.stop="$emit('open-petition', row.petition_id)">{{ row.petition_code }}</button></div>
        </template>
        <template #cell-receiver_name="{ row }">{{ [row.host_name, row.receiver_name].filter(Boolean).join(', ') || '—' }}</template>
      </DataTable>
      <div v-if="total > PAGE_SIZE" class="tool-row ct-foot-note">
        <span class="faint">Trang {{ page }}/{{ Math.ceil(total / PAGE_SIZE) }} · {{ total }} lượt</span>
        <BaseButton variant="secondary" size="sm" :disabled="page <= 1" @click="goPage(-1)">Trang trước</BaseButton>
        <BaseButton variant="secondary" size="sm" :disabled="page * PAGE_SIZE >= total" @click="goPage(1)">Trang sau</BaseButton>
      </div>
    </template>

    <DetailDrawer :open="drawerOpen" :width="640" @close="closeDrawer">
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
              <StatusChip v-if="Number(detail.visits) > 0" tone="review">Đã đến {{ Number(detail.visits) + 1 }} lần (kể cả lần này)</StatusChip>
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
          <div v-if="coNames" class="kv"><span class="kv-k">Người cùng tiếp</span><span class="kv-v">{{ coNames }}</span></div>
          <div v-if="detail.petition_code" class="kv">
            <span class="kv-k">Đơn đã vào sổ</span>
            <span class="kv-v"><button type="button" class="link-btn mono-strong" @click="$emit('open-petition', detail.petition_id)">{{ detail.petition_code }}</button></span>
          </div>
          <div class="kv"><span class="kv-k">Người vào sổ</span><span class="kv-v">{{ dash(detail.created_by_name) }} · <span class="tabular">{{ fmtDateTime(detail.created_at) }}</span></span></div>
        </div>

        <FilesBox
          kind="receptions"
          :record-id="detail.id"
          :files="detail.files || []"
          :hidden="detail.files_hidden"
          :can-upload="!!detail.can_edit"
          @changed="refreshAfterChange"
        />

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
import { computed, onMounted, reactive, ref, watch } from 'vue';
import { NCheckbox, NInput, NSelect } from 'naive-ui';
import { api } from '@/api/client';
import { citizenApi } from '@/api/citizen';
import { useToastStore } from '@/stores/toast';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import DataTable from '@/components/ui/DataTable.vue';
import DetailDrawer from '@/components/ui/DetailDrawer.vue';
import EmptyState from '@/components/ui/EmptyState.vue';
import FilterBar from '@/components/ui/FilterBar.vue';
import SkeletonBlock from '@/components/ui/SkeletonBlock.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import FilesBox from './FilesBox.vue';
import FormDialog from './FormDialog.vue';
import PetitionForm from './PetitionForm.vue';
import ReceptionForm from './ReceptionForm.vue';
import ReceptionLedger from './ReceptionLedger.vue';
import { qv, useCitizenQuery } from './query';
import { L, apiDelete, catTone, dash, fmtDate, fmtDateTime, loadUserOptions, optsOf, shortLabel } from './shared';

const props = defineProps({
  meta: { type: Object, default: null }
});
const emit = defineEmits(['changed', 'open-petition']);

const toast = useToastStore();

const PAGE_SIZE = 500;
const { route, patch } = useCitizenQuery();
const q0 = route.query; // bộ lọc theo địa chỉ trang; từ khóa không bao giờ nằm trên URL
const search = ref('');
const catFilter = ref(qv(q0.category) || 'all');
const kindFilter = ref(qv(q0.kind) || 'all');
const resultFilter = ref(qv(q0.result) || 'all');
const fromFilter = ref(qv(q0.from));
const toFilter = ref(qv(q0.to));
const groupFilter = ref(qv(q0.group) === '1');
const page = ref(Number(qv(q0.page)) || 1);
const ledger = reactive({ open: false, params: {}, scope: '' });
const exporting = ref(false);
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
  { key: 'code', label: 'Số vào sổ', width: '132px' },
  { key: 'received_at', label: 'Thời gian', width: '140px' },
  { key: 'full_name', label: 'Công dân', width: '200px' },
  { key: 'content', label: 'Nội dung trình bày' },
  { key: 'category', label: 'Phân loại', width: '120px' },
  { key: 'result', label: 'Hướng xử lý', width: '180px' },
  { key: 'receiver_name', label: 'Người tiếp', width: '150px' }
];

const lb = computed(() => props.meta?.labels || {});
const catOptions = computed(() => [{ label: 'Mọi nội dung', value: 'all' }, ...optsOf(lb.value.reception_category, true)]);
const kindOptions = computed(() => [{ label: 'Mọi hình thức tiếp', value: 'all' }, ...optsOf(lb.value.reception_kind, true)]);
const resultOptions = computed(() => [{ label: 'Mọi hướng xử lý', value: 'all' }, ...optsOf(lb.value.reception_result)]);
const noAccess = computed(() => !props.meta?.perms?.see_all && !props.meta?.perms?.can_receive);
const hasFilter = computed(() => !!search.value.trim() || Object.keys(listParams()).some((k) => !['size', 'page'].includes(k)));
const coNames = computed(() => (detail.value?.co_receivers || []).map((id) => userOptions.value.find((o) => o.value === id)?.label || `#${id}`).join(', '));

// Tìm kiếm chạy ở MÁY CHỦ qua POST …/search: từ khóa (họ tên, số CCCD) nằm trong thân yêu cầu chứ không trên URL.
function listParams() {
  const p = { size: String(PAGE_SIZE), page: String(page.value) };
  if (catFilter.value !== 'all') p.category = catFilter.value;
  if (kindFilter.value !== 'all') p.kind = kindFilter.value;
  if (resultFilter.value !== 'all') p.result = resultFilter.value;
  if (fromFilter.value) p.from = fromFilter.value;
  if (toFilter.value) p.to = toFilter.value;
  if (groupFilter.value) p.group = '1';
  return p;
}

let loadSeq = 0;
let searchTimer = 0;

async function load() {
  const seq = ++loadSeq;
  loadError.value = '';
  forbidden.value = '';
  loading.value = true;
  try {
    const p = listParams();
    const q = search.value.trim();
    const res = q ? await api.post('/api/citizen/receptions/search', { ...p, q }) : await api.get(`/api/citizen/receptions?${new URLSearchParams(p).toString()}`);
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
  fromFilter.value = '';
  toFilter.value = '';
  groupFilter.value = false;
}
function reloadFirst() {
  page.value = 1;
  load();
}
function goPage(d) {
  page.value += d;
  load();
  syncFilters();
}
function syncFilters() {
  const p = listParams();
  patch({
    category: p.category || '', kind: p.kind || '', result: p.result || '', from: p.from || '', to: p.to || '', group: p.group || '',
    page: page.value > 1 ? String(page.value) : ''
  });
}
watch([catFilter, kindFilter, resultFilter, fromFilter, toFilter, groupFilter], () => {
  reloadFirst();
  syncFilters();
});
watch(search, () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(reloadFirst, 350);
});

async function exportList() {
  exporting.value = true;
  try {
    await citizenApi.exportReceptions(listParams());
  } catch (e) {
    toast.push(e?.message || 'Không xuất được sổ tiếp công dân', 'danger');
  } finally {
    exporting.value = false;
  }
}

async function fetchDetail(id) {
  return api.get(`/api/citizen/receptions/${id}`);
}

async function loadDetail(id) {
  drawerOpen.value = true;
  detailLoading.value = true;
  detail.value = null;
  try {
    detail.value = await fetchDetail(id);
    if (!detail.value) throw new Error('Không tìm thấy lượt tiếp');
    if ((detail.value.co_receivers || []).length) ensureUsers();
  } catch (e) {
    toast.push(e?.status === 403 ? (e?.message || 'Bạn không đủ quyền xem lượt tiếp này') : (e?.message || 'Không tải được chi tiết lượt tiếp'), 'danger');
    closeDrawer();
  } finally {
    detailLoading.value = false;
  }
}
async function openDetail(row) {
  if (Number(qv(route.query.id)) === row.id) await loadDetail(row.id);
  else patch({ tab: 'receptions', id: String(row.id) });
}
function closeDrawer() {
  drawerOpen.value = false;
  patch({ id: '' });
}

function openLedger() {
  const { size, page: _page, ...params } = listParams();
  const text = search.value.trim();
  if (text) params.q = text;
  const filters = [
    params.category ? shortLabel(L(props.meta, 'reception_category', params.category)) : '',
    params.kind ? shortLabel(L(props.meta, 'reception_kind', params.kind)) : '',
    params.result ? L(props.meta, 'reception_result', params.result) : '',
    params.group ? 'đoàn đông người' : '',
    text ? 'theo từ khóa tìm kiếm' : ''
  ].filter(Boolean);
  Object.assign(ledger, { open: true, params, scope: filters.length ? `Sổ in theo bộ lọc: ${filters.join('; ')}` : '' });
}
function closeLedger() {
  ledger.open = false;
  patch({ print: '' });
}

async function refreshAfterChange() {
  const id = detail.value?.id;
  await load();
  emit('changed');
  if (id && drawerOpen.value) {
    try {
      detail.value = await fetchDetail(id);
    } catch {
      closeDrawer();
    }
  }
}

async function ensureUsers() {
  if (userOptions.value.length) return;
  try {
    userOptions.value = await loadUserOptions();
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
  delError.value = '';
  acting.value = true;
  try {
    await apiDelete(`/api/citizen/receptions/${x.id}`, { reason: vals.reason });
    toast.push(`Đã xóa lượt tiếp ${x.code}`, 'ok');
    delOpen.value = false;
    closeDrawer();
    detail.value = null;
    await load();
    emit('changed');
  } catch (e) {
    delError.value = e?.status === 403 ? (e?.message || 'Bạn không đủ quyền xóa lượt tiếp') : (e?.message || 'Không xóa được lượt tiếp');
  } finally {
    acting.value = false;
  }
}

watch(() => [qv(route.query.tab), qv(route.query.id)], async ([tab, v]) => {
  if (tab !== 'receptions') return;
  const id = Number(v) || 0;
  if (!id) drawerOpen.value = false;
  else if (!drawerOpen.value || detail.value?.id !== id) await loadDetail(id);
});

onMounted(async () => {
  const loaded = load();
  const id = Number(qv(route.query.id)) || 0;
  if (id) loadDetail(id);
  if (qv(route.query.print) === '1' && props.meta?.perms?.can_receive) {
    await loaded;
    openLedger();
  }
});
defineExpose({ openCreate, reload: load });
</script>

<style scoped src="./citizen.css"></style>
<style scoped>
.export-note { margin: -6px 0 10px; font-size: 12px; }
</style>
