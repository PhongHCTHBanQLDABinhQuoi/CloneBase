<template>
  <div class="mt-stack">
    <div class="mt-between">
      <span class="faint">Khách mời ngoài cơ quan</span>
      <BaseButton v-if="m.mail_configured && m.status === 'scheduled'" size="sm" :loading="busy" @click="send">Gửi giấy mời qua thư</BaseButton>
    </div>
    <p v-if="!m.mail_configured" class="faint">Máy chủ chưa bật gửi thư, nên chưa gửi được giấy mời qua thư.</p>
    <p v-if="!m.guests_list?.length" class="faint">Chưa có khách mời.</p>
    <div v-for="g in m.guests_list || []" :key="g.id" class="mt-card mt-between">
      <div>
        <div class="mt-title-cell">{{ g.title }} {{ g.name }}</div>
        <div class="faint">{{ [g.org, g.email].filter(Boolean).join(' · ') }}</div>
      </div>
      <div class="mt-row">
        <StatusChip :tone="STATUS[g.status]?.tone">{{ STATUS[g.status]?.label || g.status }}</StatusChip>
        <button type="button" class="mt-link" @click="remove(g)">Xóa</button>
      </div>
    </div>

    <div class="mt-card mt-soft mt-stack">
      <h4 class="mt-h">Thêm khách mời</h4>
      <div v-for="(r, i) in rows" :key="i" class="mt-row">
        <NInput v-model:value="r.name" placeholder="Họ tên" class="mt-sel" maxlength="200" />
        <NInput v-model:value="r.title" placeholder="Chức danh" class="mt-sel" maxlength="200" />
        <NInput v-model:value="r.org" placeholder="Đơn vị" class="mt-sel" maxlength="300" />
        <NInput v-model:value="r.email" placeholder="Thư điện tử" class="mt-sel" maxlength="200" />
      </div>
      <div class="mt-row">
        <BaseButton variant="ghost" size="sm" @click="rows.push(blank())">Thêm dòng</BaseButton>
        <BaseButton size="sm" :loading="busy" :disabled="!filled.length" @click="add">Lưu khách mời</BaseButton>
      </div>
    </div>
    <ConfirmModal v-bind="confirm.bind.value" @close="confirm.close" @confirm="confirm.confirm" />
  </div>
</template>

<script setup>
import { computed, ref } from 'vue';
import { NInput } from 'naive-ui';
import { meetingsApi } from '@/api/meetings';
import BaseButton from '@/components/ui/BaseButton.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import ConfirmModal from '@/components/shared/ConfirmModal.vue';
import { useAct, useConfirm } from '../util';

const props = defineProps({ m: { type: Object, required: true } });
const emit = defineEmits(['reload']);
const { busy, run, toast } = useAct();
const confirm = useConfirm();

const STATUS = {
  pending: { label: 'Chưa gửi', tone: 'review' },
  sent: { label: 'Đã gửi', tone: 'done' },
  failed: { label: 'Gửi lỗi', tone: 'danger' },
  no_email: { label: 'Không có thư', tone: 'todo' }
};
const blank = () => ({ name: '', title: '', org: '', email: '' });
const rows = ref([blank()]);
const filled = computed(() => rows.value.filter((r) => r.name.trim() || r.email.trim()));

async function act(fn, msg) {
  const ok = await run(fn, msg);
  if (ok) emit('reload');
  return ok;
}
async function add() {
  if (await act(() => meetingsApi.addGuests(props.m.id, filled.value), 'Đã thêm khách mời')) rows.value = [blank()];
}
function remove(g) {
  confirm.ask({ title: 'Xóa khách mời', message: g.name, okText: 'Xóa', danger: true }, () => act(() => meetingsApi.deleteGuest(g.id), 'Đã xóa'));
}
async function send() {
  const r = await act(() => meetingsApi.sendGuests(props.m.id, {}));
  if (r) toast.push(`Đã gửi giấy mời cho ${r.sent ?? 0} khách`, 'ok');
}
</script>
