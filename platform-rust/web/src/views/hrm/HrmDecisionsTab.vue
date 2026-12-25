<template>
  <div>
    <SubNav :model-value="filters.status || 'all'" :tabs="statusTabs" aria-label="Trạng thái quyết định" @update:model-value="pickStatus" />
    <FilterBar v-model="q" placeholder="Tìm tên, số quyết định..." @update:model-value="debounced">
      <NSelect v-model:value="filters.kind" :options="kindOpts" clearable filterable placeholder="Loại quyết định" style="width: 220px" @update:value="load" />
      <NDatePicker v-model:formatted-value="filters.from" type="date" value-format="yyyy-MM-dd" format="dd/MM/yyyy" clearable placeholder="Hiệu lực từ" style="width: 140px" @update:formatted-value="load" />
      <NDatePicker v-model:formatted-value="filters.to" type="date" value-format="yyyy-MM-dd" format="dd/MM/yyyy" clearable placeholder="đến" style="width: 140px" @update:formatted-value="load" />
      <BaseButton variant="ghost" size="sm" @click="exportFile('csv')"><AppIcon name="download" :size="14" /><span>CSV</span></BaseButton>
      <BaseButton variant="ghost" size="sm" title="Excel cần máy chủ Node đang chạy" @click="exportFile('xlsx')"><AppIcon name="download" :size="14" /><span>Excel</span></BaseButton>
      <template v-if="data?.can_manage">
        <BaseButton variant="secondary" size="sm" :loading="busy" @click="runDue">Áp dụng quyết định đến hạn</BaseButton>
        <BaseButton size="sm" @click="openForm(null)"><AppIcon name="plus" :size="14" /><span>Lập quyết định</span></BaseButton>
      </template>
    </FilterBar>

    <StateView :state="viewState" icon="file" title="Chưa có quyết định" :message="error" @retry="load">
      <DataTable :columns="cols" :rows="data?.rows || []" :scroll-x="1150" @row-click="(r) => openDetail(r.id)">
        <template #cell-effective_date="{ row }">
          <div>{{ fmtDate(row.effective_date) }}</div>
          <div v-if="row.end_date" class="faint">đến {{ fmtDate(row.end_date) }}</div>
        </template>
        <template #cell-decision_no="{ row }">
          <div>{{ row.decision_no || '—' }}</div>
          <div class="faint">{{ [row.signed_date && fmtDate(row.signed_date), row.signer].filter(Boolean).join(' · ') }}</div>
        </template>
        <template #cell-changes="{ row }">{{ changeRows(row).map(([k, v]) => `${k}: ${v}`).join('; ') || '—' }}</template>
        <template #cell-status="{ row }">
          <StatusChip :tone="row.due ? 'danger' : STATE_TONE[row.status]">{{ row.due ? 'Đến hạn áp dụng' : row.status_label }}</StatusChip>
          <div v-if="row.apply_log || row.cancel_reason" class="faint">{{ row.apply_log || row.cancel_reason }}</div>
        </template>
      </DataTable>
    </StateView>

    <BaseModal :open="!!detail" :title="detail ? `${detail.kind_label} – ${detail.user?.full_name || ''}` : ''" width="720px" @close="detail = null">
      <template v-if="detail">
        <p><StatusChip :tone="STATE_TONE[detail.status]">{{ detail.status_label }}</StatusChip></p>
        <dl class="dc-kv">
          <template v-for="[k, v] in detailRows" :key="k"><dt>{{ k }}</dt><dd>{{ v }}</dd></template>
        </dl>
        <AttachmentsPanel entity="hrm_decision" :entity-id="detail.id" :can-upload="detail.can_manage" />
      </template>
      <template #footer>
        <template v-if="detail?.can_manage">
          <BaseButton v-if="detail.status !== 'applied'" variant="ghost" @click="pending = 'delete'">Xóa</BaseButton>
          <BaseButton variant="secondary" @click="genOpen = true">Tạo văn bản</BaseButton>
          <template v-if="detail.status === 'pending'">
            <BaseButton variant="secondary" @click="openForm(detail)">Sửa</BaseButton>
            <BaseButton variant="danger" @click="pending = 'cancel'">Hủy quyết định</BaseButton>
            <BaseButton v-if="detail.due" variant="ok" @click="pending = 'apply'">Áp dụng</BaseButton>
          </template>
        </template>
      </template>
    </BaseModal>

    <HrmFormModal
      :open="formOpen"
      :title="editing ? 'Sửa quyết định' : 'Lập quyết định'"
      :fields="fields"
      :initial="formInitial"
      :saving="busy"
      @change="(m) => (formKind = m.kind)"
      @close="formOpen = false"
      @submit="save"
    >
      <p class="faint">Hiệu lực từ hôm nay trở về trước thì áp dụng ngay khi lưu; sau hôm nay thì vào danh sách chờ, đến ngày hiệu lực hệ thống tự cập nhật hồ sơ lúc 07:00 (tác vụ do máy chủ Node chạy; Node tắt thì bấm “Áp dụng quyết định đến hạn”).</p>
    </HrmFormModal>
    <ConfirmModal
      :open="!!pending"
      :title="{ apply: 'Áp dụng quyết định vào hồ sơ', cancel: 'Hủy quyết định', delete: 'Xóa quyết định' }[pending]"
      :reason-mode="pending === 'cancel' ? 'required' : 'none'"
      reason-label="Lý do hủy"
      :danger="pending !== 'apply'"
      :loading="busy"
      @close="pending = null"
      @confirm="confirm"
    />
    <HrmGenerateModal :open="genOpen" :decision-id="detail?.id ?? null" @close="genOpen = false" />
  </div>
