<template>
  <DetailDrawer :open="!!bookingId" :width="660" @close="$emit('close')">
    <template #header>
      <nav class="faint bk-crumb" aria-label="Đường dẫn">
        <button type="button" @click="$emit('close')">Đặt lịch › {{ crumb }}</button>
      </nav>
      <h3 class="bk-title">{{ b?.title || 'Chi tiết lượt đặt' }}</h3>
      <div v-if="b" class="faint" style="font-size: 12.5px; margin-top: 2px">
        {{ b.kind_label }}: {{ res.label || '(đã xóa)' }} · {{ fmtRange(b.start_at, b.end_at) }}
      </div>
      <div v-if="b" class="bk-head-meta">
        <StatusChip :tone="statusMeta(BK_STATUS, b.status).tone">{{ statusMeta(BK_STATUS, b.status).label }}</StatusChip>
        <StatusChip>{{ b.kind_label }}</StatusChip>
      </div>
    </template>

    <StateView :state="state" :message="errorMsg" title="" @retry="load">
      <template v-if="b">
        <div v-if="b.conflicts" class="bk-alert bk-alert-danger"><b>Hiện có lịch trùng:</b> {{ b.conflicts }}</div>
        <div v-if="notReturned(b) && can.return" class="bk-alert">Đã qua thời gian sử dụng nhưng chưa ghi nhận trả{{ isCar ? ' và nhật ký xe' : '' }}.</div>

        <dl class="bk-kv">
          <dt>Tài nguyên</dt>
          <dd>
            <b>{{ res.label || '(đã xóa)' }}</b>
            <span v-if="res.seats" class="faint"> ({{ res.seats }} {{ b.resource_kind === 'room' ? 'người' : 'chỗ' }})</span>
            <div v-if="res.location" class="faint">{{ res.location }}</div>
          </dd>
          <template v-if="isCar">
            <dt>Lái xe</dt>
            <dd>{{ res.driver_user_name || res.driver_name || 'Chưa phân công' }}</dd>
          </template>
          <dt>Thời gian</dt>
          <dd>{{ fmtRange(b.start_at, b.end_at) }}<div v-if="b.repeat_text" class="faint">{{ b.repeat_text }}</div></dd>
          <template v-if="rulesText(b.rules)"><dt>Quy định tài nguyên</dt><dd>{{ rulesText(b.rules) }}</dd></template>
          <template v-if="b.destination"><dt>Điểm đến</dt><dd>{{ b.destination }}</dd></template>
          <template v-if="b.pickup"><dt>Điểm đón</dt><dd>{{ b.pickup }}</dd></template>
          <template v-if="b.passengers"><dt>Số người đi</dt><dd>{{ b.passengers }}</dd></template>
          <dt>Người sử dụng</dt>
          <dd>{{ b.requester_name || '—' }}<span v-if="b.department_name" class="faint"> · {{ b.department_name }}</span></dd>
          <template v-if="b.participants?.length">
            <dt>Người đi cùng</dt>
            <dd>
              <div class="bk-parts">
                <span v-for="id in b.participants" :key="id" class="bk-part-chip">
                  <UserAvatar :name="dir.userName(id)" :url="dir.user(id)?.avatar_url" :color="dir.user(id)?.avatar_color" :size="20" aria-hidden="true" />
                  <span>{{ dir.userName(id) }}</span>
                </span>
              </div>
            </dd>
          </template>
          <template v-if="b.participants_text"><dt>Khách, người ngoài</dt><dd>{{ b.participants_text }}</dd></template>
          <template v-if="b.note"><dt>Ghi chú</dt><dd class="bk-pre">{{ b.note }}</dd></template>
          <template v-if="b.decided_at">
            <dt>{{ b.status === 'rejected' ? 'Từ chối' : 'Duyệt' }}</dt>
            <dd>{{ b.decided_by_name }} {{ fmtDateTime(b.decided_at) }}<div v-if="b.decision_note">{{ b.decision_note }}</div></dd>
          </template>
          <template v-if="b.picked_up_at">
            <dt>Đã nhận</dt>
            <dd>
              {{ b.picked_up_by_name }} {{ fmtDateTime(b.picked_up_at) }}
              <div v-if="isCar && b.km_start !== null">Km khi nhận {{ fmtNumber(b.km_start) }}<template v-if="b.fuel_start_pct !== null">, nhiên liệu {{ b.fuel_start_pct }}%</template></div>
              <div v-if="b.pickup_note">{{ b.pickup_note }}</div>
            </dd>
          </template>
          <template v-if="b.status === 'cancelled'">
            <dt>Hủy</dt>
            <dd>{{ b.cancelled_by_name }} {{ fmtDateTime(b.cancelled_at) }}<div>{{ b.cancel_reason }}</div></dd>
          </template>
          <template v-if="b.status === 'completed'">
            <dt>{{ isCar ? 'Nhật ký xe' : 'Đã trả' }}</dt>
            <dd>
              <div v-if="isCar && b.km_start !== null && b.km_end !== null">Km {{ fmtNumber(b.km_start) }} đến {{ fmtNumber(b.km_end) }}, <b>{{ fmtNumber(b.km_end - b.km_start) }} km</b></div>
              <div class="faint">{{ b.returned_by_name }} {{ fmtDateTime(b.returned_at) }}</div>
              <div v-if="b.return_note">{{ b.return_note }}</div>
              <div v-if="fuelText">Nhiên liệu: {{ fuelText }}</div>
            </dd>
          </template>
        </dl>

        <template v-if="group">
          <div class="bk-section">Nhóm lượt đặt ({{ group.items.length }} lượt)</div>
          <div v-if="group.repeat_text" class="faint">{{ group.repeat_text }}</div>
          <ul class="bk-group">
            <li v-for="x in group.items" :key="x.id">
              <button type="button" :class="{ current: x.id === b.id }" @click="$emit('navigate', x.id)">
                <span>{{ fmtRange(x.start_at, x.end_at) }} · {{ x.resource_label }}</span>
                <StatusChip :tone="statusMeta(BK_STATUS, x.status).tone">{{ x.status_label }}</StatusChip>
              </button>
            </li>
          </ul>
          <div class="bk-group-acts">
            <BaseButton v-if="group.items.some((x) => x.can_approve)" variant="ok" size="sm" @click="prompt = 'groupApprove'">Duyệt các lượt chờ duyệt</BaseButton>
            <BaseButton v-if="can.group_cancel" variant="danger" size="sm" @click="prompt = 'groupCancel'">Hủy các lượt từ lượt này</BaseButton>
          </div>
        </template>

        <BookingExtras :booking="b" />

        <template v-if="can.involved && can.files !== false">
          <div class="bk-panel"><AttachmentsPanel entity="booking" :entity-id="b.id" /></div>
          <div class="bk-panel"><CommentsPanel entity="booking" :entity-id="b.id" /></div>
          <template v-if="b.history?.length">
            <div class="bk-section">Lịch sử</div>
            <ul class="bk-hist">
              <li v-for="h in b.history" :key="h.id">
                <div><b>{{ h.user_name || 'Hệ thống' }}</b> {{ h.text }}</div>
                <div class="faint">{{ fmtDateTime(h.created_at) }}</div>
              </li>
            </ul>
          </template>
        </template>
      </template>
    </StateView>

    <template v-if="b && state === 'ready'" #footer>
      <BaseButton v-if="can.approve" variant="ok" size="sm" @click="prompt = 'approve'"><AppIcon name="check" :size="14" /><span>Duyệt</span></BaseButton>
      <BaseButton v-if="can.approve" variant="warn" size="sm" @click="prompt = 'reject'">Từ chối</BaseButton>
      <BaseButton v-if="can.pickup" size="sm" @click="action = 'pickup'">{{ isCar ? 'Nhận xe' : b.resource_kind === 'room' ? 'Nhận phòng' : 'Nhận thiết bị' }}</BaseButton>
      <BaseButton v-if="can.return" size="sm" @click="action = 'return'">{{ isCar ? 'Trả xe, ghi nhật ký' : 'Xác nhận đã trả' }}</BaseButton>
      <BaseButton v-if="can.change_resource" variant="secondary" size="sm" @click="action = 'change'">Đổi tài nguyên</BaseButton>
      <BaseButton v-if="can.edit" variant="secondary" size="sm" @click="$emit('edit', b)">Sửa</BaseButton>
      <BaseButton v-if="can.edit_log" variant="secondary" size="sm" @click="action = 'editlog'">Sửa nhật ký</BaseButton>
      <BaseButton v-if="can.cancel" variant="danger" size="sm" @click="prompt = 'cancel'">Hủy lượt đặt</BaseButton>
    </template>
  </DetailDrawer>

  <ConfirmModal
    :open="!!prompt"
    :title="promptCfg.title"
    :reason-label="promptCfg.label"
    :reason-mode="promptCfg.mode"
    :ok-text="promptCfg.ok"
    :danger="promptCfg.danger"
    :loading="acting"
    @close="prompt = ''"
    @confirm="runPrompt"
  />

  <BookingActionModal :mode="action" :booking="b" @close="action = ''" @done="onActionDone" />
