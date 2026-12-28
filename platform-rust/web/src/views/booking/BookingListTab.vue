<template>
  <div>
    <div class="ls-scopes">
      <button v-for="s in scopes" :key="s.key" type="button" :class="['ls-chip', { active: scope === s.key }]" @click="setScope(s.key)">
        {{ s.label }} <span v-if="counts[s.key]" class="tabular">({{ counts[s.key] }})</span>
      </button>
    </div>

    <FilterBar v-model="q" placeholder="Tìm mục đích, điểm đến, người đặt...">
      <NSelect v-model:value="kind" clearable :options="kinds" placeholder="Loại tài nguyên" style="width: 150px" />
      <NSelect v-model:value="resourceKey" clearable filterable :options="resourceOpts" placeholder="Tài nguyên cụ thể" style="width: 190px" />
      <NSelect v-if="scope !== 'approve'" v-model:value="status" clearable :options="statusOptions" placeholder="Trạng thái" style="width: 170px" />
      <NSelect v-model:value="when" :options="whenOptions" style="width: 130px" />
      <NDatePicker v-model:formatted-value="from" type="date" clearable value-format="yyyy-MM-dd" format="dd/MM/yyyy" placeholder="Từ ngày" style="width: 135px" />
      <NDatePicker v-model:formatted-value="to" type="date" clearable value-format="yyyy-MM-dd" format="dd/MM/yyyy" placeholder="Đến ngày" style="width: 135px" />
      <NSelect v-model:value="limit" :options="limitOptions" style="width: 115px" aria-label="Số dòng tối đa" />
      <BaseButton variant="ghost" size="sm" @click="exportExcel">Xuất Excel</BaseButton>
    </FilterBar>

    <StateView
      :state="state"
      :message="errorMsg"
      :title="state === 'empty' ? (scope === 'approve' ? 'Không có lượt đặt chờ bạn duyệt' : 'Không có lượt đặt') : ''"
      icon="list"
      @retry="load"
    >
      <DataTable :columns="columns" :rows="rows" :scroll-x="900" @row-click="(row) => emit('open', row.id)">
        <template #cell-start_at="{ row }">
          <div class="tabular">{{ hm(row.start_at) }}–{{ hm(row.end_at) }}</div>
          <div class="faint">{{ fmtDate(row.start_at) }}<template v-if="row.start_at.slice(0, 10) !== row.end_at.slice(0, 10)"> đến {{ fmtDate(row.end_at) }}</template></div>
        </template>
        <template #cell-resource_label="{ row }">
          <b>{{ row.resource_label }}</b><div class="faint">{{ KIND_LABELS[row.resource_kind] }}</div>
        </template>
        <template #cell-title="{ row }">
          <div>{{ row.title }}</div><div v-if="row.destination" class="faint">{{ row.destination }}</div>
        </template>
        <template #cell-requester_name="{ row }">
          <div>{{ row.requester_name || '—' }}</div><div class="faint">{{ row.department_name }}</div>
        </template>
        <template #cell-status="{ row }">
          <div class="ls-chips">
            <StatusChip :tone="statusMeta(BK_STATUS, row.status).tone">{{ statusMeta(BK_STATUS, row.status).label }}</StatusChip>
            <StatusChip v-if="notReturned(row)" tone="danger">Chưa trả</StatusChip>
          </div>
        </template>
        <template #cell-_actions="{ row }">
          <div v-if="row.can_approve" class="ls-acts">
            <BaseButton variant="ok" size="sm" :loading="acting === row.id" @click="approve(row)">Duyệt</BaseButton>
            <BaseButton variant="secondary" size="sm" @click="rejecting = row">Từ chối</BaseButton>
          </div>
        </template>
      </DataTable>
      <div class="faint ls-total">
        {{ rows.length }} lượt đặt<template v-if="rows.length >= limit"> (có thể còn nữa — hãy tăng giới hạn hoặc lọc thêm)</template>
      </div>
    </StateView>

    <ConfirmModal
      :open="!!rejecting"
      title="Từ chối lượt đặt"
      reason-label="Lý do từ chối"
      reason-mode="required"
      ok-text="Từ chối"
      danger
      :loading="!!acting"
      @close="rejecting = null"
      @confirm="reject"
    />
  </div>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { NDatePicker, NSelect } from 'naive-ui';
import { bookingApi } from '@/api/booking';
import { useToastStore } from '@/stores/toast';
import { useUrlQuery } from '@/composables/useUrlQuery';
import { fmtDate } from '@/utils/format';
import { statusMeta } from '@/utils/status';
import BaseButton from '@/components/ui/BaseButton.vue';
import DataTable from '@/components/ui/DataTable.vue';
import FilterBar from '@/components/ui/FilterBar.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import StateView from '@/components/shared/StateView.vue';
import ConfirmModal from '@/components/shared/ConfirmModal.vue';
import { BK_STATUS, KIND_LABELS, hm, notReturned, resKey } from './bookingShared';

const props = defineProps({
  kinds: { type: Array, required: true },
  isApprover: { type: Boolean, default: false },
  counts: { type: Object, default: () => ({}) },
  initialScope: { type: String, default: 'mine' },
  version: { type: Number, default: 0 }
});
const emit = defineEmits(['open', 'changed']);
const toast = useToastStore();
const { setQuery, getParam } = useUrlQuery();

