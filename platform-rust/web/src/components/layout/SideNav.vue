<template>
  <div class="sidenav-wrap">
    <div class="nav-filter">
      <AppIcon name="search" :size="14" />
      <input
        v-model.trim="query"
        type="search"
        placeholder="Tìm nhanh phân hệ..."
        aria-label="Tìm nhanh phân hệ"
        class="nav-filter-input"
      />
    </div>

    <nav class="sidenav" aria-label="Điều hướng phân hệ">
      <div v-for="group in filteredGroups" :key="group.title" class="nav-group">
        <div class="nav-group-label">{{ group.title }}</div>
        <RouterLink
          v-for="item in group.items"
          :key="item.to"
          :to="linkTarget(item.to)"
          custom
          v-slot="{ href, navigate, isActive }"
        >
          <a
            :href="href"
            :class="['nav-link', { active: isActive }]"
            :title="item.label"
            @click="(e) => { navigate(e); $emit('navigate'); }"
          >
            <span class="nav-ic">
              <AppIcon :name="item.icon" :size="16" />
            </span>
            <span class="nav-label">{{ item.label }}</span>
            <span v-if="item.badge" class="nav-badge tabular" :title="`${item.badge} mục cần xem`">{{ item.badge > 99 ? '99+' : item.badge }}</span>
          </a>
        </RouterLink>
      </div>
      <div v-if="!filteredGroups.length" class="nav-empty">
        Không thấy phân hệ phù hợp
      </div>
    </nav>
  </div>
</template>

<script setup>
import { computed, ref } from 'vue';
import { RouterLink } from 'vue-router';
import { useAuthStore } from '@/stores/auth';
import AppIcon from '@/components/ui/AppIcon.vue';

const props = defineProps({
  badges: {
    type: Object,
    default: () => ({})
  }
});

defineEmits(['navigate']);

const auth = useAuthStore();
const query = ref('');

function linkTarget(path) {
  return auth.previewMode ? { path, query: { preview: 'sample' } } : path;
}

/**
 * Cờ quyền của máy chủ cho từng mục menu, lấy đúng mã quyền mà bản Node gán cho mục đó
 * (`nav[].perm` trong server/modules/<phân hệ>/index.js). Mục không có trong bảng này là mục
 * bản Node cũng không chặn ở menu.
 *
 * Lưu ý: `GET /api/auth/me` của cổng Rust KHÔNG trả danh sách phân hệ được dùng (`nav`) như bản
 * Node, nên menu không thể dựng từ dữ liệu máy chủ; ở đây chỉ LỌC theo `perms` máy chủ trả về.
 * Xem platform-rust/docs/giao-dien/THIEU-API.md — mục “thanh bên (SideNav)”.
 */
const NAV_PERM = {
  '/esign': ['esign.use'],
  '/training': ['training.view'],
  '/gpmb': ['gpmb.view'],
  '/ipm': ['ipm.view'],
  '/automation': ['automation.manage'],
  // Trang Quản trị gộp nhiều thẻ, mỗi thẻ một quyền riêng (xem danh sách `ALL` trong
  // src/views/AdminView.vue): còn một quyền là còn vào được, nên liệt kê đủ.
  '/admin': [
    'admin.users.view', 'admin.users.manage', 'admin.departments.manage', 'admin.settings.manage', 'admin.groups.manage',
    'admin.api.manage', 'admin.backup.manage', 'admin.handover.manage', 'admin.usage.view', 'admin.audit.view'
  ]
};

/** Chỉ đọc cờ máy chủ trả về, không tự suy diễn quyền ở trình duyệt. */
function allowed(path) {
  const perms = NAV_PERM[path];
  if (!perms) return true;
  return !!auth.user?.is_admin || perms.some((p) => auth.hasPerm(p));
}

const allGroups = computed(() => {
  return [
    {
      title: 'Cốt lõi',
      items: [
        { to: '/home', label: 'Trang chủ', icon: 'home' },
        { to: '/notifications', label: 'Thông báo', icon: 'bell' },
        { to: '/news', label: 'Bảng tin', icon: 'newspaper' },
        { to: '/tasks', label: 'Công việc', icon: 'tasks', badge: props.badges.tasks || 0 },
        { to: '/requests', label: 'Đề xuất', icon: 'send', badge: props.badges.requests || 0 },
        { to: '/dashboard', label: 'Bảng điều hành', icon: 'chart' },
        { to: '/portal', label: 'Cổng thông tin', icon: 'grid' }
      ]
    },
    {
      title: 'Nhân sự',
      items: [
        { to: '/hrm', label: 'Hồ sơ nhân sự', icon: 'users' },
        { to: '/timeoff', label: 'Nghỉ phép', icon: 'calendar', badge: props.badges.timeoff || 0 },
        { to: '/attendance', label: 'Chấm công', icon: 'clock' },
        { to: '/onboarding', label: 'Hội nhập', icon: 'userCheck' },
        { to: '/training', label: 'Đào tạo', icon: 'book' },
        { to: '/recruit', label: 'Tuyển dụng', icon: 'briefcase' },
        { to: '/kpi', label: 'KPI', icon: 'target' },
        { to: '/payroll', label: 'Tiền lương', icon: 'banknote' }
      ]
    },
    {
      title: 'Văn phòng & Điều hành',
      items: [
        { to: '/docs', label: 'Văn thư', icon: 'file' },
        { to: '/drive', label: 'Kho tệp', icon: 'folder' },
        { to: '/esign', label: 'Ký số', icon: 'pen' },
        { to: '/chat', label: 'Tin nhắn', icon: 'comment', badge: props.badges.chat || 0 },
        { to: '/meetings', label: 'Cuộc họp', icon: 'video' },
        { to: '/booking', label: 'Đặt phòng & xe', icon: 'pin' },
        { to: '/goals', label: 'Mục tiêu OKR', icon: 'flag' },
        { to: '/assets', label: 'Tài sản', icon: 'box' },
        { to: '/tables', label: 'Bảng dữ liệu', icon: 'table' },
        { to: '/delegation', label: 'Ủy quyền', icon: 'key' }
      ]
    },
    {
      title: 'Nghiệp vụ & Tự động',
      items: [
        { to: '/workflow', label: 'Quy trình', icon: 'workflow' },
        { to: '/automation', label: 'Tự động hóa', icon: 'zap' },
        { to: '/citizen', label: 'Tiếp công dân', icon: 'landmark' },
        { to: '/gpmb', label: 'Giải phóng mặt bằng', icon: 'hardhat' },
        { to: '/ipm', label: 'Dự án đầu tư', icon: 'kanban' },
        { to: '/admin', label: 'Quản trị', icon: 'settings' },
        { to: '/profile', label: 'Hồ sơ cá nhân', icon: 'user' }
      ]
    }
  ];
});

