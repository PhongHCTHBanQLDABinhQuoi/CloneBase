<template>
  <div class="app-shell">
    <aside class="sidebar">
      <div class="brand">
        <span class="logo">
          <AppIcon name="building" :size="20" />
        </span>
        <div class="brand-txt">
          <b>BQL Platform</b>
          <small>Không gian làm việc (/ui)</small>
        </div>
      </div>
      <SideNav :badges="badges" />
      <div class="side-foot">
        Nền tảng <b>Rust · Axum</b><br />
        Phân quyền 2 lớp per-object
      </div>
    </aside>

    <div class="app-content">
      <header class="topbar">
        <div class="tt">
          <div class="tb-title">{{ currentTitle }}</div>
          <div class="tb-sub">{{ currentSub }}</div>
        </div>
        <div class="tb-right">
          <a class="legacy-link" href="/app" title="Mở giao diện HTML hiện tại">Bản /app cũ</a>
          <button type="button" class="icon-btn" aria-label="Thông báo" @click="onNotif">
            <AppIcon name="bell" :size="18" />
          </button>
          <div class="user-chip">
            <span class="avatar">{{ initials }}</span>
            <div class="user-meta">
              <div class="user-name">{{ displayName }}</div>
              <div class="user-role">{{ roleLabel }}</div>
            </div>
          </div>
          <BaseButton variant="ghost" size="sm" @click="askLogout = true">
            <AppIcon name="logout" :size="15" />
            <span>Thoát</span>
          </BaseButton>
        </div>
      </header>

      <div v-if="auth.previewMode" class="preview-banner">
        <strong>CHẾ ĐỘ XEM MẪU GIAO DIỆN:</strong> Đang hiển thị dữ liệu giả lập non-PII vì mở qua <code>?preview=sample</code> (không kết nối backend thật).
      </div>

      <main class="main-area">
        <slot />
      </main>
    </div>

    <BaseModal :open="askLogout" title="Đăng xuất khỏi hệ thống" @close="askLogout = false">
      <p style="margin: 0; color: var(--ink-soft)">Bạn có muốn kết thúc phiên làm việc hiện tại?</p>
      <template #footer>
        <BaseButton variant="ghost" @click="askLogout = false">Ở lại</BaseButton>
        <BaseButton variant="danger" @click="confirmLogout">Đăng xuất</BaseButton>
      </template>
    </BaseModal>
  </div>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useAuthStore } from '@/stores/auth';
import { useToastStore } from '@/stores/toast';
import { api } from '@/api/client';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import SideNav from './SideNav.vue';

const route = useRoute();
const router = useRouter();
const auth = useAuthStore();
const toast = useToastStore();

const askLogout = ref(false);
const badges = ref({ timeoff: 0, tasks: 0, requests: 0 });

const currentTitle = computed(() => route.meta?.title || 'Không gian làm việc');
const currentSub = computed(() => route.meta?.subtitle || 'Ban QLDA ĐTXD phường Bình Quới');

const displayName = computed(() => auth.user?.full_name || auth.user?.username || 'Người dùng');
const roleLabel = computed(() => (auth.user?.is_admin ? 'Quản trị hệ thống' : auth.user?.title || 'Cán bộ'));
const initials = computed(() => {
  const parts = displayName.value.trim().split(/\s+/);
  return parts.map((w) => w[0] || '').slice(-2).join('').toUpperCase() || 'U';
});

function onNotif() {
  toast.push('Trung tâm thông báo hợp nhất sẽ nối luồng SSE ở đợt tiếp theo.');
}

async function confirmLogout() {
  askLogout.value = false;
  await auth.logout();
  router.replace('/login');
}

