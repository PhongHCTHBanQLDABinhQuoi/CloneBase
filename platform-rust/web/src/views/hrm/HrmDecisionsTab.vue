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
        <BaseButton variant="ghost" size="sm" @click="openSettings">Duyệt quyết định</BaseButton>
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
          <template v-if="['pending', 'applied'].includes(detail.status)">
            <BaseButton variant="ghost" :loading="busy" @click="sendMail">Gửi thông báo cho nhân sự</BaseButton>
            <RouterLink v-if="signFile" class="dc-link" :to="{ path: '/esign', query: { new: 1, file_id: signFile.id, title: `${detail.kind_label} – ${detail.user?.full_name || ''}`, source_type: 'hrm_decision', source_id: detail.id } }">Trình ký tệp PDF</RouterLink>
          </template>
          <BaseButton v-if="detail.status === 'draft'" @click="openSubmit">Trình duyệt</BaseButton>
          <template v-if="['draft', 'submitted', 'pending'].includes(detail.status)">
            <BaseButton v-if="detail.status !== 'submitted'" variant="secondary" @click="openForm(detail)">Sửa</BaseButton>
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
    <HrmSendModal :target="mailTarget" @close="mailTarget = null" />
    <BaseModal :open="!!submitting" title="Trình duyệt quyết định" @close="submitting = null">
      <div class="field-group">
        <label>Người duyệt (khác người trình và người được quyết định)</label>
        <UserSelect v-if="submitting" v-model="submitting.approver_id" />
      </div>
      <template #footer>
        <BaseButton variant="ghost" @click="submitting = null">Hủy</BaseButton>
        <BaseButton :loading="busy" :disabled="!submitting?.approver_id" @click="doSubmit">Trình</BaseButton>
      </template>
    </BaseModal>
    <BaseModal :open="!!settings" title="Duyệt quyết định trước khi áp dụng" @close="settings = null">
      <template v-if="settings">
        <NCheckbox v-model:checked="settings.enabled">Quyết định mới phải được duyệt rồi mới có hiệu lực trên hồ sơ</NCheckbox>
        <div class="field-group"><label>Người duyệt mặc định</label><UserSelect v-model="settings.approver_id" clearable /></div>
        <div class="field-group"><label>Hạn duyệt (ngày) — quá hạn nhắc người duyệt một lần</label><NInputNumber v-model:value="settings.sla_days" :min="1" :max="60" :precision="0" /></div>
      </template>
      <template #footer>
        <BaseButton variant="ghost" @click="settings = null">Hủy</BaseButton>
        <BaseButton :loading="busy" @click="saveSettings">Lưu</BaseButton>
      </template>
    </BaseModal>
    <HrmGenerateModal :open="genOpen" :decision-id="detail?.id ?? null" @close="genOpen = false" />
  </div>
</template>

<script setup>
import { computed, onMounted, reactive, ref, watch } from 'vue';
import { NCheckbox, NDatePicker, NInputNumber, NSelect } from 'naive-ui';
import UserSelect from '@/components/shared/UserSelect.vue';
import { api } from '@/api/client';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import HrmSendModal from './HrmSendModal.vue';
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
import { STATE_TONE, decisionBody, decisionChangeField, decisionFieldDefs, decisionInitial, show, useAction, useLoader } from './hrmShared';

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
const statusTabs = computed(() => [['draft', 'Chờ trình'], ['submitted', 'Chờ duyệt'], ['pending', 'Chờ hiệu lực'], ['applied', 'Đã áp dụng'], ['cancelled', 'Đã hủy'], ['all', 'Tất cả']].map(([key, label]) => ({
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
// Bộ trường của biểu mẫu quyết định nằm ở `hrmShared` vì hồ sơ nhân sự cũng dựng đúng biểu mẫu này.
const fieldCtx = computed(() => ({
  leaveKinds: data.value?.leave_kinds,
  lookups: lookups.value,
  positions: dir.positions
}));
const changeField = (key) => decisionChangeField(key, fieldCtx.value);
const fields = computed(() => decisionFieldDefs({
  kinds: data.value?.kinds, kind: formKind.value, editing: !!editing.value, kindOpts: kindOpts.value, ...fieldCtx.value
}));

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

const submitting = ref(null);
const settings = ref(null);
const signFile = ref(null);
// Tệp PDF đầu tiên đính kèm quyết định (nếu có) để trình ký.
watch(detail, async (d) => {
  signFile.value = null;
  if (!d?.can_manage) return;
  const files = await api.get('/api/files', { query: { entity: 'hrm_decision', entity_id: d.id } }).catch(() => []);
  if (detail.value?.id === d.id) signFile.value = (Array.isArray(files) ? files : []).find((f) => /\.pdf$/i.test(f.original_name)) || null;
});
async function openSubmit() {
  const id = detail.value.id;
  const cfg = await hrmApi.approvalSettings().catch(() => null);
  submitting.value = { id, approver_id: cfg?.approver_id || null };
}
async function openSettings() {
  try {
    settings.value = await hrmApi.approvalSettings();
  } catch (e) { toast.push(e.message, 'danger'); }
}
async function saveSettings() {
  const ok = await run(() => hrmApi.saveApprovalSettings(settings.value), 'Đã lưu cấu hình duyệt.');
  if (ok) settings.value = null;
}
async function doSubmit() {
  const { id, approver_id: approver } = submitting.value;
  const ok = await run(() => hrmApi.submitDecision(id, approver), 'Đã trình duyệt.');
  if (ok) { submitting.value = null; detail.value = null; load(); emit('changed'); }
}
const mailTarget = ref(null);
function sendMail() {
  const id = detail.value.id;
  mailTarget.value = { what: 'quyết định', send: (attach) => hrmApi.sendDecision(id, attach) };
}
function debounced() { clearTimeout(timer); timer = setTimeout(load, 300); }
async function openDetail(id) {
  try { detail.value = await hrmApi.decision(id); } catch (e) { toast.push(e.message, 'danger'); }
}
function openForm(row) {
  editing.value = row;
  const init = decisionInitial(row);
  formKind.value = row?.kind || null;
  formInitial.value = init;
  detail.value = null;
  formOpen.value = true;
}

async function save(model) {
  const allowed = data.value?.kinds?.[model.kind]?.fields || [];
  const body = decisionBody(model, allowed, !!editing.value);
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
.dc-link { align-self: center; font-size: 13px; }
.dc-kv { display: grid; grid-template-columns: 160px 1fr; gap: 6px 12px; }
.dc-kv dt { color: var(--ink-faint); font-size: 12.5px; }
.dc-kv dd { margin: 0; overflow-wrap: anywhere; }
@media (max-width: 560px) { .dc-kv { grid-template-columns: 1fr; } }
</style>
