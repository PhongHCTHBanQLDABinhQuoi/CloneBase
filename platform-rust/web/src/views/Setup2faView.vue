<template>
  <!-- Màn chặn: máy chủ từ chối mọi chức năng (403 MUST_SETUP_2FA) cho tới khi bật xong. -->
  <AuthLayout title="Bật xác thực hai lớp" hint="Vai trò của bạn bắt buộc dùng xác thực hai lớp. Hoàn tất các bước dưới đây để tiếp tục làm việc.">
    <TwoFactorSetup v-if="setup" :data="setup" @enabled="onEnabled" />
    <template v-else>
      <p class="faint">Chuẩn bị điện thoại và một ứng dụng xác thực (Google Authenticator, Microsoft Authenticator…).</p>
      <div v-if="err" class="login-err" role="alert">{{ err }}</div>
      <BaseButton block :loading="starting" @click="start">Bắt đầu thiết lập</BaseButton>
    </template>
    <div class="step-links">
      <button type="button" class="link-btn" @click="logout">Đăng xuất</button>
    </div>
    <BackupCodesModal :codes="codes" @close="finish" />
  </AuthLayout>
</template>

<script setup>
import { ref } from 'vue';
import { useRouter } from 'vue-router';
import { api } from '@/api/client';
import { useAuthStore } from '@/stores/auth';
import AuthLayout from '@/components/auth/AuthLayout.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import TwoFactorSetup from '@/components/security/TwoFactorSetup.vue';
import BackupCodesModal from '@/components/security/BackupCodesModal.vue';

const router = useRouter();
const auth = useAuthStore();
const setup = ref(null);
const codes = ref([]);
const starting = ref(false);
const err = ref('');

async function start() {
  starting.value = true;
  err.value = '';
  try {
    setup.value = await api.post('/api/me/2fa/setup');
  } catch (e) {
    err.value = e?.message || 'Không khởi tạo được xác thực hai lớp.';
    // Máy chủ báo đã bật (ví dụ vừa bật ở thẻ khác): hỏi lại trạng thái.
    await auth.refreshSecurity();
  } finally {
    starting.value = false;
  }
}

async function onEnabled(list) {
  setup.value = null;
  codes.value = list;
  // Chỉ rời màn này sau khi người dùng xác nhận đã lưu mã.
  if (!list.length) await auth.refreshSecurity();
}

async function finish() {
  codes.value = [];
  await auth.refreshSecurity();
}

async function logout() {
  await auth.logout();
  router.replace('/login');
}
</script>
