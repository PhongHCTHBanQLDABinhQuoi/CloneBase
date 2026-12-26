<template>
  <div class="adm-bar">
    <span class="faint">{{ rows.length }} phiên đang mở</span>
  </div>
  <StateView :state="list.state === 'ready' && !rows.length ? 'empty' : list.state" :message="list.message" icon="shield" @retry="list.load">
    <DataTable :columns="cols" :rows="rows" :clickable="false" :scroll-x="900">
      <template #cell-full_name="{ row }"><b>{{ row.full_name }}</b> <StatusChip v-if="row.current" tone="info">Phiên hiện tại</StatusChip><div class="faint">@{{ row.username }}</div></template>
      <template #cell-expires_at="{ row }">{{ fmtDateTime(row.expires_at) }}</template>
      <template #cell-created_at="{ row }">{{ fmtDateTime(row.created_at) }}</template>
      <template #cell-last_seen_at="{ row }">{{ fmtDateTime(row.last_seen_at) }}</template>
      <template #cell-_actions="{ row }">
        <BaseButton v-if="!row.current" size="sm" variant="danger" @click="revoke(row)">Thu hồi</BaseButton>
      </template>
    </DataTable>
  </StateView>
  <ConfirmModal v-bind="confirm.state" @close="confirm.close" @confirm="confirm.confirm" />
</template>

<script setup>
import { computed, onMounted } from 'vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import DataTable from '@/components/ui/DataTable.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import StateView from '@/components/shared/StateView.vue';
import ConfirmModal from '@/components/shared/ConfirmModal.vue';
import { adminApi } from '@/api/admin';
import { fmtDateTime } from '@/utils/format';
import { listOf, useAction, useConfirm, useLoader } from './shared';

const list = useLoader(async () => listOf(await adminApi.sessions()));
const rows = computed(() => list.data || []);
const cols = [
  { key: 'full_name', label: 'Người dùng', width: 180 },
  { key: 'ip', label: 'IP', width: 120 },
  { key: 'user_agent', label: 'Thiết bị', minWidth: 200, ellipsis: true },
  { key: 'created_at', label: 'Đăng nhập', width: 140 },
  { key: 'last_seen_at', label: 'Hoạt động cuối', width: 140 },
  { key: 'expires_at', label: 'Hết hạn', width: 140 },
  { key: '_actions', label: '', width: 110 }
];
const { run } = useAction();
const confirm = useConfirm();
function revoke(s) {
  confirm.ask({
    title: 'Thu hồi phiên đăng nhập',
    message: `Đăng xuất phiên của @${s.username} (IP ${s.ip || 'không rõ'})?`,
    okText: 'Thu hồi',
    action: async () => {
      const ok = await run(() => adminApi.revokeSession(s.id), 'Đã thu hồi phiên');
      if (ok) list.load();
      return ok;
    }
  });
}
onMounted(list.load);
</script>
