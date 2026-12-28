<template>
  <div class="app-shell">
    <ShortcutPalette />
    <a href="#main-content" class="skip-link">Bỏ qua tới nội dung chính</a>
    <!-- Sidebar cố định trên desktop >= 1024px -->
    <aside :class="['sidebar', { collapsed }]">
      <div class="brand">
        <span class="logo">
          <img v-if="meta.logoUrl" :src="meta.logoUrl" alt="" class="logo-img" />
          <AppIcon v-else name="building" :size="19" />
        </span>
        <div class="brand-txt">
          <b>{{ meta.appName }}</b>
          <small>{{ meta.orgShort }}</small>
        </div>
      </div>
      <SideNav :badges="badges" />
      <div class="side-foot">
        <button type="button" class="collapse-btn" :aria-pressed="collapsed" :title="collapsed ? 'Mở rộng thanh bên' : 'Thu gọn thanh bên'" @click="toggleCollapsed">
          <AppIcon name="menu" :size="15" />
          <span class="collapse-txt">Thu gọn</span>
        </button>
        <div class="foot-row">
          <AppIcon name="shield" :size="14" />
          <span>Rust · Axum · RBAC 2 lớp</span>
        </div>
      </div>
    </aside>

    <!-- Ngăn điều hướng trên tablet/mobile < 1024px -->
    <NDrawer
      v-model:show="mobileNavOpen"
      placement="left"
      :width="276"
      :style="{ maxWidth: '86vw' }"
    >
      <NDrawerContent :body-content-style="{ padding: 0, height: '100%' }">
        <div class="drawer-nav-wrap">
          <div class="brand drawer-brand">
            <span class="logo">
              <img v-if="meta.logoUrl" :src="meta.logoUrl" alt="" class="logo-img" />
              <AppIcon v-else name="building" :size="19" />
            </span>
            <div class="brand-txt">
              <b>{{ meta.appName }}</b>
              <small>{{ meta.orgShort }}</small>
            </div>
            <button
              type="button"
              class="drawer-close"
              aria-label="Đóng thanh điều hướng"
              @click="mobileNavOpen = false"
            >
              <AppIcon name="x" :size="18" />
            </button>
          </div>
          <SideNav :badges="badges" @navigate="mobileNavOpen = false" />
        </div>
      </NDrawerContent>
    </NDrawer>

    <div class="app-content">
      <header class="topbar">
        <div class="tb-left">
          <button
            type="button"
            class="mobile-menu-btn"
            aria-label="Mở danh mục phân hệ"
            @click="mobileNavOpen = true"
          >
            <AppIcon name="menu" :size="20" />
          </button>
          <div class="tt">
            <div class="tb-title">{{ currentTitle }}</div>
            <div class="tb-sub">{{ currentSub }}</div>
          </div>
        </div>

        <div class="tb-right">
          <GlobalSearch />
          <CommandPalette />

          <a class="legacy-link" href="/app" title="Mở giao diện HTML cũ (/app)">
            <span>Bản /app</span>
            <AppIcon name="external" :size="13" />
          </a>

          <button
            type="button"
            class="icon-btn"
            :aria-label="themeStore.isDark ? 'Chuyển sang giao diện Sáng' : 'Chuyển sang giao diện Tối'"
            :title="themeStore.isDark ? 'Chế độ Sáng' : 'Chế độ Tối'"
            @click="themeStore.toggle()"
          >
            <AppIcon :name="themeStore.isDark ? 'sun' : 'moon'" :size="18" />
          </button>

          <span v-if="liveState" :class="['live', liveState]" role="status" :title="LIVE[liveState]">
            <i aria-hidden="true" /><span class="live-txt">{{ LIVE[liveState] }}</span>
          </span>

          <NotificationBell />

          <NDropdown :options="userMenuOptions" trigger="click" @select="onUserMenu">
            <button type="button" class="user-chip" aria-label="Menu tài khoản">
              <UserAvatar :name="displayName" :url="self?.avatar_url" :color="self?.avatar_color" :size="28" />
              <div class="user-meta">
                <div class="user-name">{{ displayName }}</div>
                <div class="user-role">{{ roleLabel }}<span v-if="self?.account_type === 'guest' || auth.user?.is_guest" class="guest-tag">Khách<template v-if="auth.user?.expires_at"> đến {{ fmtDate(auth.user.expires_at) }}</template></span></div>
              </div>
              <AppIcon name="chevronDown" :size="14" class="user-caret" />
            </button>
          </NDropdown>
        </div>
      </header>

      <div v-if="auth.previewMode" class="preview-banner">
        <AppIcon name="alert" :size="15" />
        <span>
          <strong>Chế độ xem mẫu phi-PII:</strong> Đang hiển thị dữ liệu giả lập qua <code>?preview=sample</code> (không kết nối dữ liệu vận hành).
        </span>
      </div>

      <main id="main-content" class="main-area" tabindex="-1">
        <slot />
      </main>
    </div>

    <BaseModal :open="askLogout" title="Đăng xuất khỏi hệ thống" width="420px" @close="askLogout = false">
      <p style="margin: 0; color: var(--ink-soft)">Bạn có muốn kết thúc phiên làm việc hiện tại?</p>
      <template #footer>
        <BaseButton variant="ghost" @click="askLogout = false">Ở lại</BaseButton>
        <BaseButton variant="danger" @click="confirmLogout">Đăng xuất</BaseButton>
      </template>
    </BaseModal>
    <FloatingChat :unread="badges.chat" />
  </div>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { NDrawer, NDrawerContent, NDropdown } from 'naive-ui';
