<template>
  <AuthLayout title="Nhận lời mời" :hint="passwordHint">
    <p v-if="done" role="status">Đã tạo tài khoản. <button type="button" class="link-btn" @click="router.push('/login')">Đăng nhập</button></p>
    <form v-else novalidate @submit.prevent="submit">
      <div class="field-group"><label for="iv-name">Họ và tên</label><NInput v-model:value="f.full_name" size="large" :maxlength="120" :input-props="{ id: 'iv-name', autocomplete: 'name' }" /></div>
      <div class="field-group"><label for="iv-user">Tên đăng nhập</label><NInput v-model:value="f.username" size="large" :maxlength="50" :input-props="{ id: 'iv-user', autocomplete: 'username' }" /></div>
      <div class="field-group"><label for="iv-p1">Mật khẩu</label><NInput v-model:value="f.password" size="large" type="password" show-password-on="click" :input-props="{ id: 'iv-p1', autocomplete: 'new-password' }" /></div>
      <div class="field-group"><label for="iv-p2">Nhập lại mật khẩu</label><NInput v-model:value="again" size="large" type="password" show-password-on="click" :input-props="{ id: 'iv-p2', autocomplete: 'new-password' }" /></div>
      <div v-if="err" class="login-err" role="alert">{{ err }}</div>
      <BaseButton type="submit" block :loading="busy" style="margin-top: 8px; height: 42px">Tạo tài khoản</BaseButton>
    </form>
  </AuthLayout>
</template>

<script setup>
import { reactive, ref } from 'vue';
import { useRouter } from 'vue-router';
import { NInput } from 'naive-ui';
import { api } from '@/api/client';
import AuthLayout from '@/components/auth/AuthLayout.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import { usePasswordHint } from '@/composables/usePasswordHint';

const router = useRouter();
const passwordHint = usePasswordHint();
// Mã nằm sau dấu # nên không đi vào nhật ký máy chủ; đọc xong xóa khỏi thanh địa chỉ.
const token = window.location.hash.slice(1);
window.history.replaceState(null, '', window.location.pathname);
const f = reactive({ full_name: '', username: '', password: '' });
const again = ref('');
const err = ref('');
const busy = ref(false);
const done = ref(false);

async function submit() {
  err.value = '';
  if (!token) { err.value = 'Thiếu mã mời. Hãy mở lại đúng liên kết được gửi.'; return; }
  if (f.password !== again.value) { err.value = 'Mật khẩu nhập lại không khớp.'; return; }
  busy.value = true;
  try {
    await api.post('/api/public/invite/accept', { token, ...f });
    done.value = true;
  } catch (e) {
    err.value = e?.message || 'Không tạo được tài khoản.';
  } finally {
    busy.value = false;
  }
}
</script>
