<template>
  <div class="mt-stack">
    <div v-if="m.perm.polls" class="mt-row">
      <BaseButton variant="secondary" size="sm" @click="openNew">Tổ chức biểu quyết</BaseButton>
    </div>
    <p v-if="!m.polls?.length" class="faint">Chưa có biểu quyết.</p>

    <div v-for="p in m.polls || []" :key="p.id" class="mt-card mt-stack">
      <div class="mt-between">
        <span class="mt-title-cell">{{ p.question }}</span>
        <div class="mt-row">
          <StatusChip v-if="p.secret" tone="review">Phiếu kín</StatusChip>
          <StatusChip :tone="p.status === 'open' ? 'doing' : 'done'">{{ p.status === 'open' ? 'Đang mở' : 'Đã kết thúc' }}</StatusChip>
          <span class="faint">{{ p.voters_count }}/{{ p.eligible }} đã bỏ phiếu</span>
        </div>
      </div>

      <div v-for="(o, i) in p.options" :key="i">
        <div class="mt-between">
          <label class="mt-row">
            <input v-if="p.can_vote" :type="p.multi ? 'checkbox' : 'radio'" :name="`poll-${p.id}`" :checked="picked(p).includes(i)" @change="(e) => toggle(p, i, e.target.checked)" />
            <span>{{ o }}<strong v-if="p.my_choices?.includes(i)"> (phiếu của tôi)</strong></span>
          </label>
          <span v-if="p.results" class="tabular">{{ p.results[i] }} phiếu ({{ p.voters_count ? Math.round((p.results[i] / p.voters_count) * 100) : 0 }}%)</span>
        </div>
        <div v-if="p.results" class="pl-bar"><div :style="{ width: `${p.voters_count ? Math.min(100, (p.results[i] / p.voters_count) * 100) : 0}%` }" /></div>
        <div v-if="p.by_option?.[i]?.length" class="faint">{{ p.by_option[i].map((x) => x.full_name).join(', ') }}</div>
      </div>

      <div class="mt-row">
        <BaseButton v-if="p.can_vote" size="sm" :loading="busy" :disabled="!picked(p).length" @click="vote(p)">{{ p.voted ? 'Đổi phiếu' : 'Bỏ phiếu' }}</BaseButton>
        <BaseButton v-if="p.results" variant="ghost" size="sm" @click="exportPoll(p)">Xuất Excel</BaseButton>
        <template v-if="p.can_manage">
          <BaseButton v-if="p.status === 'open'" variant="warn" size="sm" @click="close(p)">Kết thúc</BaseButton>
          <BaseButton v-else variant="secondary" size="sm" @click="act(() => meetingsApi.reopenPoll(p.id), 'Đã mở lại')">Mở lại</BaseButton>
          <BaseButton v-if="p.can_delete" variant="danger" size="sm" @click="remove(p)">Xóa</BaseButton>
        </template>
      </div>
    </div>

    <BaseModal :open="form.open" title="Tổ chức biểu quyết" @close="form.open = false">
      <div class="field-group"><label>Nội dung biểu quyết *</label><NInput v-model:value="form.question" type="textarea" :rows="2" maxlength="1000" /></div>
      <div class="field-group"><label>Các lựa chọn (mỗi dòng một phương án, 2–20) *</label><NInput v-model:value="form.options" type="textarea" :rows="4" /></div>
      <div class="mt-row">
        <NCheckbox v-model:checked="form.multi">Được chọn nhiều phương án</NCheckbox>
        <NCheckbox v-model:checked="form.secret">Biểu quyết kín (không sửa được phiếu)</NCheckbox>
      </div>
      <template #footer>
        <BaseButton variant="ghost" @click="form.open = false">Đóng</BaseButton>
        <BaseButton :loading="busy" :disabled="!form.question.trim() || optionList.length < 2" @click="create">Mở biểu quyết</BaseButton>
      </template>
    </BaseModal>
    <ConfirmModal v-bind="confirm.bind.value" @close="confirm.close" @confirm="confirm.confirm" />
  </div>
</template>

<script setup>
import { computed, reactive } from 'vue';
import { NCheckbox, NInput } from 'naive-ui';
import { meetingsApi } from '@/api/meetings';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import ConfirmModal from '@/components/shared/ConfirmModal.vue';
import { useAct, useConfirm } from '../util';

const props = defineProps({ m: { type: Object, required: true } });
const emit = defineEmits(['reload']);
const { busy, run } = useAct();
const confirm = useConfirm();

const choices = reactive({});
const form = reactive({ open: false, question: '', options: '', multi: false, secret: false });
const optionList = computed(() => [...new Set(form.options.split('\n').map((x) => x.trim()).filter(Boolean))]);

const picked = (p) => choices[p.id] ?? p.my_choices ?? [];
function toggle(p, i, on) {
  choices[p.id] = p.multi ? (on ? [...picked(p), i] : picked(p).filter((x) => x !== i)) : [i];
}
async function act(fn, msg) {
  const ok = await run(fn, msg);
  if (ok) emit('reload');
  return ok;
}
async function vote(p) {
  if (await act(() => meetingsApi.vote(p.id, picked(p)), 'Đã ghi phiếu')) delete choices[p.id];
}
function openNew() { Object.assign(form, { open: true, question: '', options: 'Đồng ý\nKhông đồng ý\nÝ kiến khác', multi: false, secret: false }); }
async function create() {
  const body = { question: form.question.trim(), options: optionList.value, multi: form.multi, secret: form.secret };
  if (await act(() => meetingsApi.addPoll(props.m.id, body), 'Đã mở biểu quyết')) form.open = false;
}
function close(p) {
  confirm.ask({ title: 'Kết thúc biểu quyết', message: p.question }, () => act(() => meetingsApi.closePoll(p.id), 'Đã kết thúc'));
}
function remove(p) {
  confirm.ask({ title: 'Xóa biểu quyết', message: p.question, okText: 'Xóa', danger: true }, () => act(() => meetingsApi.deletePoll(p.id), 'Đã xóa'));
}
function exportPoll(p) { run(() => meetingsApi.exportPoll(p.id)); }
</script>

<style scoped>
.pl-bar { height: 6px; background: var(--surface-3); border-radius: var(--r-pill); overflow: hidden; margin-top: 3px; }
.pl-bar div { height: 100%; background: var(--accent); }
</style>
