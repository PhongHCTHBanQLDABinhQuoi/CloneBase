<template>
  <AuthLayout title="Đặt lại mật khẩu" :hint="`${passwordHint} Sau khi đặt, mọi thiết bị đang đăng nhập bị đăng xuất.`">
    <form @submit.prevent="submit" novalidate>
      <div v-if="!fromLink" class="field-group">
        <label for="rs-token">Mã đặt lại (trong email)</label>
        <NInput v-model:value="token" size="large" type="password" show-password-on="click" :input-props="{ id: 'rs-token', autocomplete: 'off' }" />
      </div>
      <div class="field-group">
        <label for="rs-n1">Mật khẩu mới</label>
        <NInput v-model:value="next" size="large" type="password" show-password-on="click" :input-props="{ id: 'rs-n1', autocomplete: 'new-password' }" />
      </div>
      <div class="field-group">
        <label for="rs-n2">Nhập lại mật khẩu mới</label>
        <NInput v-model:value="again" size="large" type="password" show-password-on="click" :input-props="{ id: 'rs-n2', autocomplete: 'new-password' }" />
      </div>
      <div v-if="err" class="login-err" role="alert">
        <AppIcon name="alert" :size="16" />
        <span>{{ err }}</span>
      </div>
      <BaseButton type="submit" block :loading="submitting" style="margin-top: 8px; height: 42px">Lưu mật khẩu mới</BaseButton>
      <div class="step-links">
        <button v-if="fromLink" type="button" class="link-btn" @click="useManual">Nhập mã khác</button>
        <button type="button" class="link-btn" @click="router.push('/login')">Quay lại đăng nhập</button>
      </div>
    </form>
  </AuthLayout>
</template>

<script setup>
import { usePasswordHint } from '@/composables/usePasswordHint';
import { ref } from 'vue';
import { useRouter } from 'vue-router';
import { NInput } from 'naive-ui';
import { api } from '@/api/client';
import { useAuthStore } from '@/stores/auth';
import { takeResetToken } from '@/utils/resetToken';
import AuthLayout from '@/components/auth/AuthLayout.vue';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';

const router = useRouter();
const auth = useAuthStore();

const token = ref(takeResetToken());
const fromLink = ref(!!token.value);
const next = ref('');
const again = ref('');
const err = ref('');
const submitting = ref(false);

function useManual() {
  fromLink.value = false;
  token.value = '';
  err.value = '';
}

async function submit() {
  err.value = '';
  const t = token.value.trim();
  if (!t) { err.value = 'Vui lòng dán mã đặt lại trong email.'; return; }
  if (!next.value) { err.value = 'Vui lòng nhập mật khẩu mới.'; return; }
  if (next.value !== again.value) { err.value = 'Mật khẩu nhập lại không khớp.'; return; }
  submitting.value = true;
  try {
    await api.post('/api/auth/reset', { token: t, new_password: next.value });
    token.value = '';
    next.value = '';
    again.value = '';
    // Máy chủ đã hủy phiên của tài khoản này; hỏi lại máy chủ thay vì tự suy trạng thái đăng nhập.
    await auth.checkSession();
    auth.notice = 'Đã đặt mật khẩu mới. Hãy đăng nhập bằng mật khẩu mới.';
    router.replace('/login');
  } catch (e) {
    err.value = e?.message || 'Chưa đặt lại được mật khẩu.';
  } finally {
    submitting.value = false;
  }
}
const passwordHint = usePasswordHint();
</script>
