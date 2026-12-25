<template>
  <section class="tcc">
    <div class="tcc-head">
      <h3>Quỹ nghỉ bù</h3>
      <BaseButton v-if="canManage" size="sm" variant="secondary" @click="openAdd">Cộng nghỉ bù</BaseButton>
    </div>
    <p class="tabular">
      Còn dùng được <b>{{ comp?.available ?? 0 }} ngày</b> ({{ comp?.available_hours ?? 0 }} giờ) · đã dùng {{ comp?.used ?? 0 }} · chờ duyệt {{ comp?.pending ?? 0 }} · hết hạn {{ comp?.expired ?? 0 }} ngày
    </p>
    <div v-if="(comp?.grants || []).length" class="tcc-scroll">
      <table class="tcc-tbl tabular">
        <thead><tr><th>Ngày làm thêm</th><th>Nguồn</th><th>Giờ</th><th>Còn (ngày)</th><th>Hạn dùng</th><th></th></tr></thead>
        <tbody>
          <tr v-for="g in comp.grants" :key="g.id" :class="{ dim: g.status === 'revoked' }">
            <td>{{ fmtDate(g.work_date) }}</td>
            <td>
              <RouterLink v-if="g.source_type === 'overtime' && g.source_id" :to="`/attendance?tab=requests&type=overtime&open=${g.source_id}`">Phiếu làm thêm #{{ g.source_id }}</RouterLink>
              <span v-else>HCTH cộng</span>
              <div v-if="g.note" class="faint">{{ g.note }}</div>
            </td>
            <td>{{ g.hours }}</td>
            <td>{{ g.status === 'revoked' ? '—' : g.left }}</td>
            <td>{{ g.status === 'revoked' ? 'Đã thu hồi' : g.expires_on ? fmtDate(g.expires_on) + (g.expired ? ' (hết hạn)' : '') : 'Không hạn' }}</td>
            <td><BaseButton v-if="canManage && g.status === 'active'" size="sm" variant="ghost" @click="revoke = g">Thu hồi</BaseButton></td>
          </tr>
        </tbody>
      </table>
    </div>
    <p v-else class="faint">Chưa có khoản nghỉ bù nào.</p>

    <BaseModal :open="addOpen" title="Cộng nghỉ bù thủ công" width="440px" @close="addOpen = false">
      <div class="field-group"><label>Ngày làm việc phát sinh *</label><NDatePicker v-model:formatted-value="form.work_date" type="date" value-format="yyyy-MM-dd" format="dd/MM/yyyy" style="width: 100%" /></div>
      <div class="field-group"><label>Số giờ *</label><NInputNumber v-model:value="form.hours" :min="0.25" :max="200" :step="0.5" style="width: 100%" /></div>
      <div class="field-group" style="margin-bottom: 0"><label>Căn cứ, lý do *</label><NInput v-model:value="form.note" type="textarea" :rows="2" maxlength="500" /></div>
      <template #footer>
        <BaseButton variant="ghost" @click="addOpen = false">Hủy</BaseButton>
        <BaseButton variant="primary" :loading="busy" :disabled="!form.work_date || !form.hours || !form.note.trim()" @click="add">Cộng</BaseButton>
      </template>
    </BaseModal>
    <ConfirmModal :open="!!revoke" title="Thu hồi khoản nghỉ bù" :message="revoke ? `${revoke.hours} giờ ngày ${fmtDate(revoke.work_date)}` : ''" reason-mode="required" reason-label="Lý do thu hồi" danger :loading="busy" @close="revoke = null" @confirm="doRevoke" />
  </section>
</template>

<script setup>
import { reactive, ref } from 'vue';
import { NDatePicker, NInput, NInputNumber } from 'naive-ui';
import { timeoffApi } from '@/api/timeoff';
import { useToastStore } from '@/stores/toast';
import { fmtDate, todayIso } from '@/utils/format';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import ConfirmModal from '@/components/shared/ConfirmModal.vue';

const props = defineProps({
  comp: { type: Object, default: null },
  userId: { type: Number, default: null },
  canManage: { type: Boolean, default: false }
});
const emit = defineEmits(['changed']);
const toast = useToastStore();
const addOpen = ref(false);
const revoke = ref(null);
const busy = ref(false);
const form = reactive({ work_date: todayIso(), hours: 4, note: '' });

function openAdd() {
  Object.assign(form, { work_date: todayIso(), hours: 4, note: '' });
  addOpen.value = true;
}
async function run(fn, msg) {
  busy.value = true;
  try {
    await fn();
    toast.push(msg, 'success');
    emit('changed');
    return true;
  } catch (e) {
    toast.push(e.message, 'error');
    return false;
  } finally {
    busy.value = false;
  }
}
async function add() {
  if (await run(() => timeoffApi.addComp({ user_id: props.userId, work_date: form.work_date, hours: form.hours, note: form.note.trim() }), 'Đã cộng nghỉ bù.')) addOpen.value = false;
}
async function doRevoke(reason) {
  if (await run(() => timeoffApi.revokeComp(revoke.value.id, reason), 'Đã thu hồi.')) revoke.value = null;
}
</script>

<style scoped>
.tcc { background: var(--surface); border: 1px solid var(--border); border-radius: var(--r-lg); padding: 16px 18px; }
.tcc-head { display: flex; justify-content: space-between; align-items: center; gap: 10px; flex-wrap: wrap; }
.tcc h3 { margin: 0; font-size: 15px; }
.tcc-scroll { overflow-x: auto; }
.tcc-tbl { width: 100%; border-collapse: collapse; font-size: 12.5px; }
.tcc-tbl th, .tcc-tbl td { padding: 6px 8px; border-bottom: 1px solid var(--border); text-align: left; }
.dim { opacity: 0.55; }
</style>