const scope = ref(getParam('scope', '') || props.initialScope);
const q = ref(getParam('q', ''));
const kind = ref(getParam('kind', '') || null);
// Mã tài nguyên của phòng họp và xe / thiết bị đếm riêng nên khóa chọn phải gồm cả loại.
const resourceKey = ref(Number(getParam('resource_id', '')) && getParam('kind', '') ? `${getParam('kind', '')}:${Number(getParam('resource_id', ''))}` : null);
const when = ref(getParam('when', 'all') || 'all');
const status = ref(getParam('status', '') || null);
const from = ref(getParam('from', '') || null);
const to = ref(getParam('to', '') || null);
const limit = ref(Number(getParam('limit', '')) || 300);
const resources = ref([]);
const rows = ref([]);
const loading = ref(true);
const errorMsg = ref('');
const acting = ref(null);
const rejecting = ref(null);

const whenOptions = [
  { value: 'all', label: 'Mọi thời điểm' },
  { value: 'upcoming', label: 'Sắp tới' }
];
const limitOptions = [
  { value: 300, label: '300 dòng' },
  { value: 500, label: '500 dòng' },
  { value: 1000, label: '1000 dòng' }
];
const resourceOpts = computed(() =>
  resources.value
    .filter((r) => !kind.value || r.kind === kind.value)
    .map((r) => ({ value: resKey(r), label: r.label || r.name }))
);

const scopes = computed(() => [
  { key: 'mine', label: 'Của tôi' },
  ...(props.isApprover ? [{ key: 'approve', label: 'Chờ tôi duyệt' }] : []),
  { key: 'all', label: 'Tất cả' }
]);
const statusOptions = [
  { value: 'open', label: 'Chờ duyệt, đã duyệt' },
  ...['pending', 'approved', 'completed', 'rejected', 'cancelled'].map((value) => ({ value, label: BK_STATUS[value].label }))
];
const columns = [
  { key: 'start_at', label: 'Thời gian', width: 170 },
  { key: 'resource_label', label: 'Tài nguyên', minWidth: 170 },
  { key: 'title', label: 'Mục đích', minWidth: 200 },
  { key: 'requester_name', label: 'Người sử dụng', width: 160 },
  { key: 'status', label: 'Trạng thái', width: 130 },
  { key: '_actions', label: '', width: 180 }
];
const state = computed(() => (loading.value ? 'loading' : errorMsg.value ? 'error' : !rows.value.length ? 'empty' : 'ready'));

let seq = 0;
async function load() {
  const my = ++seq;
  loading.value = true;
  errorMsg.value = '';
  try {
    const r = await bookingApi.list(filterQuery());
    if (my === seq) rows.value = Array.isArray(r) ? r : [];
  } catch (e) {
    if (my === seq) errorMsg.value = e.message;
  } finally {
    if (my === seq) loading.value = false;
  }
}

async function exportExcel() {
  try {
    await bookingApi.exportList(filterQuery());
  } catch (e) {
    toast.push(e.message, 'danger');
  }
}

function filterQuery() {
    const [resKind, resId] = resourceKey.value ? resourceKey.value.split(':') : [];
    return {
      scope: scope.value,
      kind: resKind || kind.value,
      resource_id: resId || undefined,
      when: when.value === 'upcoming' ? 'upcoming' : undefined,
      status: scope.value === 'approve' ? '' : status.value,
      q: q.value.trim(),
      from: from.value,
      to: to.value,
      limit: limit.value
    };
}

function setScope(key) {
  scope.value = key;
}

function syncQuery() {
  const [resKind, resId] = resourceKey.value ? resourceKey.value.split(':') : [];
  setQuery({
    scope: scope.value === 'mine' ? '' : scope.value,
    q: q.value.trim(),
    kind: resKind || kind.value || '',
    resource_id: resId || '',
    when: when.value === 'upcoming' ? 'upcoming' : '',
    status: status.value || '',
    from: from.value || '',
    to: to.value || '',
    limit: limit.value !== 300 ? limit.value : ''
  });
}

let timer = null;
watch(q, () => { clearTimeout(timer); timer = setTimeout(() => { syncQuery(); load(); }, 300); });
watch(kind, (k) => { if (k && resourceKey.value && !resourceKey.value.startsWith(`${k}:`)) resourceKey.value = null; });
watch([scope, kind, resourceKey, when, status, from, to, limit], () => { syncQuery(); load(); });
watch(() => props.version, load);
watch(() => props.initialScope, (v) => { scope.value = v; });
onMounted(async () => {
  try {
    const res = await bookingApi.resources({});
    resources.value = Array.isArray(res) ? res : [];
  } catch { /* ignore */ }
  load();
});
onBeforeUnmount(() => clearTimeout(timer));

async function approve(row) {
  acting.value = row.id;
  try {
    await bookingApi.approve(row.id, null);
    toast.push('Đã duyệt', 'ok');
    emit('changed');
  } catch (e) {
    toast.push(e.message, 'danger', 6000);
  } finally {
    acting.value = null;
  }
}

async function reject(note) {
  acting.value = rejecting.value.id;
  try {
    await bookingApi.reject(rejecting.value.id, note);
    toast.push('Đã từ chối', 'ok');
    rejecting.value = null;
    emit('changed');
  } catch (e) {
    toast.push(e.message, 'danger', 6000);
  } finally {
    acting.value = null;
  }
}
</script>

<style scoped>
.ls-scopes { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 12px; }
.ls-chip { padding: 5px 12px; border-radius: var(--r-pill); border: 1px solid var(--border); background: var(--surface); color: var(--ink-soft); font-size: 12.5px; font-weight: 600; cursor: pointer; }
.ls-chip.active { background: var(--accent-soft); border-color: var(--accent); color: var(--accent-strong); }
.ls-chips, .ls-acts { display: flex; gap: 6px; flex-wrap: wrap; }
.ls-total { margin-top: 8px; font-size: 12.5px; }
</style>