</template>

<script setup>
import { computed, onMounted, reactive, ref, watch } from 'vue';
import { NDatePicker, NSelect } from 'naive-ui';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import DataTable from '@/components/ui/DataTable.vue';
import FilterBar from '@/components/ui/FilterBar.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import SubNav from '@/components/ui/SubNav.vue';
import AttachmentsPanel from '@/components/shared/AttachmentsPanel.vue';
import ConfirmModal from '@/components/shared/ConfirmModal.vue';
import StateView from '@/components/shared/StateView.vue';
import { useDirectoryStore } from '@/stores/directory';
import { fmtDate } from '@/utils/format';
import { hrmApi } from '@/api/hrm';
import HrmFormModal from './HrmFormModal.vue';
import HrmGenerateModal from './HrmGenerateModal.vue';
import { PROFILE_GROUPS, STATE_TONE, show, toOptions, useAction, useLoader } from './hrmShared';

const props = defineProps({ initialId: { type: Number, default: null } });
const emit = defineEmits(['changed']);
const dir = useDirectoryStore();
const { busy, run, toast } = useAction();

const q = ref('');
const filters = reactive({ status: props.initialId ? null : 'pending', kind: null, from: null, to: null });
const detail = ref(null);
const pending = ref(null);
const genOpen = ref(false);
const formOpen = ref(false);
const editing = ref(null);
const formInitial = ref({});
const formKind = ref(null);
const lookups = ref({ job_position_id: [], leave_reason_id: [] });
let timer = null;

