<template>
  <DetailDrawer :open="!!id" :title="`${TITLE[kind]} #${id}`" :width="600" @close="$emit('close')">
    <StateView :state="d.s.state" :message="d.s.message" @retry="d.load">
      <template v-if="x">
        <dl class="att-kv">
          <dt>Trạng thái</dt><dd><StatusChip :tone="REQ_TONE[x.status] || 'todo'">{{ REQ_LABEL[x.status] || x.status }}</StatusChip></dd>
          <dt>Người đề xuất</dt><dd>{{ x.requester_name || x.full_name }}<span v-if="x.department_name" class="faint"> — {{ x.department_name }}</span></dd>
          <dt v-if="x.target_name">Đổi với</dt><dd v-if="x.target_name">{{ x.target_name }}</dd>
          <dt>Ngày</dt><dd>{{ fmtDate(x.date) }}<span v-if="x.target_date && x.target_date !== x.date"> · trả ca {{ fmtDate(x.target_date) }}</span></dd>
          <template v-if="kind === 'corrections'">
            <dt>Loại</dt><dd>{{ x.kind_label }}</dd>
            <dt>Giờ đề xuất</dt><dd>{{ x.check_in || '—' }} – {{ x.check_out || '—' }}</dd>
            <dt v-if="x.day">Dữ liệu ngày</dt>
            <dd v-if="x.day">
              <div>Ca: {{ x.day.shift ? `${x.day.shift.code} ${x.day.shift.start_time}–${x.day.shift.end_time}` : 'không có ca' }}</div>
              <div>Vào {{ hm(x.day.check_in) }}, ra {{ hm(x.day.check_out) }} · {{ meta.day_status[x.day.status] }}</div>
              <div class="faint">Các lần chấm: {{ (x.day.punches || []).map((p) => hm(p.ts)).join(', ') || 'chưa có' }}</div>
            </dd>
          </template>
          <template v-if="kind === 'overtime'">
            <dt>Khung giờ</dt><dd>{{ x.start_time }}–{{ x.end_time }} ({{ num(x.hours) }} giờ)</dd>
            <dt>Hình thức</dt><dd>{{ x.comp_mode_label }}<span v-if="x.comp_choice"> — {{ x.comp_choice === 'comp' ? 'nghỉ bù' : 'trả tiền' }}</span></dd>
            <dt v-if="x.compute">Quy đổi</dt><dd v-if="x.compute">trả tiền {{ num(x.compute.weighted) }} giờ (đã nhân hệ số), nghỉ bù {{ num(x.compute.comp_hours) }} giờ</dd>
            <dt v-if="x.actual_status">Giờ thực tế</dt><dd v-if="x.actual_status">{{ x.actual_start }}–{{ x.actual_end }} ({{ x.actual_status === 'confirmed' ? 'đã xác nhận' : 'chờ xác nhận' }}{{ x.actual_by_name ? `, ${x.actual_by_name}` : '' }})<div v-if="x.actual_note" class="faint">{{ x.actual_note }}</div></dd>
          </template>
          <dt>Lý do</dt><dd>{{ x.reason }}</dd>
          <dt>Người duyệt</dt><dd>{{ x.approver_name || '—' }}</dd>
          <dt v-if="x.decision_note">Ý kiến duyệt</dt><dd v-if="x.decision_note">{{ x.decision_note }}</dd>
          <dt v-if="x.revoked_reason">Lý do thu hồi</dt><dd v-if="x.revoked_reason">{{ x.revoked_reason }}</dd>
        </dl>

        <div v-for="w in [...(x.warnings || []), ...(x.live?.warnings || [])]" :key="w" class="error-banner" style="margin-bottom: 8px">{{ w }}</div>
        <div v-if="kind === 'overtime' && x.compute?.split" class="att-card">
          <h3>Phân bổ giờ và hệ số</h3>
          <div class="att-scroll">
            <table class="att-matrix" style="width: 100%">
              <thead><tr><th>Loại ngày</th><th>Giờ ngày</th><th>Giờ đêm</th><th>Hệ số</th></tr></thead>
              <tbody>
                <tr v-for="(label, k) in DAY_TYPE" :key="k"><td>{{ label }}</td><td>{{ num(x.compute.split.day[k]) }}</td><td>{{ num(x.compute.split.night[k]) }}</td><td>{{ num(x.rates?.[k]) }}%</td></tr>
              </tbody>
            </table>
          </div>
          <p class="faint">Phụ cấp ban đêm {{ num(x.rates?.night_bonus) }}%, trả thêm khi làm thêm đêm {{ num(x.rates?.night_day_extra) }}%. Phần trả tiền {{ num((x.compute.pay_share || 0) * 100) }}%.</p>
          <p v-if="x.live" class="faint">Nếu duyệt: ngày {{ num(x.live.day) }} giờ, tháng {{ num(x.live.month) }}/{{ num(x.live.limits?.month) }} giờ, năm {{ num(x.live.year) }}/{{ num(x.live.limits?.year) }} giờ.</p>
        </div>
        <div v-for="c in x.cells || []" :key="c.date" class="att-row"><span>{{ fmtDate(c.date) }}</span><span>{{ c.requester }} ↔ {{ c.target }}</span></div>
        <div v-if="x.punch_check" class="att-card">
          <h3>Đối chiếu dữ liệu chấm công</h3>
          <div v-for="(f, i) in x.punch_check.findings" :key="i" :style="{ color: f.ok ? 'var(--ok)' : 'var(--warn)' }">{{ f.text }}</div>
        </div>

        <div class="att-acts" style="margin: 12px 0">
          <BaseButton v-if="x.can?.decide" variant="ok" size="sm" @click="ask('approve', 'Duyệt', 'optional')">Duyệt</BaseButton>
          <BaseButton v-if="x.can?.decide" variant="danger" size="sm" @click="ask('reject', 'Không duyệt', 'required')">Không duyệt</BaseButton>
          <BaseButton v-if="canRefuse" variant="danger" size="sm" @click="ask('reject', 'Từ chối đổi ca', 'required')">Từ chối đổi ca</BaseButton>
          <BaseButton v-if="x.can?.cancel" variant="secondary" size="sm" @click="ask('cancel', 'Hủy đề xuất', 'none')">Hủy đề xuất</BaseButton>
          <BaseButton v-if="x.can?.declare" variant="secondary" size="sm" @click="timeAction = 'actual'">Khai giờ thực tế</BaseButton>
          <BaseButton v-if="x.can?.confirm" size="sm" @click="timeAction = 'confirm-actual'">Xác nhận giờ thực tế</BaseButton>
          <BaseButton v-if="x.can?.revoke" variant="warn" size="sm" @click="ask('revoke', 'Thu hồi đăng ký', 'required')">Thu hồi</BaseButton>
        </div>

        <AttachmentsPanel v-if="kind === 'corrections'" entity="attendance_correction" :entity-id="x.id" :can-upload="!!(x.can?.decide || x.can?.cancel)" />

        <h3 v-if="x.history?.length" style="font-size: 14px; margin-top: 14px">Lịch sử</h3>
        <div v-for="h in x.history || []" :key="h.id" class="att-row"><span>{{ h.user_name }} {{ h.text }}</span><span class="faint">{{ dmhm(h.created_at) }}</span></div>
      </template>
    </StateView>

    <ConfirmModal
      :open="!!pending" :title="pending?.title || ''" :reason-mode="pending?.mode || 'none'" :danger="pending?.mode === 'required'" :loading="r.state.busy"
      @close="pending = null" @confirm="doAction"
    />
    <FormModal
      :open="!!timeAction" :title="timeAction === 'actual' ? 'Khai giờ làm thêm thực tế' : 'Xác nhận giờ làm thêm thực tế'" :fields="timeFields" :initial="timeInitial" :busy="r.state.busy"
      @close="timeAction = ''" @submit="doTime"
    />
  </DetailDrawer>
