<template>
  <NConfigProvider :theme="naiveTheme" :theme-overrides="themeOverrides" :locale="viVN" :date-locale="dateViVN">
    <NMessageProvider placement="bottom-right" :duration="3200">
      <NDialogProvider>
        <ResetPasswordView v-if="isResetRoute" />
        <InviteView v-else-if="isInviteRoute" />
        <Setup2faView v-else-if="needs2fa" />
        <LoginView v-else-if="isLoginRoute" />
        <AppShell v-else-if="showShell">
          <RouterView />
        </AppShell>
        <div v-else class="boot-screen" aria-busy="true">
          <div class="boot-dot"></div>
          <span>Đang khởi tạo không gian làm việc...</span>
        </div>
        <ToastHost />
      </NDialogProvider>
    </NMessageProvider>
  </NConfigProvider>
</template>

<script setup>
import { computed } from 'vue';
import { RouterView, useRoute } from 'vue-router';
import { NConfigProvider, NDialogProvider, NMessageProvider, dateViVN, viVN } from 'naive-ui';
import { useAuthStore } from '@/stores/auth';
import { useThemeStore } from '@/stores/theme';
import { getNaiveTheme, getThemeOverrides } from '@/theme/naiveTheme';
import AppShell from '@/components/layout/AppShell.vue';
import ToastHost from '@/components/ui/ToastHost.vue';
import LoginView from '@/views/LoginView.vue';
import ResetPasswordView from '@/views/ResetPasswordView.vue';
import Setup2faView from '@/views/Setup2faView.vue';
import InviteView from '@/views/InviteView.vue';

const route = useRoute();
const auth = useAuthStore();
const themeStore = useThemeStore();

const naiveTheme = computed(() => getNaiveTheme(themeStore.isDark));
const themeOverrides = computed(() => getThemeOverrides(themeStore.isDark));

const isResetRoute = computed(() => !auth.booting && route.name === 'reset-password');
const isInviteRoute = computed(() => !auth.booting && route.name === 'invite');
const needs2fa = computed(() => !auth.booting && auth.isAuthenticated && auth.mustSetup2fa);
// Còn nợ đổi mật khẩu thì luôn ở màn đăng nhập, kể cả khi đăng nhập lại ngay trên trang đang mở.
const isLoginRoute = computed(() => route.name === 'login'
  || (!auth.booting && (!auth.isAuthenticated || (!auth.previewMode && !!auth.user?.must_change_password))));
const showShell = computed(() => !auth.booting && auth.isAuthenticated && route.name !== 'login');
</script>

<style scoped>
.boot-screen {
  min-height: 100vh;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
  color: var(--ink-soft);
  font-size: 13.5px;
  background: var(--bg);
}
.boot-dot {
  width: 9px;
  height: 9px;
  border-radius: 50%;
  background: var(--accent);
}
</style>
