<template>
  <div class="mt-stack">
    <div class="mt-between">
      <span class="faint">{{ m.accept_count }} nhận dự · {{ m.decline_count }} báo vắng · {{ m.member_count }} người</span>
      <div v-if="m.perm.attendance" class="mt-row">
        <template v-if="editing">
          <BaseButton variant="secondary" size="sm" @click="allPresent">Đánh dấu còn lại có mặt</BaseButton>
          <BaseButton variant="ghost" size="sm" @click="editing = false">Bỏ</BaseButton>
          <BaseButton size="sm" :loading="busy" @click="save">Lưu điểm danh</BaseButton>
        </template>
        <BaseButton v-else size="sm" @click="start">Điểm danh</BaseButton>
      </div>
    </div>
    <p v-if="editing" class="faint">Đến muộn từ {{ meta.lateThreshold }} phút trở lên mới bị tính khi đánh giá.</p>
    <div class="table-wrap">
      <table class="mt-table">
        <thead><tr><th>Họ và tên</th><th>Phản hồi</th><th>Điểm danh</th></tr></thead>
        <tbody>
          <tr v-for="x in m.members" :key="x.user_id">
            <td>
              <div class="mt-title-cell">{{ x.user_name }}</div>
              <div class="faint">{{ ROLES[x.role] || '' }} {{ x.department_name || '' }}</div>
            </td>
            <td>
              <StatusChip :tone="RESPONSE[x.response]?.tone">{{ RESPONSE[x.response]?.label || x.response }}</StatusChip>
              <div v-if="x.response_note" class="faint">{{ x.response_note }}</div>
            </td>
            <td v-if="editing && draft[x.user_id]">
              <div class="mt-row">
                <NSelect v-model:value="draft[x.user_id].status" :options="statusOpts" class="mt-sel" aria-label="Trạng thái điểm danh" />
                <NInputNumber v-if="draft[x.user_id].status === 'late'" v-model:value="draft[x.user_id].late_minutes" :min="1" :max="1440" placeholder="Phút" class="mb-min" />
                <NInput v-if="draft[x.user_id].status" v-model:value="draft[x.user_id].note" maxlength="500" placeholder="Ghi chú" class="mt-sel" />
              </div>
            </td>
            <td v-else>
              <template v-if="x.attendance">
                <StatusChip :tone="ATTEND[x.attendance]?.tone">{{ ATTEND[x.attendance]?.label || x.attendance }}</StatusChip>
                <span v-if="x.attendance === 'late'" class="faint"> {{ x.late_minutes }} phút</span>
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
import { reactive, ref } from 'vue';
import { NInput, NInputNumber, NSelect } from 'naive-ui';
import { meetingsApi } from '@/api/meetings';
import BaseButton from '@/components/ui/BaseButton.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import { ATTEND, RESPONSE, useAct } from '../util';

const props = defineProps({
  m: { type: Object, required: true },
  meta: { type: Object, required: true }
});
const emit = defineEmits(['reload']);
const { busy, run } = useAct();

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
    draft[x.user_id] = {
      status: x.attendance === 'absent' ? (x.excused ? 'absent_excused' : 'absent_unexcused') : x.attendance || '',
      late_minutes: x.late_minutes || null,
      note: x.attendance_note || ''
    };
  }
  editing.value = true;
}
function allPresent() {
  for (const d of Object.values(draft)) if (!d.status) d.status = 'present';
}
async function save() {
  const items = props.m.members
    .filter((x) => draft[x.user_id])
    .map((x) => ({ user_id: x.user_id, ...draft[x.user_id], late_minutes: draft[x.user_id].late_minutes || 0 }));
  if (await run(() => meetingsApi.attendance(props.m.id, items), 'Đã lưu điểm danh')) {
    editing.value = false;
    emit('reload');
  }
}
</script>

<style scoped>
.mb-min { width: 100px; }
</style>