const query = () => ({ q: q.value.trim(), ...filters });
const loader = useLoader(() => hrmApi.decisions(query()));
const { data, error, load } = loader;
const viewState = loader.view(() => !data.value?.rows?.length);
const statusTabs = computed(() => [['pending', 'Chờ hiệu lực'], ['applied', 'Đã áp dụng'], ['cancelled', 'Đã hủy'], ['all', 'Tất cả']].map(([key, label]) => ({
  key, label,
  count: key === 'all' ? Object.values(data.value?.counts || {}).reduce((a, b) => a + Number(b || 0), 0) : data.value?.counts?.[key]
})));
function pickStatus(s) { filters.status = s === 'all' ? null : s; load(); }
const kindOpts = computed(() => Object.entries(data.value?.kinds || {}).map(([value, k]) => ({ value, label: k.label })));
const cols = [
  { key: 'user_name', label: 'Nhân sự', width: 170 },
  { key: 'department_name', label: 'Phòng', width: 150 },
  { key: 'kind_label', label: 'Loại quyết định', minWidth: 200 },
  { key: 'decision_no', label: 'Số QĐ', width: 120 },
  { key: 'effective_date', label: 'Hiệu lực', width: 110 },
  { key: 'changes', label: 'Nội dung thay đổi', minWidth: 220 },
  { key: 'status', label: 'Trạng thái', width: 140 }
];

/** Nhãn/kiểu của các trường thay đổi: lấy từ định nghĩa hồ sơ, bổ sung trường riêng của quyết định. */
const PROFILE_FIELDS = Object.fromEntries(PROFILE_GROUPS.flatMap((g) => g.fields).map((f) => [f.key, f]));
const changeField = (key) => {
  const extra = {
    department_id: { label: 'Phòng', type: 'dept' },
    title: { label: 'Chức vụ', type: 'text' },
    position_id: { label: 'Chức danh', type: 'select', options: dir.positions.map((p) => ({ value: p.id, label: p.name })) },
    reward_form: { label: 'Hình thức', type: 'text' },
    reward_level: { label: 'Cấp quyết định', type: 'text' },
    reward_reason: { label: 'Thành tích / lý do', type: 'textarea' },
    leave_kind: { label: 'Hình thức tạm nghỉ', type: 'select', options: toOptions(data.value?.leave_kinds) }
  }[key];
  const base = extra || PROFILE_FIELDS[key] || { label: key, type: 'text' };
  const options = lookups.value[key] || base.options;
  return { key: `ch_${key}`, label: base.label, type: base.type, options, group: 'Nội dung thay đổi' };
};

const fields = computed(() => {
  const meta = data.value?.kinds?.[formKind.value];
  return [
    ...(editing.value ? [] : [{ key: 'user_id', label: 'Nhân sự', type: 'user', required: true }]),
    { key: 'kind', label: 'Loại quyết định', type: 'select', required: true, options: kindOpts.value },
    { key: 'decision_no', label: 'Số quyết định', type: 'text' },
    { key: 'signed_date', label: 'Ngày ký', type: 'date' },
    { key: 'effective_date', label: 'Ngày hiệu lực', type: 'date', required: true },
    { key: 'end_date', label: 'Đến ngày', type: 'date', required: !!meta?.needs_end },
    { key: 'signer', label: 'Người ký', type: 'text' },
    { key: 'content', label: 'Nội dung', type: 'textarea' },
    ...(meta?.fields || []).map(changeField),
    ...(editing.value ? [] : [
      { key: 'apply_now', label: 'Áp dụng ngay nếu đã đến ngày hiệu lực', type: 'bool', default: 1 },
      { key: 'file_ids', label: 'Bản quyết định', type: 'files' }
    ])
  ];
});

const NAME_OF = { department_id: 'department', position_id: 'position', job_position_id: 'job_position', leave_reason_id: 'leave_reason' };
/** [nhãn, giá trị] của phần thay đổi trong một quyết định; id đã được máy chủ tra sẵn ở `names`. */
function changeRows(d) {
  return Object.entries(d.changes || {}).map(([k, v]) => {
    const f = changeField(k);
    return [f.label, NAME_OF[k] ? show(d.names?.[NAME_OF[k]]) : show(v, f.type, f.options)];
  });
}

