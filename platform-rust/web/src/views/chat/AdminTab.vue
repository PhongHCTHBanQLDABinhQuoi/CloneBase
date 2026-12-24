<template>
  <div class="tiles">
    <StatTile label="Nhóm / kênh" :value="rows.length" icon="users" />
    <StatTile label="Kênh tự đồng bộ" :value="rows.filter((r) => r.auto_scope).length" icon="refresh" tone="info" />
    <StatTile label="Hội thoại cá nhân có tin" :value="directCount" icon="comment" tone="ok" />
  </div>
  <div class="info-banner">Quyền quản trị chỉ cho xem danh sách và quản lý thành viên, không xem nội dung tin nhắn.</div>
  <FilterBar v-model="q" placeholder="Tìm kênh, phòng ban, quản trị...">
    <BaseButton variant="secondary" size="sm" @click="load"><AppIcon name="refresh" :size="14" /><span>Tải lại</span></BaseButton>
  </FilterBar>
  <StateView :state="state" :message="error" icon="users" title="Chưa có nhóm / kênh" @retry="load">
    <DataTable :columns="columns" :rows="filtered" @row-click="(r) => (selected = r)">
      <template #cell-name="{ row }">
        <b>{{ row.name }}</b><div class="faint">{{ row.description }}</div>
      </template>
      <template #cell-auto_scope_label="{ row }">
        {{ row.auto_scope_label || 'Thủ công' }}<span v-if="row.department_name" class="faint"> · {{ row.department_name }}</span>
      </template>
      <template #cell-last_message_at="{ row }">{{ fmtDateTime(row.last_message_at) }}</template>
      <template #cell-_actions="{ row }">
        <BaseButton v-if="row.is_member" size="sm" variant="ghost" @click="$emit('open', row.id)">Mở</BaseButton>
        <BaseButton size="sm" variant="secondary" @click="selected = row">Thành viên</BaseButton>
      </template>
    </DataTable>
  </StateView>

  <DetailDrawer :open="!!selected" :title="selected?.name || ''" @close="selected = null">
    <InfoPanel v-if="selected" :key="selected.id" :conversation-id="selected.id" :me-id="meId" @changed="load" @gone="onGone" @open="(id) => $emit('open', id)" />
  </DetailDrawer>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue';
import { chatApi } from '@/api/chat';
import { fmtDateTime } from '@/utils/format';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import DataTable from '@/components/ui/DataTable.vue';
import DetailDrawer from '@/components/ui/DetailDrawer.vue';
import FilterBar from '@/components/ui/FilterBar.vue';
import StatTile from '@/components/ui/StatTile.vue';
import StateView from '@/components/shared/StateView.vue';
import InfoPanel from './InfoPanel.vue';
import { matchText } from './chatUtils';

defineProps({ meId: { type: Number, default: 0 } });
defineEmits(['open']);

const rows = ref([]);
const directCount = ref(0);
const loading = ref(true);
const error = ref('');
const q = ref('');
const selected = ref(null);
const columns = [
  { key: 'name', label: 'Nhóm / kênh', minWidth: 220 },
  { key: 'auto_scope_label', label: 'Thành viên tự động', width: 190 },
  { key: 'member_count', label: 'Số người', width: 100, align: 'right' },
  { key: 'admin_names', label: 'Quản trị kênh', width: 190 },
  { key: 'created_by_name', label: 'Người tạo', width: 150 },
  { key: 'last_message_at', label: 'Tin gần nhất', width: 150 },
  { key: '_actions', label: '', width: 170 }
];
const filtered = computed(() => rows.value.filter((r) => matchText(`${r.name} ${r.department_name || ''} ${r.admin_names || ''}`, q.value)));
const state = computed(() => (loading.value ? 'loading' : error.value ? 'error' : filtered.value.length ? 'ready' : 'empty'));

async function load() {
  error.value = '';
  try {
    const r = await chatApi.adminChannels();
    rows.value = r.items;
    directCount.value = r.direct_count;
  } catch (e) { error.value = e.message; } finally { loading.value = false; }
}
function onGone() {
  selected.value = null;
  load();
}
onMounted(load);
</script>

<style scoped>
.tiles { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 12px; margin-bottom: 14px; }
</style>
