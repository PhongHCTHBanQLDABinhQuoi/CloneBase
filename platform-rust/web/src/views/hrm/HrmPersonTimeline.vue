<template>
  <StateView :state="state" :message="error" @retry="load">
    <HrmCrud
      title="Quyết định nhân sự"
      clickable
      :rows="data?.decisions || []"
      :cols="[
        { key: 'kind_label', label: 'Loại' },
        { key: 'decision_no', label: 'Số QĐ' },
        { key: 'effective_date', label: 'Hiệu lực', type: 'date' },
        { key: 'status_label', label: 'Trạng thái' }
      ]"
      :has-row-actions="canManage"
      @row-click="(r) => $emit('open-decision', r.id)"
    >
      <template #tools>
        <BaseButton v-if="canManage" size="sm" variant="secondary" @click="openDecision(null)">Lập quyết định</BaseButton>
      </template>
      <template #row-actions="{ row }">
        <template v-if="canManage">
          <BaseButton size="sm" variant="ghost" @click.stop="openFiles(row)">Tệp</BaseButton>
          <BaseButton size="sm" variant="ghost" @click.stop="genFor = row">Tạo văn bản</BaseButton>
          <template v-if="row.status === 'pending'">
            <BaseButton size="sm" variant="ghost" @click.stop="openDecision(row)">Sửa</BaseButton>
            <BaseButton size="sm" variant="ghost" @click.stop="ask('cancel', row)">Hủy</BaseButton>
            <BaseButton v-if="row.due" size="sm" variant="ghost" @click.stop="ask('apply', row)">Áp dụng</BaseButton>
          </template>
        </template>
      </template>
    </HrmCrud>
    <p v-if="data?.decisions?.length" class="faint">Bấm một dòng để mở đầy đủ ở thẻ Quyết định.</p>

    <HrmCrud
      style="margin-top: 18px"
      title="Tạm nghỉ"
      item-label="kỳ tạm nghỉ"
      :rows="data?.leaves || []"
      :cols="[
        { key: 'kind_label', label: 'Hình thức' },
        { key: 'start_date', label: 'Từ ngày', type: 'date' },
        { key: 'expected_end', label: 'Dự kiến trở lại', type: 'date' },
        { key: 'status_label', label: 'Trạng thái' }
      ]"
      :fields="leaveFields"
      :can-add="canManage"
      :has-row-actions="canManage"
      :create="(b) => hrmApi.createLeave(uid, b)"
      @changed="reload"
    >
      <template #row-actions="{ row }">
        <template v-if="canManage && ['scheduled', 'on_leave'].includes(row.status)">
          <BaseButton size="sm" variant="ghost" @click.stop="openLeave('edit', row)">Sửa</BaseButton>
          <BaseButton size="sm" variant="ghost" @click.stop="openLeave('return', row)">Trở lại</BaseButton>
          <BaseButton size="sm" variant="ghost" @click.stop="cancelLeaveRow = row">Hủy</BaseButton>
        </template>
      </template>
    </HrmCrud>
    <p v-if="canManage" class="faint">Đến ngày bắt đầu, tình trạng hồ sơ tự chuyển sang “Đang tạm nghỉ”.</p>
  </StateView>

  <!-- Quyết định: lập / sửa -->
  <HrmFormModal
    :open="decOpen"
    :title="decEditing ? 'Sửa quyết định' : 'Lập quyết định'"
    :fields="decFields"
    :initial="decInitial"
    :saving="busy"
    @change="(m) => (decKind = m.kind)"
    @close="decOpen = false"
    @submit="saveDecision"
  >
    <p class="faint">Hiệu lực từ hôm nay trở về trước thì áp dụng ngay khi lưu; sau hôm nay thì vào danh sách chờ, đến ngày hiệu lực hệ thống tự cập nhật hồ sơ.</p>
  </HrmFormModal>

  <!-- Quyết định: áp dụng / hủy -->
  <HrmFormModal
    v-if="pending === 'cancel'"
    :open="true"
    title="Hủy quyết định"
    :fields="[{ key: 'reason', label: 'Lý do hủy', type: 'textarea', required: true }]"
    :saving="busy"
    width="520px"
    @close="pending = null"
    @submit="(m) => runDecision(m.reason)"
  />
  <ConfirmModal
    :open="pending === 'apply'"
    title="Áp dụng quyết định vào hồ sơ"
    message="Áp dụng quyết định này, cập nhật ngay các trường hồ sơ tương ứng?"
    ok-text="Áp dụng"
    :loading="busy"
    @close="pending = null"
    @confirm="runDecision()"
  />

  <!-- Quyết định: tệp đính kèm -->
  <BaseModal :open="!!filesFor" title="Tệp của quyết định" width="620px" @close="filesFor = null">
    <AttachmentsPanel v-if="filesFor" entity="hrm_decision" :entity-id="filesFor.id" :can-upload="canManage" />
  </BaseModal>

  <HrmGenerateModal :open="!!genFor" :decision-id="genFor?.id || null" :user-ids="[uid]" @close="genFor = null" />

  <!-- Tạm nghỉ: sửa / trở lại / hủy -->
  <HrmFormModal
    :open="!!leaveForm"
    :title="leaveForm?.mode === 'return' ? 'Ghi nhận trở lại làm việc' : 'Sửa kỳ tạm nghỉ'"
    :fields="leaveForm?.mode === 'return' ? RETURN_FIELDS : leaveFields"
    :initial="leaveForm?.mode === 'edit' ? leaveForm.row : {}"
    :saving="busy"
    width="520px"
    @close="leaveForm = null"
    @submit="saveLeave"
  />
  <ConfirmModal
    :open="!!cancelLeaveRow"
    title="Hủy kỳ tạm nghỉ"
    message="Hủy kỳ tạm nghỉ này?"
    ok-text="Hủy kỳ nghỉ"
    cancel-text="Đóng"
    danger
    :loading="busy"
    @close="cancelLeaveRow = null"
    @confirm="doCancelLeave"
  />