// Bỏ mục mà máy chủ đã nói là không được dùng: trước đây menu hiện đủ rồi bấm vào mới nhận 403.
const groups = computed(() =>
  allGroups.value
    .map((g) => ({ title: g.title, items: g.items.filter((i) => allowed(i.to)) }))
    .filter((g) => g.items.length > 0)
);

function normText(s) {
  return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase();
}

const filteredGroups = computed(() => {
  const q = normText(query.value);
  if (!q) return groups.value;
  return groups.value
    .map((g) => ({
      title: g.title,
      items: g.items.filter((i) => normText(i.label).includes(q) || normText(i.to).includes(q))
    }))
    .filter((g) => g.items.length > 0);
});
</script>

<style scoped>
.sidenav-wrap {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-height: 0;
}
.nav-filter {
  position: relative;
  margin: 10px 12px 4px;
  color: #94a3b8;
}
.nav-filter :deep(.n-icon) {
  position: absolute;
  left: 10px;
  top: 50%;
  transform: translateY(-50%);
  pointer-events: none;
}
.nav-filter-input {
  width: 100%;
  height: 32px;
  padding: 0 10px 0 30px;
  border-radius: 7px;
  border: 1px solid rgba(255, 255, 255, 0.1);
  background: rgba(255, 255, 255, 0.05);
  color: #f8fafc;
  font-size: 12.5px;
  transition: border-color var(--t-fast), background var(--t-fast);
}
.nav-filter-input::placeholder {
  color: #94a3b8;
}
.nav-filter-input:focus {
  border-color: #38bdf8;
  background: rgba(255, 255, 255, 0.09);
}
.nav-filter-input:focus-visible {
  outline: 2px solid #38bdf8;
  outline-offset: 1px;
}

.sidenav {
  padding: 4px 12px 16px;
  display: flex;
  flex-direction: column;
  gap: 2px;
  flex: 1;
  overflow-y: auto;
}
.nav-group {
  display: flex;
  flex-direction: column;
  gap: 1px;
}
.nav-group-label {
  font-size: 10px;
  text-transform: uppercase;
  letter-spacing: 0.08em;
  color: #94a3b8;
  padding: 12px 10px 4px;
  font-weight: 700;
}
.nav-link {
  position: relative;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 7px 10px;
  min-height: 34px;
  border-radius: var(--r-sm);
  color: var(--brand-muted);
  font-size: 13px;
  font-weight: 500;
  transition: background var(--t-fast), color var(--t-fast);
}
.nav-ic {
  display: grid;
  place-items: center;
  color: #94a3b8;
  transition: color var(--t-fast);
}
.nav-link:hover {
  background: rgba(255, 255, 255, 0.06);
  color: #ffffff;
}
.nav-link:hover .nav-ic {
  color: #e2e8f0;
}
.nav-link.active {
  background: rgba(3, 105, 161, 0.26);
  color: #ffffff;
  font-weight: 600;
}
.nav-link.active::before {
  content: '';
  position: absolute;
  left: 0;
  top: 6px;
  bottom: 6px;
  width: 3px;
  border-radius: 0 3px 3px 0;
  background: #38bdf8;
}
.nav-link.active .nav-ic {
  color: #38bdf8;
}
.nav-label {
  flex: 1;
  min-width: 0;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.nav-badge {
  min-width: 20px;
  height: 18px;
  padding: 0 6px;
  border-radius: var(--r-pill);
  background: rgba(56, 189, 248, 0.18);
  color: #bae6fd;
  border: 1px solid rgba(56, 189, 248, 0.28);
  font-size: 11px;
  font-weight: 700;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}
.nav-empty {
  padding: 18px 10px;
  font-size: 12.5px;
  color: #94a3b8;
  text-align: center;
}
@media (max-width: 1023px) {
  .nav-link {
    min-height: 44px;
    font-size: 14px;
  }
  .nav-filter-input {
    height: 40px;
  }
}
</style>