</template>

<script setup>
import BookingExtras from './BookingExtras.vue';
import { computed, ref, watch } from 'vue';
import { bookingApi } from '@/api/booking';
import { useDirectoryStore } from '@/stores/directory';
import { useToastStore } from '@/stores/toast';
import { fmtDateTime, fmtNumber } from '@/utils/format';
import { statusMeta } from '@/utils/status';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import DetailDrawer from '@/components/ui/DetailDrawer.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import StateView from '@/components/shared/StateView.vue';
import ConfirmModal from '@/components/shared/ConfirmModal.vue';
import AttachmentsPanel from '@/components/shared/AttachmentsPanel.vue';
import CommentsPanel from '@/components/shared/CommentsPanel.vue';
import BookingActionModal from './BookingActionModal.vue';
import UserAvatar from '@/components/ui/UserAvatar.vue';
import { BK_STATUS, fmtRange, notReturned, rulesText } from './bookingShared';

const props = defineProps({
  bookingId: { type: Number, default: null },
  version: { type: Number, default: 0 }, // tăng khi lượt đặt được sửa từ bên ngoài
  crumb: { type: String, default: 'Danh sách' }
});
const emit = defineEmits(['close', 'changed', 'edit', 'navigate']);
const toast = useToastStore();
const dir = useDirectoryStore();