const detailRows = computed(() => {
  const d = detail.value;
  if (!d) return [];
  const rows = [
    ['Phòng', show(d.user?.department_name)], ['Số quyết định', show(d.decision_no)], ['Ngày ký', fmtDate(d.signed_date)],
    ['Ngày hiệu lực', fmtDate(d.effective_date)], ['Đến ngày', fmtDate(d.end_date)], ['Người ký', show(d.signer)], ['Nội dung', show(d.content)]
  ];
  rows.push(...changeRows(d));
  if (d.apply_log) rows.push(['Kết quả áp dụng', d.apply_log]);
  if (d.cancel_reason) rows.push(['Lý do hủy', d.cancel_reason]);
  return rows;
});

function debounced() { clearTimeout(timer); timer = setTimeout(load, 300); }
async function openDetail(id) {
  try { detail.value = await hrmApi.decision(id); } catch (e) { toast.push(e.message, 'danger'); }
}
function openForm(row) {
  editing.value = row;
  const init = row
    ? { kind: row.kind, decision_no: row.decision_no, signed_date: row.signed_date, effective_date: row.effective_date, end_date: row.end_date, signer: row.signer, content: row.content }
    : {};
  for (const [k, v] of Object.entries(row?.changes || {})) init[`ch_${k}`] = v;
  formKind.value = row?.kind || null;
  formInitial.value = init;
  detail.value = null;
  formOpen.value = true;
}

async function save(model) {
  const allowed = data.value?.kinds?.[model.kind]?.fields || [];
  const body = {};
  const changes = {};
  for (const [k, v] of Object.entries(model)) {
    if (k.startsWith('ch_')) {
      if (allowed.includes(k.slice(3)) && v !== null && v !== '') changes[k.slice(3)] = v;
    } else body[k] = v;
  }
  body.changes = changes;
  if ('apply_now' in body) body.apply_now = !!body.apply_now;
  if (!editing.value) {
    for (const k of Object.keys(body)) if (body[k] === null || body[k] === '') delete body[k];
  }
  const ok = await run(
    () => (editing.value ? hrmApi.updateDecision(editing.value.id, body) : hrmApi.createDecision(body)),
    (r) => (r?.applied ? `Đã lập và áp dụng: ${(r.log || []).join('; ')}` : 'Đã lưu quyết định.')
  );
  if (ok) { formOpen.value = false; load(); emit('changed'); }
}

async function confirm(reason) {
  const id = detail.value.id;
  const action = pending.value;
  const ok = await run(
    () => (action === 'apply' ? hrmApi.applyDecision(id) : action === 'cancel' ? hrmApi.cancelDecision(id, reason) : hrmApi.deleteDecision(id)),
    'Đã thực hiện.'
  );
  if (ok) { pending.value = null; detail.value = null; load(); emit('changed'); }
}
async function runDue() {
  const ok = await run(() => hrmApi.runDecisions(), (r) => `Đã áp dụng ${r.applied} quyết định${r.errors?.length ? `, ${r.errors.length} lỗi` : ''}.`);
  if (ok) { load(); emit('changed'); }
}
async function exportFile(format) {
  try { await hrmApi.exportDecisions(query(), format); } catch (e) { toast.push(e.message, 'danger'); }
}

watch(() => props.initialId, (v) => { if (v) openDetail(v); });

onMounted(async () => {
  dir.load();
  load();
  if (props.initialId) openDetail(props.initialId);
  const [p, l] = await Promise.allSettled([hrmApi.positions(), hrmApi.leaveReasons.list(0)]);
  lookups.value = {
    job_position_id: p.status === 'fulfilled' ? (p.value?.rows || []).map((x) => ({ value: x.id, label: `${x.code} – ${x.name}` })) : [],
    leave_reason_id: l.status === 'fulfilled' ? (l.value || []).map((x) => ({ value: x.id, label: x.name })) : []
  };
});
</script>

<style scoped>
.dc-kv { display: grid; grid-template-columns: 160px 1fr; gap: 6px 12px; }
.dc-kv dt { color: var(--ink-faint); font-size: 12.5px; }
.dc-kv dd { margin: 0; overflow-wrap: anywhere; }
@media (max-width: 560px) { .dc-kv { grid-template-columns: 1fr; } }
</style>
