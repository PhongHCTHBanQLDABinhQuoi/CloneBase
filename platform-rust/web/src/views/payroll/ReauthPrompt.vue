<template>
  <form class="reauth" @submit.prevent="submit">
    <p class="msg">Nhập lại mật khẩu đăng nhập để xem số liệu lương của bạn.</p>
    <NInput v-model:value="password" type="password" show-password-on="click" placeholder="Mật khẩu đăng nhập" :input-props="{ 'aria-label': 'Mật khẩu đăng nhập', autocomplete: 'current-password' }" />
    <p v-if="error" class="err" role="alert">{{ error }}</p>
    <BaseButton size="sm" type="submit" :loading="sending" :disabled="!password" @click.prevent="submit">Xác nhận</BaseButton>
  </form>
</template>

<script setup>
import { ref } from 'vue';
import { NInput } from 'naive-ui';
import BaseButton from '@/components/ui/BaseButton.vue';
import { usePayroll } from './payrollApi';

const emit = defineEmits(['done']);
const pr = usePayroll();
const password = ref('');
const error = ref('');
const sending = ref(false);

async function submit() {
  if (!password.value || sending.value) return;
  sending.value = true;
  error.value = '';
  try {
    await pr.post('/reauth', { password: password.value });
    password.value = '';
    emit('done');
  } catch (e) {
    error.value = e?.message || 'Không xác thực được';
  } finally {
    sending.value = false;
  }
}
</script>

<style scoped>
.reauth { display: flex; flex-direction: column; gap: 10px; align-items: flex-start; max-width: 360px; }
.msg { margin: 0; font-size: 13.5px; color: var(--ink-soft); }
.err { margin: 0; font-size: 13px; color: var(--danger); }
</style>
