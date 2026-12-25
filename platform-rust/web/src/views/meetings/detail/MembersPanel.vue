<template>
  <div class="mt-stack">
    <div class="mt-between">
      <span class="faint">{{ attendSummary }}</span>
      <div v-if="m.perm.attendance" class="mt-row">
        <template v-if="editing">
          <BaseButton variant="secondary" size="sm" @click="allPresent">Đánh dấu còn lại có mặt</BaseButton>
          <BaseButton variant="ghost" size="sm" @click="editing = false">Bỏ</BaseButton>
          <BaseButton size="sm" :loading="busy" @click="save">Lưu điểm danh</BaseButton>
        </template>
        <BaseButton v-else size="sm" @click="start">Điểm danh</BaseButton>
      </div>
    </div>
    <p v-if="editing" class="faint">
      Đến muộn từ {{ meta.lateThreshold }} phút trở lên (không được chấp thuận) sẽ bị tính khi đánh giá theo Hướng dẫn chấm điểm (QĐ 09/QĐ-BQLDA-HCTH).
      <template v-if="m.kind === 'flag_ceremony'"> Lễ chào cờ có mức trừ riêng theo quy chế.</template>
    </p>
    <div class="table-wrap">
      <table class="mt-table">
        <thead><tr><th>Họ và tên</th><th>Phản hồi</th><th>Điểm danh</th></tr></thead>
        <tbody>
          <tr v-for="x in m.members" :key="x.user_id">
            <td>
              <div style="display: flex; align-items: center; gap: 8px">
                <span class="mb-av">{{ userInitials(x.user_name) }}</span>
                <div>
                  <div class="mt-title-cell">{{ x.user_name }}</div>
                  <div class="faint">{{ ROLES[x.role] || '' }} {{ x.department_name || '' }}</div>
                </div>
              </div>
            </td>
            <td>
              <StatusChip :tone="RESPONSE[x.response]?.tone">{{ RESPONSE[x.response]?.label || x.response }}</StatusChip>
              <StatusChip v-if="x.on_leave" tone="info" style="margin-left: 4px">Có đơn nghỉ/công tác</StatusChip>
              <div v-if="x.response_note" class="faint">{{ x.response_note }}</div>
            </td>
            <td v-if="editing && draft[x.user_id]">
              <div class="mt-row">
                <NSelect v-model:value="draft[x.user_id].status" :options="statusOpts" class="mt-sel" aria-label="Trạng thái điểm danh" />
                <template v-if="draft[x.user_id].status === 'late'">
                  <NInputNumber v-model:value="draft[x.user_id].late_minutes" :min="1" :max="1440" placeholder="Phút *" class="mb-min" />
                  <NCheckbox v-model:checked="draft[x.user_id].excused">Muộn được chấp thuận</NCheckbox>
                </template>
                <NInput v-if="draft[x.user_id].status" v-model:value="draft[x.user_id].note" maxlength="500" placeholder="Ghi chú" class="mt-sel" />
              </div>
            </td>
            <td v-else>
              <template v-if="x.attendance">
                <StatusChip :tone="ATTEND[x.attendance]?.tone">{{ ATTEND[x.attendance]?.label || x.attendance }}</StatusChip>
                <span v-if="x.attendance === 'late'" class="faint"> {{ x.late_minutes }} phút{{ x.excused ? ' (được chấp thuận)' : '' }}</span>
                <span v-if="x.attendance === 'absent'" class="faint"> {{ x.excused ? 'có lý do' : 'không lý do' }}</span>
                <div v-if="x.attendance_note" class="faint">{{ x.attendance_note }}</div>
              </template>
              <span v-else class="faint">—</span>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  </div>
</template>

<script setup>
import { computed, reactive, ref } from 'vue';
import { NCheckbox, NInput, NInputNumber, NSelect } from 'naive-ui';
import { meetingsApi } from '@/api/meetings';
import { userInitials } from '@/utils/format';
import BaseButton from '@/components/ui/BaseButton.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import { ATTEND, RESPONSE, useAct } from '../util';

const props = defineProps({
  m: { type: Object, required: true },
  meta: { type: Object, required: true }
});
const emit = defineEmits(['reload']);
const { busy, run, toast } = useAct();

const attendSummary = computed(() => {
  const members = props.m.members || [];
  const present = members.filter((x) => x.attendance === 'present').length;
  const late = members.filter((x) => x.attendance === 'late').length;
  const absent = members.filter((x) => x.attendance === 'absent').length;
  if (!present && !late && !absent) {
    return `Chưa điểm danh · ${props.m.accept_count} nhận dự · ${props.m.decline_count} báo vắng · ${props.m.member_count} người`;
  }
  return `${present} có mặt, ${late} muộn, ${absent} vắng (${props.m.accept_count} nhận dự · ${props.m.member_count} người)`;
});

const ROLES = { chair: 'Chủ trì ·', secretary: 'Thư ký ·' };
const statusOpts = [
  { value: '', label: 'Chưa điểm danh' },
  { value: 'present', label: 'Có mặt' },
  { value: 'late', label: 'Đến muộn' },
  { value: 'absent_excused', label: 'Vắng có lý do' },
  { value: 'absent_unexcused', label: 'Vắng không lý do' }
];
const editing = ref(false);
const draft = reactive({});

function start() {
  for (const x of props.m.members) {
    let st = x.attendance === 'absent' ? (x.excused ? 'absent_excused' : 'absent_unexcused') : x.attendance || '';
    if (!st && (x.response === 'decline' || x.on_leave)) st = 'absent_excused';
    draft[x.user_id] = {
      status: st,
      late_minutes: x.late_minutes || null,
      excused: Boolean(x.excused),
      note: x.attendance_note || ''
    };
  }
  editing.value = true;
}
function allPresent() {
  for (const d of Object.values(draft)) if (!d.status) d.status = 'present';
}
async function save() {
  const missingLate = props.m.members.filter((x) => draft[x.user_id]?.status === 'late' && !(Number(draft[x.user_id].late_minutes) > 0));
  if (missingLate.length) {
    toast.push(`Vui lòng nhập số phút muộn cho: ${missingLate.map((x) => x.user_name).join(', ')}`, 'warn', 5000);
    return;
  }
  const items = props.m.members
    .filter((x) => draft[x.user_id])
    .map((x) => {
      const d = draft[x.user_id];
      return {
        user_id: x.user_id,
        status: d.status,
        late_minutes: d.status === 'late' ? Number(d.late_minutes) : 0,
        excused: d.status === 'late' ? Boolean(d.excused) : d.status === 'absent_excused',
        note: d.note
      };
    });
  if (await run(() => meetingsApi.attendance(props.m.id, items), 'Đã lưu điểm danh')) {
    editing.value = false;
    emit('reload');
  }
}
</script>

<style scoped>
.mb-min { width: 100px; }
.mb-av { width: 28px; height: 28px; border-radius: 50%; background: var(--accent-soft); color: var(--accent-strong); font-size: 11px; font-weight: 700; display: inline-flex; align-items: center; justify-content: center; flex-shrink: 0; }
</style>
