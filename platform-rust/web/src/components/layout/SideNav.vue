<template>
  <nav class="sidenav" aria-label="Điều hướng phân hệ">
    <div v-for="group in groups" :key="group.title" class="nav-group">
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
          @click="(e) => { navigate(e); $emit('navigate'); }"
        >
          <span class="nav-ic">
            <AppIcon :name="item.icon" :size="17" />
          </span>
          <span class="nav-label">{{ item.label }}</span>
          <span v-if="item.badge" class="nav-badge tabular">{{ item.badge }}</span>
        </a>
      </RouterLink>
    </div>
  </nav>
</template>

<script setup>
import { computed } from 'vue';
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

function linkTarget(path) {
  return auth.previewMode ? { path, query: { preview: 'sample' } } : path;
}

const groups = computed(() => [
  {
    title: 'Cốt lõi',
    items: [
      { to: '/news', label: 'Bảng tin', icon: 'newspaper' },
      { to: '/tasks', label: 'Công việc', icon: 'tasks', badge: props.badges.tasks || 0 },
      { to: '/requests', label: 'Đề xuất', icon: 'send', badge: props.badges.requests || 0 },
      { to: '/dashboard', label: 'Bảng điều hành', icon: 'chart' }
    ]
  },
  {
    title: 'Nhân sự',
    items: [
      { to: '/hrm', label: 'Hồ sơ nhân sự', icon: 'users' },
      { to: '/timeoff', label: 'Nghỉ phép', icon: 'calendar', badge: props.badges.timeoff || 0 },
      { to: '/attendance', label: 'Chấm công', icon: 'clock' },
      { to: '/onboarding', label: 'Hội nhập', icon: 'box' },
      { to: '/training', label: 'Đào tạo', icon: 'book' },
      { to: '/kpi', label: 'KPI', icon: 'target' }
    ]
  },
  {
    title: 'Văn phòng',
    items: [
      { to: '/docs', label: 'Văn thư', icon: 'file' },
      { to: '/drive', label: 'Tệp', icon: 'folder' },
      { to: '/chat', label: 'Tin nhắn', icon: 'comment' },
      { to: '/workflow', label: 'Quy trình', icon: 'workflow' },
      { to: '/automation', label: 'Tự động hóa', icon: 'zap' },
      { to: '/portal', label: 'Cổng thông tin', icon: 'grid' }
    ]
  }
]);
</script>

<style scoped>
.sidenav {
  padding: 6px 12px 16px;
  display: flex;
  flex-direction: column;
  gap: 2px;
  flex: 1;
  overflow-y: auto;
}
.nav-group {
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.nav-group-label {
  font-size: 10.5px;
  text-transform: uppercase;
  letter-spacing: 0.08em;
  color: #64748b;
  padding: 14px 10px 5px;
  font-weight: 700;
}
.nav-link {
  position: relative;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 10px;
  min-height: 36px;
  border-radius: var(--r-sm);
  color: var(--brand-muted);
  font-size: 13.5px;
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
  background: rgba(3, 105, 161, 0.24);
  color: #ffffff;
  font-weight: 600;
}
.nav-link.active::before {
  content: '';
  position: absolute;
  left: 0;
  top: 7px;
  bottom: 7px;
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
  height: 19px;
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
@media (max-width: 1023px) {
  .nav-link {
    min-height: 44px;
    font-size: 14px;
  }
}
</style>