import { useAuthStore } from '@/stores/auth';
import { useDirectoryStore } from '@/stores/directory';
import { useThemeStore } from '@/stores/theme';
import { useToastStore } from '@/stores/toast';
import { api } from '@/api/client';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import SideNav from './SideNav.vue';
// Hai bảng khác nhau: CommandPalette = tìm nhanh toàn hệ thống (Ctrl+K);
// ShortcutPalette = bảng lệnh điều hướng + phím tắt (Ctrl+Shift+K, phím “?”).
import CommandPalette from './CommandPalette.vue';
import ShortcutPalette from './ShortcutPalette.vue';
import GlobalSearch from './GlobalSearch.vue';
import NotificationBell from './NotificationBell.vue';
import UserAvatar from '@/components/ui/UserAvatar.vue';
import { useMetaStore } from '@/stores/meta';
import { fmtDate } from '@/utils/format';
import FloatingChat from '@/views/chat/FloatingChat.vue';

const route = useRoute();
const router = useRouter();
const auth = useAuthStore();
const dir = useDirectoryStore();
const themeStore = useThemeStore();
const toast = useToastStore();
const meta = useMetaStore();

const askLogout = ref(false);
const mobileNavOpen = ref(false);
const badges = ref({ timeoff: 0, tasks: 0, requests: 0, chat: 0 });
let eventSource = null;
let retryTimer = null;
// Trạng thái luồng thời gian thực; rỗng = chưa mở luồng (chưa đăng nhập, chế độ xem mẫu).
const liveState = ref('');
const LIVE = { connecting: 'Đang kết nối', open: 'Trực tuyến', lost: 'Mất kết nối, đang thử lại' };
let unreadTimer = null;
let unreadAt = 0;

const currentTitle = computed(() => route.meta?.title || 'Không gian làm việc');
const currentSub = computed(() => route.meta?.subtitle || 'Ban QLDA ĐTXD phường Bình Quới');

const displayName = computed(() => auth.user?.full_name || auth.user?.username || 'Người dùng');
const roleLabel = computed(() => (auth.user?.is_admin ? 'Quản trị hệ thống' : auth.user?.title || 'Cán bộ'));
// Bản ghi danh bạ của chính mình: ảnh đại diện, loại tài khoản (máy chủ trả).
const self = computed(() => dir.user(auth.user?.id));

const COLLAPSE_KEY = 'qtdh.sidebar.collapsed';
const collapsed = ref(readCollapsed());
function readCollapsed() {
  try { return localStorage.getItem(COLLAPSE_KEY) === '1'; } catch { return false; }
}
function toggleCollapsed() {
  collapsed.value = !collapsed.value;
  try { localStorage.setItem(COLLAPSE_KEY, collapsed.value ? '1' : ''); } catch { /* không lưu được thì thôi */ }
}

