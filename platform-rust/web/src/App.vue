<template>
  <LoginView v-if="isLoginRoute" />
  <AppShell v-else-if="showShell">
    <RouterView />
  </AppShell>
  <div v-else class="boot-screen" aria-busy="true">
    <div class="boot-dot"></div>
    <span>Đang khởi tạo không gian làm việc...</span>
  </div>
  <ToastHost />
</template>

<script setup>
import { computed } from 'vue';
import { RouterView, useRoute } from 'vue-router';
import { useAuthStore } from '@/stores/auth';
import AppShell from '@/components/layout/AppShell.vue';
import ToastHost from '@/components/ui/ToastHost.vue';
import LoginView from '@/views/LoginView.vue';

const route = useRoute();
const auth = useAuthStore();
const isLoginRoute = computed(() => route.name === 'login' || (!auth.booting && !auth.isAuthenticated));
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
}
.boot-dot {
  width: 9px;
  height: 9px;
  border-radius: 50%;
  background: var(--accent);
}
</style>