const b = ref(null);
const group = ref(null);
const state = ref('loading');
const errorMsg = ref('');
const acting = ref(false);
const prompt = ref('');
const action = ref('');

const can = computed(() => b.value?.can || {});
const res = computed(() => b.value?.resource || {});
const isCar = computed(() => b.value?.resource_kind === 'vehicle');
const fuelText = computed(() => {
  const x = b.value;
  if (!x || !isCar.value) return '';
  return [
    x.fuel_start_pct !== null ? `khi nhận ${x.fuel_start_pct}%` : '',
    x.fuel_end_pct !== null ? `khi trả ${x.fuel_end_pct}%` : '',
    x.fuel_liters ? `đổ thêm ${fmtNumber(x.fuel_liters)} lít` : '',
    x.fuel_cost ? `chi phí ${fmtNumber(x.fuel_cost)} đồng` : ''
  ].filter(Boolean).join(', ');
});

const PROMPTS = {
  approve: { title: 'Duyệt lượt đặt', label: 'Ý kiến', mode: 'optional', ok: 'Duyệt', danger: false },
  reject: { title: 'Từ chối lượt đặt', label: 'Lý do từ chối', mode: 'required', ok: 'Từ chối', danger: true },
  cancel: { title: 'Hủy lượt đặt', label: 'Lý do hủy', mode: 'required', ok: 'Hủy lượt đặt', danger: true },
  groupApprove: { title: 'Duyệt các lượt trong nhóm', label: 'Ý kiến', mode: 'optional', ok: 'Duyệt', danger: false },
  groupCancel: { title: 'Hủy lượt này và các lượt sau chưa diễn ra', label: 'Lý do hủy', mode: 'required', ok: 'Hủy các lượt', danger: true }
};
const promptCfg = computed(() => PROMPTS[prompt.value] || PROMPTS.approve);