const userMenuOptions = computed(() => [
  { label: 'Trang chủ tổng hợp', key: 'home' },
  ...(self.value?.account_type === 'guest' ? [] : [
    { label: 'Cổng nhân viên', key: 'portal' },
    { label: 'Lịch của tôi', key: 'calendar' }
  ]),
  { label: 'Hồ sơ cá nhân', key: 'profile' },
  { label: 'Bảo mật & đổi mật khẩu', key: 'security' },
  { label: 'Tất cả thông báo', key: 'notifications' },
  { type: 'divider', key: 'd1' },
  { label: 'Đăng xuất', key: 'logout' }
]);

function onUserMenu(key) {
  if (key === 'home') router.push('/home');
  else if (key === 'portal') router.push('/portal');
  else if (key === 'calendar') router.push('/portal?tab=calendar');
  else if (key === 'profile') router.push('/profile');
  else if (key === 'security') router.push('/profile?tab=security');
  else if (key === 'notifications') router.push('/notifications');
  else if (key === 'logout') askLogout.value = true;
}

async function confirmLogout() {
  askLogout.value = false;
  clearTimeout(retryTimer);
  liveState.value = '';
  if (eventSource) {
    eventSource.close();
    eventSource = null;
  }
  stopChatUnread();
  dir.reset();
  await auth.logout();
  router.replace('/login');
}

function connectEvents() {
  if (typeof EventSource === 'undefined' || auth.previewMode || !auth.isAuthenticated) return;
  if (eventSource) eventSource.close();
  try {
    eventSource = new EventSource('/api/events');
    const source = eventSource;
    liveState.value = 'connecting';
    source.onopen = () => { liveState.value = 'open'; };
    source.onerror = () => {
      liveState.value = 'lost';
      // Trình duyệt tự nối lại khi rớt mạng; chỉ khi bị đóng hẳn (máy chủ trả lỗi) mới phải mở lại.
      if (source.readyState === EventSource.CLOSED && source === eventSource) {
        clearTimeout(retryTimer);
        retryTimer = setTimeout(connectEvents, 10000);
      }
    };
    // Quản trị vừa phục hồi CSDL: dữ liệu đang hiển thị đã lệch, tải lại trang.
    eventSource.addEventListener('reload', () => {
      toast.push('Dữ liệu hệ thống vừa được phục hồi, đang tải lại…', 'info', 4000);
      setTimeout(() => window.location.reload(), 1500);
    });
    eventSource.addEventListener('notification', (e) => {
      try {
        const n = JSON.parse(e.data);
        if (n?.title) toast.push(n.title, 'info', 4500);
        window.dispatchEvent(new CustomEvent('qtdh:notification', { detail: n }));
      } catch { /* ignore */ }
    });
    eventSource.addEventListener('module', (e) => {
      try {
        const d = JSON.parse(e.data);
        if (d?.module) window.dispatchEvent(new CustomEvent(`qtdh:${d.module}`, { detail: d }));
        if (d?.module === 'chat') loadChatUnread();
      } catch { /* ignore */ }
    });
  } catch {
    // Im lặng khi môi trường chưa hỗ trợ SSE
  }
}

// Huy hiệu tin nhắn chưa đọc: `GET /api/chat/unread` -> { unread, conversations }.
// Gọi nhẹ nhàng: 60 giây/lần, dừng khi tab bị ẩn hoặc chưa đăng nhập, và chặn gọi dồn (<15 giây).
async function loadChatUnread(force = false) {
  if (auth.previewMode || !auth.isAuthenticated) return;
  if (typeof document !== 'undefined' && document.hidden) return;
  const now = Date.now();
  if (!force && now - unreadAt < 15000) return;
  unreadAt = now;
  try {
    const r = await api.get('/api/chat/unread');
    badges.value = { ...badges.value, chat: Number(r?.unread) || 0 };
  } catch {
    // Im lặng khi backend chưa bật phân hệ Tin nhắn
  }
}