</template>

<script setup>
import { computed, ref, watch } from 'vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import DetailDrawer from '@/components/ui/DetailDrawer.vue';
import StateView from '@/components/shared/StateView.vue';
import ConfirmModal from '@/components/shared/ConfirmModal.vue';
import AttachmentsPanel from '@/components/shared/AttachmentsPanel.vue';
import { att } from '@/api/attendance';
import { useAuthStore } from '@/stores/auth';
import { fmtDate } from '@/utils/format';
import FormModal from './FormModal.vue';
import { DAY_TYPE, REQ_LABEL, REQ_TONE, dmhm, hm, num, useLoader, useRunner } from './shared';

const props = defineProps({ kind: { type: String, required: true }, id: { type: Number, default: null }, meta: { type: Object, required: true } });
const emit = defineEmits(['close', 'changed']);
const TITLE = { corrections: 'Đề xuất chấm công', overtime: 'Làm thêm giờ', swaps: 'Đổi ca' };
const r = useRunner();
const d = useLoader(() => att.detail(props.kind, props.id));
const x = computed(() => d.s.data);
const pending = ref(null);
// Người được đề nghị đổi ca được từ chối dù không có quyền duyệt (máy chủ kiểm lại).
const auth = useAuthStore();
const canRefuse = computed(() => props.kind === 'swaps' && x.value?.status === 'pending' && x.value.target_id === auth.user?.id && !x.value.can?.decide);
const timeAction = ref('');
const timeFields = [
  { key: 'start_time', label: 'Giờ bắt đầu thực tế', type: 'time', required: true },
  { key: 'end_time', label: 'Giờ kết thúc thực tế', type: 'time', required: true },
  { key: 'note', label: 'Ghi chú', type: 'textarea' }
];
const timeInitial = computed(() => ({ start_time: x.value?.actual_start || x.value?.start_time, end_time: x.value?.actual_end || x.value?.end_time }));

function ask(name, title, mode) { pending.value = { name, title, mode }; }
async function doAction(text) {
  const { name } = pending.value;
  // Duyệt gửi `note`, từ chối / thu hồi gửi `reason` theo backend.
  const body = name === 'approve' ? { note: text } : name === 'cancel' ? {} : { reason: text };
  if (!(await r.run(() => att.action(props.kind, props.id, name, body), 'Đã cập nhật'))) return;
  pending.value = null;
  done();
}
async function doTime(body) {
  if (!(await r.run(() => att.action('overtime', props.id, timeAction.value, body), 'Đã lưu giờ thực tế'))) return;
  timeAction.value = '';
  done();
}
function done() { d.load(); emit('changed'); }

watch(() => [props.id, props.kind], () => {
  d.s.data = null;
  if (props.id) d.load();
}, { immediate: true });
</script>