let seq = 0;
async function load() {
  const id = props.bookingId;
  const my = ++seq;
  if (!id) return;
  state.value = 'loading';
  errorMsg.value = '';
  b.value = null;
  group.value = null;
  try {
    const data = await bookingApi.detail(id);
    if (my !== seq) return;
    b.value = data;
    state.value = 'ready';
    // Máy chủ chỉ cho người liên quan xem nhóm.
    if (data.group_id && data.can?.involved) {
      const g = await bookingApi.group(id).catch((e) => { toast.push(e.message, 'danger'); return null; });
      if (my === seq) group.value = g;
    }
  } catch (e) {
    if (my !== seq) return;
    errorMsg.value = e.message;
    state.value = e.status === 404 ? 'not-found' : e.status === 403 ? 'forbidden' : 'error';
  }
}

watch(() => [props.bookingId, props.version], () => { prompt.value = ''; action.value = ''; load(); }, { immediate: true });

async function runPrompt(text) {
  const id = b.value.id;
  const kind = prompt.value;
  acting.value = true;
  try {
    if (kind === 'approve') {
      await bookingApi.approve(id, text || null);
      toast.push('Đã duyệt', 'ok');
    } else if (kind === 'reject') {
      await bookingApi.reject(id, text);
      toast.push('Đã từ chối', 'ok');
    } else if (kind === 'cancel') {
      await bookingApi.cancel(id, text);
      toast.push('Đã hủy lượt đặt', 'ok');
    } else if (kind === 'groupApprove') {
      const r = await bookingApi.groupApprove(id, text || null);
      const n = r.conflicts?.length || 0;
      toast.push(`Đã duyệt ${r.approved} lượt${n ? `, ${n} lượt trùng lịch chưa duyệt` : ''}`, n ? 'warn' : 'ok', 6000);
    } else {
      const r = await bookingApi.groupCancel(id, { reason: text, from_this: true });
      toast.push(`Đã hủy ${r.cancelled} lượt`, 'ok');
    }
    prompt.value = '';
    onActionDone();
  } catch (e) {
    toast.push(e.message, 'danger', 6000);
  } finally {
    acting.value = false;
  }
}

function onActionDone() {
  action.value = '';
  emit('changed');
  load();
}
</script>

<style scoped>
.bk-title { font-size: 16.5px; font-weight: 700; margin: 0; }
.bk-head-meta { display: flex; gap: 6px; flex-wrap: wrap; margin-top: 6px; }
.bk-alert { padding: 10px 12px; border-radius: var(--r-sm); background: var(--warn-soft); border: 1px solid var(--warn-border); margin-bottom: 12px; font-size: 13px; }
.bk-alert-danger { background: var(--danger-soft); border-color: var(--danger-border); }
.bk-kv { display: grid; grid-template-columns: 140px minmax(0, 1fr); margin: 0; font-size: 13.5px; }
.bk-kv dt, .bk-kv dd { padding: 9px 0; border-bottom: 1px solid var(--border); margin: 0; }
.bk-kv dt { color: var(--ink-faint); font-weight: 500; padding-right: 12px; }
.bk-pre { white-space: pre-wrap; }
.bk-section { font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.06em; color: var(--ink-faint); margin: 18px 0 8px; }
.bk-group, .bk-hist { list-style: none; padding: 0; margin: 8px 0; display: flex; flex-direction: column; gap: 6px; font-size: 13px; }
.bk-group button { width: 100%; display: flex; justify-content: space-between; align-items: center; gap: 8px; text-align: left; padding: 8px 10px; border: 1px solid var(--border); border-radius: var(--r-sm); background: var(--surface-2); color: var(--ink); cursor: pointer; }
.bk-group button.current { border-color: var(--accent); }
.bk-group-acts { display: flex; gap: 8px; flex-wrap: wrap; }
.bk-hist li { padding: 8px 0; border-bottom: 1px solid var(--border); }
.bk-panel { margin-top: 18px; }
.bk-parts { display: flex; flex-wrap: wrap; gap: 6px; }
.bk-part-chip { display: inline-flex; align-items: center; gap: 5px; padding: 2px 8px 2px 3px; border-radius: 999px; background: var(--surface-2); border: 1px solid var(--border); font-size: 12.5px; }
.bk-crumb { font-size: 12px; margin-bottom: 3px; }
.bk-crumb button { border: 0; background: transparent; padding: 0; color: inherit; font: inherit; cursor: pointer; }
.bk-crumb button:hover { text-decoration: underline; }
@media (max-width: 560px) { .bk-kv { grid-template-columns: 1fr; } .bk-kv dt { border-bottom: 0; padding-bottom: 0; } }
</style>