function onVisibility() {
  if (!document.hidden) loadChatUnread();
}

function stopChatUnread() {
  if (unreadTimer) {
    clearInterval(unreadTimer);
    unreadTimer = null;
  }
  if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVisibility);
}

onMounted(async () => {
  meta.load();
  if (auth.previewMode || !auth.isAuthenticated) return;
  // Tải mới: sau khi phiên hết hạn, người đăng nhập lại có thể là tài khoản khác.
  dir.load(true);
  connectEvents();
  loadChatUnread(true);
  unreadTimer = setInterval(() => loadChatUnread(true), 60000);
  document.addEventListener('visibilitychange', onVisibility);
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

onBeforeUnmount(() => {
  clearTimeout(retryTimer);
  liveState.value = '';
  if (eventSource) {
    eventSource.close();
    eventSource = null;
  }
  stopChatUnread();
});
</script>

<style scoped>
.app-shell {
  display: flex;
  min-height: 100vh;
  background: var(--bg);
}
.sidebar {
  width: 252px;
  flex-shrink: 0;
  background: linear-gradient(180deg, var(--brand) 0%, var(--brand-2) 100%);
  border-right: 1px solid rgba(255, 255, 255, 0.06);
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
  padding: 16px 16px 14px;
  color: #ffffff;
  border-bottom: 1px solid rgba(255, 255, 255, 0.06);
}
.brand .logo {
  width: 36px;
  height: 36px;
  border-radius: 10px;
  background: #0369a1;
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.18);
  color: #ffffff;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}
.brand-txt {
  min-width: 0;
  flex: 1;
}
.brand-txt b {
  font-size: 14.5px;
  font-weight: 700;
  display: block;
  letter-spacing: -0.01em;
}
.brand-txt small {
  color: var(--brand-faint);
  font-size: 11px;
  display: block;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.side-foot {
  padding: 12px 16px;
  font-size: 11.5px;
  color: #94a3b8;
  border-top: 1px solid rgba(255, 255, 255, 0.06);
}
.foot-row {
  display: flex;
  align-items: center;
  gap: 8px;
}
.logo-img { width: 100%; height: 100%; object-fit: contain; border-radius: inherit; }
.collapse-btn {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  min-height: 32px;
  margin-bottom: 8px;
  border: 0;
  background: transparent;
  color: inherit;
  font-size: 12px;
  cursor: pointer;
}
.collapse-btn:hover { color: #fff; }
.sidebar.collapsed { width: 64px; }
.sidebar.collapsed .brand { justify-content: center; padding-left: 0; padding-right: 0; }
.sidebar.collapsed .brand-txt,
.sidebar.collapsed .foot-row,
.sidebar.collapsed .collapse-txt,
.sidebar.collapsed :deep(.nav-filter),
.sidebar.collapsed :deep(.nav-group-label),
.sidebar.collapsed :deep(.nav-label),
.sidebar.collapsed :deep(.nav-badge) { display: none; }
.sidebar.collapsed .collapse-btn,
.sidebar.collapsed :deep(.nav-link) { justify-content: center; }
.guest-tag { margin-left: 6px; padding: 0 6px; border-radius: var(--r-pill); background: var(--warn-soft); color: var(--warn); font-weight: 700; }
.app-content {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
}
.topbar {
  height: 60px;
  flex-shrink: 0;
  background: var(--topbar-bg);
  backdrop-filter: blur(8px);
  border-bottom: 1px solid var(--border);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 0 24px;
  position: sticky;
  top: 0;
  z-index: 20;
}
.tb-left {
  display: flex;
  align-items: center;
  gap: 12px;
  min-width: 0;
}
.mobile-menu-btn {
  display: none;
  width: 44px;
  height: 44px;
  border-radius: var(--r-sm);
  border: 1px solid var(--border);
  background: var(--surface);
  color: var(--ink);
  place-items: center;
  flex-shrink: 0;
}
.tt {
  min-width: 0;
}
.tb-title {
  font-size: 15.5px;
  font-weight: 700;
  color: var(--ink);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.tb-sub {
  font-size: 12px;
  color: var(--ink-faint);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.tb-right {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-shrink: 0;
}
.legacy-link {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 12.5px;
  font-weight: 600;
  color: var(--ink-soft);
  padding: 6px 11px;
  border-radius: var(--r-sm);
  border: 1px solid var(--border);
  background: var(--surface);
  transition: border-color var(--t-fast), color var(--t-fast), background var(--t-fast);
}
.legacy-link:hover {
  border-color: var(--accent);
  color: var(--accent-strong);
}
.icon-btn {
  width: 36px;
  height: 36px;
  border-radius: var(--r-sm);
  border: 1px solid var(--border);
  background: var(--surface);
  color: var(--ink-soft);
  display: grid;
  place-items: center;
  transition: background var(--t-fast), color var(--t-fast), border-color var(--t-fast);
}
.icon-btn:hover {
  background: var(--surface-3);
  color: var(--ink);
  border-color: var(--border-strong);
}
.user-chip {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 3px 9px 3px 4px;
  border-radius: var(--r-pill);
  border: 1px solid var(--border);
  background: var(--surface);
  text-align: left;
  transition: border-color var(--t-fast), background var(--t-fast);
}
.user-chip:hover {
  border-color: var(--accent);
  background: var(--surface-2);
}
.user-caret {
  color: var(--ink-faint);
}
.avatar {
  width: 28px;
  height: 28px;
  border-radius: var(--r-pill);
  background: var(--accent);
  color: #ffffff;
  display: flex;
  align-items: center;
  justify-content: center;
  font-weight: 700;
  font-size: 11.5px;
}
.user-name {
  font-size: 12.5px;
  font-weight: 600;
  line-height: 1.2;
  color: var(--ink);
}
.user-role {
  font-size: 11px;
  color: var(--ink-faint);
}
.preview-banner {
  background: var(--warn-soft);
  border-bottom: 1px solid var(--warn-border);
  color: var(--warn);
  padding: 9px 24px;
  font-size: 12.5px;
  display: flex;
  align-items: center;
  gap: 8px;
}
.main-area {
  padding: 24px 28px 36px;
  width: 100%;
  max-width: 1280px;
  margin: 0 auto;
}
.drawer-nav-wrap {
  display: flex;
  flex-direction: column;
  height: 100%;
  background: linear-gradient(180deg, var(--brand) 0%, var(--brand-2) 100%);
  color: var(--brand-muted);
}
.drawer-close {
  width: 40px;
  height: 40px;
  border-radius: var(--r-sm);
  border: 1px solid rgba(255, 255, 255, 0.12);
  background: transparent;
  color: #e2e8f0;
  display: grid;
  place-items: center;
}

@media (max-width: 1023px) {
  .sidebar {
    display: none;
  }
  .mobile-menu-btn {
    display: grid;
  }
  .topbar {
    padding: 0 14px;
  }
  .main-area {
    padding: 18px 16px 28px;
  }
  .preview-banner {
    padding: 9px 14px;
  }
}

@media (max-width: 768px) {
  .topbar {
    padding: 0 12px;
    gap: 8px;
  }
  .tb-left {
    flex: 1;
    min-width: 0;
    gap: 8px;
  }
  .tb-title {
    font-size: 14.5px;
  }
  .tb-right {
    gap: 6px;
  }
  .tb-sub,
  .user-meta,
  .legacy-link,
  .logout-lbl {
    display: none;
  }
  .user-chip {
    padding: 2px;
  }
  .mobile-menu-btn {
    width: 40px;
    height: 40px;
  }
  .icon-btn {
    width: 38px;
    height: 38px;
  }
}
.live { display: inline-flex; align-items: center; gap: 5px; font-size: 11.5px; color: var(--ink-faint); white-space: nowrap; }
.live i { width: 8px; height: 8px; border-radius: 50%; background: var(--ink-faint); }
.live.open i { background: var(--done, #2e7d32); }
.live.lost { color: var(--danger, #c62828); }
.live.lost i { background: var(--danger, #c62828); }
@media (max-width: 1279px) { .live-txt { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); } }
</style>
