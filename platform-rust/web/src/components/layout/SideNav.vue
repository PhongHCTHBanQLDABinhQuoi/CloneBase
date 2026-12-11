<template>
  <nav class="sidenav" aria-label="Điều hướng phân hệ">
    <div v-for="group in groups" :key="group.title" class="nav-group">
      <div class="nav-group-label">{{ group.title }}</div>
      <RouterLink
        v-for="item in group.items"
        :key="item.to"
        :to="item.to"
        custom
        v-slot="{ href, navigate, isActive }"
      >
        <a :href="href" :class="['nav-link', { active: isActive }]" @click="navigate">
          <AppIcon :name="item.icon" :size="18" />
          <span class="nav-label">{{ item.label }}</span>
          <span v-if="item.badge" class="nav-badge">{{ item.badge }}</span>
        </a>
      </RouterLink>
    </div>
  </nav>
</template>

<script setup>
import { computed } from 'vue';
import { RouterLink } from 'vue-router';
import AppIcon from '@/components/ui/AppIcon.vue';

const props = defineProps({
  badges: {
    type: Object,
    default: () => ({})
  }
});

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
  padding: 8px 10px;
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
  letter-spacing: 0.07em;
  color: #5b6880;
  padding: 14px 12px 4px;
  font-weight: 600;
}
.nav-link {
  display: flex;
  align-items: center;
  gap: 11px;
  padding: 9px 12px;
  border-radius: 9px;
  color: var(--brand-muted);
  font-size: 13.5px;
  font-weight: 500;
  transition: background 0.14s, color 0.14s;
}
.nav-link:hover {
  background: rgba(255, 255, 255, 0.08);
  color: #ffffff;
}
.nav-link.active {
  background: rgba(3, 105, 161, 0.95);
  color: #ffffff;
  box-shadow: 0 2px 10px rgba(3, 105, 161, 0.4);
}
.nav-badge {
  margin-left: auto;
  min-width: 19px;
  height: 19px;
  padding: 0 5px;
  border-radius: var(--r-pill);
  background: var(--danger);
  color: #ffffff;
  font-size: 11px;
  font-weight: 700;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}
.nav-link.active .nav-badge {
  background: #ffffff;
  color: var(--accent-strong);
}

@media (max-width: 860px) {
  .sidenav {
    flex-direction: row;
    padding: 8px;
    gap: 6px;
    overflow-x: auto;
    overflow-y: hidden;
  }
  .nav-group {
    flex-direction: row;
    align-items: center;
    gap: 4px;
  }
  .nav-group-label {
    display: none;
  }
  .nav-link {
    white-space: nowrap;
    min-height: 44px;
  }
}
</style>
