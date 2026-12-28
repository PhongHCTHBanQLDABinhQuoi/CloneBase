<template>
  <section class="he">
    <BaseButton v-if="!open" size="sm" variant="ghost" @click="start">Đổi thư điện tử (xác nhận hai bước)</BaseButton>
    <template v-else>
      <h4>Đổi thư điện tử</h4>
      <p class="faint">Mã 6 số được gửi tới địa chỉ mới. Địa chỉ chỉ đổi sau khi nhập đúng mã.</p>
      <div class="he-row">
        <NInput v-model:value="email" placeholder="Địa chỉ mới" maxlength="200" :input-props="{ type: 'email' }" @keyup.enter="request" />
        <BaseButton size="sm" variant="secondary" :loading="busy" :disabled="!email.includes('@')" @click="request">Gửi mã</BaseButton>
      </div>
      <div v-if="pending" class="he-row">
        <NInput v-model:value="code" :placeholder="`Mã gửi tới ${pending.new_email}`" maxlength="6" @keyup.enter="confirm" />
        <BaseButton size="sm" :loading="busy" :disabled="code.trim().length !== 6" @click="confirm">Xác nhận</BaseButton>
      </div>
      <BaseButton size="sm" variant="ghost" @click="open = false">Đóng</BaseButton>
    </template>
  </section>
</template>

<script setup>
import { ref, watch } from 'vue';
import { NInput } from 'naive-ui';
import BaseButton from '@/components/ui/BaseButton.vue';
import { hrmApi } from '@/api/hrm';
import { useAction } from './hrmShared';

const props = defineProps({ uid: { type: Number, required: true } });
const emit = defineEmits(['changed']);
const { busy, run, toast } = useAction();
const open = ref(false);
const email = ref('');
const code = ref('');
const pending = ref(null);

async function load() {
  try { pending.value = (await hrmApi.emailPending(props.uid)).pending; } catch (e) { toast.push(e.message, 'danger'); }
}
function start() { open.value = true; load(); }
async function request() {
  if (!email.value.includes('@')) return;
  const ok = await run(() => hrmApi.emailRequest(props.uid, email.value.trim()), 'Đã gửi mã xác nhận.');
  if (ok) { code.value = ''; load(); }
}
async function confirm() {
  const ok = await run(() => hrmApi.emailConfirm(props.uid, code.value.trim()), 'Đã đổi thư điện tử.');
  if (ok) { open.value = false; email.value = ''; pending.value = null; emit('changed'); }
}
watch(() => props.uid, () => { open.value = false; email.value = ''; code.value = ''; pending.value = null; });
</script>

<style scoped>
.he { margin-bottom: 18px; }
.he-row { display: flex; gap: 8px; margin-bottom: 8px; }
</style>