onMounted(async () => {
  if (auth.previewMode || !auth.isAuthenticated) {
    if (auth.previewMode) {
      badges.value = { timeoff: 2, tasks: 3, requests: 1 };
    }
    return;
  }
  try {
    const [toCnt, tCnt, rCnt] = await Promise.allSettled([
      api.get('/api/timeoff/requests/counts'),
      api.get('/api/tasks/counts'),
      api.get('/api/requests/counts')
    ]);
    badges.value = {
      timeoff: toCnt.status === 'fulfilled' ? toCnt.value?.approve || 0 : 0,
      tasks: tCnt.status === 'fulfilled' ? tCnt.value?.mine || 0 : 0,
      requests: rCnt.status === 'fulfilled' ? rCnt.value?.todo || 0 : 0
    };
  } catch {
    // Im lặng khi backend chưa bật đủ module
  }
});
</script>

<style scoped>
.app-shell {
  display: flex;
  min-height: 100vh;
}
.sidebar {
  width: 244px;
  flex-shrink: 0;
  background: linear-gradient(180deg, var(--brand), var(--brand-2));
  color: var(--brand-muted);
  display: flex;
  flex-direction: column;
  position: sticky;
  top: 0;
  height: 100vh;
}
.brand {
  display: flex;
  gap: 11px;
  align-items: center;
  padding: 16px 18px;
  color: #ffffff;
}
.brand .logo {
  width: 36px;
  height: 36px;
  border-radius: 10px;
  background: var(--accent);
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}
.brand-txt b {
  font-size: 15px;
  font-weight: 700;
  display: block;
}
.brand-txt small {
  color: var(--brand-faint);
  font-size: 11px;
}
.side-foot {
  padding: 12px 16px;
  font-size: 11px;
  color: #5b6880;
  border-top: 1px solid rgba(255, 255, 255, 0.06);
}
.side-foot b {
  color: #8fa0bb;
}
.app-content {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
}
.topbar {
  height: 60px;
  flex-shrink: 0;
  background: rgba(255, 255, 255, 0.92);
  backdrop-filter: blur(8px);
  border-bottom: 1px solid var(--border);
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 0 22px;
  position: sticky;
  top: 0;
  z-index: 20;
}
.tb-title {
  font-size: 17px;
  font-weight: 700;
}
.tb-sub {
  font-size: 12px;
  color: var(--ink-faint);
}
.tb-right {
  margin-left: auto;
  display: flex;
  align-items: center;
  gap: 10px;
}
.legacy-link {
  font-size: 12.5px;
  font-weight: 600;
  color: var(--accent);
  padding: 5px 10px;
  border-radius: var(--r-sm);
  border: 1px solid var(--border);
  background: var(--surface-2);
}
.legacy-link:hover {
  border-color: var(--accent);
}
.icon-btn {
  width: 38px;
  height: 38px;
  border-radius: 10px;
  border: 1px solid transparent;
  background: transparent;
  color: var(--ink-soft);
  display: grid;
  place-items: center;
  cursor: pointer;
}
.icon-btn:hover {
  background: var(--surface-3);
}
.user-chip {
  display: flex;
  align-items: center;
  gap: 8px;
}
.avatar {
  width: 34px;
  height: 34px;
  border-radius: var(--r-pill);
  background: var(--accent);
  color: #ffffff;
  display: flex;
  align-items: center;
  justify-content: center;
  font-weight: 700;
  font-size: 13px;
}
.user-name {
  font-size: 13px;
  font-weight: 600;
  line-height: 1.2;
}
.user-role {
  font-size: 11px;
  color: var(--ink-faint);
}
.preview-banner {
  background: var(--warn-soft);
  border-bottom: 1px solid var(--warn);
  color: var(--ink);
  padding: 8px 22px;
  font-size: 12.5px;
}
.main-area {
  padding: 22px;
  width: 100%;
  max-width: 1240px;
  margin: 0 auto;
}

@media (max-width: 860px) {
  .app-shell {
    flex-direction: column;
  }
  .sidebar {
    width: 100%;
    height: auto;
    position: static;
  }
  .side-foot,
  .brand-txt,
  .user-meta,
  .legacy-link {
    display: none;
  }
  .topbar {
    padding: 0 14px;
  }
  .icon-btn {
    min-width: 44px;
    min-height: 44px;
  }
  .main-area {
    padding: 16px;
  }
}
</style>
