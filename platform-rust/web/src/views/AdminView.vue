<template>
  <PageHeader title="Quản trị hệ thống" subtitle="Tài khoản, cơ cấu tổ chức, phân quyền, cấu hình và giám sát" />

  <StateView v-if="!tabs.length" state="forbidden" />
  <template v-else>
    <SubNav :model-value="tab" :tabs="tabs" aria-label="Phân mục quản trị" @update:model-value="switchTab" />
    <component :is="current.comp" :key="tab" v-bind="current.props || {}" />
  </template>
</template>

<script setup>
import { computed } from 'vue';
import PageHeader from '@/components/ui/PageHeader.vue';
import SubNav from '@/components/ui/SubNav.vue';
import StateView from '@/components/shared/StateView.vue';
import UsersTab from './admin/UsersTab.vue';
import OrgTab from './admin/OrgTab.vue';
import RolesTab from './admin/RolesTab.vue';
import GroupsTab from './admin/GroupsTab.vue';
import ApiTab from './admin/ApiTab.vue';
import WebhooksTab from './admin/WebhooksTab.vue';
import SettingsTab from './admin/SettingsTab.vue';
import MailTab from './admin/MailTab.vue';
import HolidaysTab from './admin/HolidaysTab.vue';
import BackupsTab from './admin/BackupsTab.vue';
import HandoverTab from './admin/HandoverTab.vue';
import UsageTab from './admin/UsageTab.vue';
import LogsTab from './admin/LogsTab.vue';
import SecurityLogTab from './admin/SecurityLogTab.vue';
import InvitesTab from './admin/InvitesTab.vue';
import SessionsTab from './admin/SessionsTab.vue';
import { useAuthStore } from '@/stores/auth';
import { useUrlQuery } from '@/composables/useUrlQuery';
import './admin/admin.css';

const auth = useAuthStore();
const { route, router, getParam } = useUrlQuery();

// Ẩn/hiện theo perm do máy chủ cấp; mỗi API vẫn được máy chủ kiểm lại.
const ALL = [
  { key: 'users', label: 'Tài khoản', perms: ['admin.users.view'], comp: UsersTab },
  { key: 'org', label: 'Phòng ban & chức danh', perms: ['admin.users.view', 'admin.departments.manage'], comp: OrgTab },
  { key: 'roles', label: 'Vai trò & quyền', perms: ['admin.users.view'], comp: RolesTab },
  { key: 'groups', label: 'Nhóm người dùng', perms: ['admin.users.view', 'admin.groups.manage'], comp: GroupsTab },
  { key: 'api', label: 'Mã API', perms: ['admin.api.manage'], comp: ApiTab },
  { key: 'webhooks', label: 'Webhook', perms: ['admin.api.manage'], comp: WebhooksTab },
  { key: 'settings', label: 'Cấu hình', perms: ['admin.users.view', 'admin.settings.manage'], comp: SettingsTab },
  { key: 'mail', label: 'Email', perms: ['admin.settings.manage'], comp: MailTab },
  { key: 'holidays', label: 'Ngày lễ', perms: ['admin.users.view', 'admin.settings.manage'], comp: HolidaysTab },
  { key: 'backups', label: 'Sao lưu', perms: ['admin.backup.manage'], comp: BackupsTab },
  { key: 'handover', label: 'Bàn giao', perms: ['admin.handover.manage'], comp: HandoverTab },
  { key: 'usage', label: 'Sử dụng', perms: ['admin.usage.view'], comp: UsageTab },
  { key: 'audit', label: 'Nhật ký', perms: ['admin.audit.view'], comp: LogsTab, props: { kind: 'audit' } },
  { key: 'invites', label: 'Mời khách', perms: ['admin.users.manage'], comp: InvitesTab },
  { key: 'security', label: 'Thao tác nhạy cảm', perms: ['admin.audit.view'], comp: SecurityLogTab },
  { key: 'logins', label: 'Đăng nhập', perms: ['admin.audit.view', 'admin.users.manage'], comp: LogsTab, props: { kind: 'logins' } },
  { key: 'sessions', label: 'Phiên', perms: ['admin.users.manage'], comp: SessionsTab }
];

const tabs = computed(() => ALL.filter((t) => t.perms.some((p) => auth.hasPerm(p))));
const tab = computed(() => tabs.value.find((t) => t.key === getParam('tab'))?.key || tabs.value[0]?.key || '');
const current = computed(() => tabs.value.find((t) => t.key === tab.value));

function switchTab(key) {
  const query = key === tabs.value[0]?.key ? {} : { tab: key };
  router.replace({ path: route.path, query });
}
</script>