</template>

<script setup>
import { computed, onMounted, ref } from 'vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import ConfirmModal from '@/components/shared/ConfirmModal.vue';
import StateView from '@/components/shared/StateView.vue';
import AttachmentsPanel from '@/components/shared/AttachmentsPanel.vue';
import { hrmApi } from '@/api/hrm';
import { useDirectoryStore } from '@/stores/directory';
import HrmCrud from './HrmCrud.vue';
import HrmFormModal from './HrmFormModal.vue';
import HrmGenerateModal from './HrmGenerateModal.vue';
import { decisionBody, decisionFieldDefs, decisionInitial, leaveFieldDefs, useAction, useLoader } from './hrmShared';

const props = defineProps({ uid: { type: Number, required: true }, canManage: { type: Boolean, default: false } });
const emit = defineEmits(['changed', 'open-decision']);

const dir = useDirectoryStore();
const { busy, run } = useAction();

const RETURN_FIELDS = [
  { key: 'return_date', label: 'Ngày trở lại làm việc', type: 'date', required: true },
  { key: 'note', label: 'Ghi chú', type: 'textarea' }
];

const meta = ref({ kinds: {}, leave_kinds: {} });
const lookups = ref({ job_position_id: [], leave_reason_id: [] });
const leaveFields = computed(() => leaveFieldDefs(meta.value.leave_kinds));

// ── Quyết định ───────────────────────────────────────────────────────────────
const decOpen = ref(false);
const decEditing = ref(null);
const decKind = ref(null);
const decInitial = ref({});
const pending = ref(null);
const pendingRow = ref(null);
const filesFor = ref(null);
const genFor = ref(null);

const decFields = computed(() => decisionFieldDefs({
  kinds: meta.value.kinds,
  kind: decKind.value,
  editing: !!decEditing.value,
  withUser: false,
  kindOpts: Object.entries(meta.value.kinds || {}).map(([value, k]) => ({ value, label: k.label })),
  leaveKinds: meta.value.leave_kinds,
  lookups: lookups.value,
  positions: dir.positions
}));

function openDecision(row) {
  decEditing.value = row;
  decInitial.value = decisionInitial(row);
  decKind.value = row?.kind || null;
  decOpen.value = true;
}
async function saveDecision(model) {
  const allowed = meta.value.kinds?.[model.kind]?.fields || [];
  const body = decisionBody(model, allowed, !!decEditing.value);
  // Lập từ hồ sơ thì nhân sự đã biết, không cho chọn người khác.
  if (!decEditing.value) body.user_id = props.uid;
  const ok = await run(
    () => (decEditing.value ? hrmApi.updateDecision(decEditing.value.id, body) : hrmApi.createDecision(body)),
    (r) => (r?.applied ? `Đã lập và áp dụng: ${(r.log || []).join('; ')}` : 'Đã lưu quyết định.')
  );
  if (ok) { decOpen.value = false; reload(); }
}
function ask(action, row) {
  pendingRow.value = row;
  pending.value = action;
}
async function runDecision(reason) {
  const id = pendingRow.value?.id;
  if (!id) return;
  const ok = await run(
    () => (pending.value === 'apply' ? hrmApi.applyDecision(id) : hrmApi.cancelDecision(id, reason)),
    'Đã thực hiện.'
  );
  if (ok) { pending.value = null; pendingRow.value = null; reload(); }
}
function openFiles(row) { filesFor.value = row; }

// ── Tạm nghỉ ─────────────────────────────────────────────────────────────────
const leaveForm = ref(null);
const cancelLeaveRow = ref(null);

function openLeave(mode, row) { leaveForm.value = { mode, row }; }
async function saveLeave(model) {
  const row = leaveForm.value.row;
  const ok = leaveForm.value.mode === 'return'
    ? await run(() => hrmApi.returnLeave(row.id, model), 'Đã ghi nhận trở lại làm việc.')
    : await run(() => hrmApi.updateLeave(row.id, model), 'Đã lưu kỳ tạm nghỉ.');
  if (ok) { leaveForm.value = null; reload(); }
}
async function doCancelLeave() {
  const ok = await run(() => hrmApi.cancelLeave(cancelLeaveRow.value.id), 'Đã hủy kỳ tạm nghỉ.');
  if (ok) { cancelLeaveRow.value = null; reload(); }
}

const { data, state, error, load } = useLoader(async () => {
  const [decisions, leaves] = await Promise.all([hrmApi.personDecisions(props.uid), hrmApi.personLeaves(props.uid)]);
  return { decisions, leaves };
});
function reload() { load(); emit('changed'); }

onMounted(async () => {
  load();
  dir.load();
  try { meta.value = await hrmApi.decisionMeta(); } catch { meta.value = { kinds: {}, leave_kinds: {} }; }
  const [p, l] = await Promise.allSettled([hrmApi.positions(), hrmApi.leaveReasons.list(0)]);
  lookups.value = {
    job_position_id: p.status === 'fulfilled' ? (p.value?.rows || []).map((x) => ({ value: x.id, label: `${x.code} – ${x.name}` })) : [],
    leave_reason_id: l.status === 'fulfilled' ? (l.value || []).map((x) => ({ value: x.id, label: x.name })) : []
  };
});
</script>
