<template>
  <StateView :state="viewState" icon="inbox" title="Chưa có đề xuất cập nhật" :message="error" @retry="load">
    <DataTable :columns="cols" :rows="data?.rows || []" @row-click="(r) => $emit('open', r.id)">
      <template #cell-created_at="{ row }">{{ fmtDateTime(row.created_at) }}</template>
      <template #cell-status="{ row }"><StatusChip :tone="STATE_TONE[row.status]">{{ row.status_label }}</StatusChip></template>
    </DataTable>
  </StateView>
</template>

<script setup>
import { onMounted } from 'vue';
import DataTable from '@/components/ui/DataTable.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import StateView from '@/components/shared/StateView.vue';
import { fmtDateTime } from '@/utils/format';
import { hrmApi } from '@/api/hrm';
import { STATE_TONE, useLoader } from './hrmShared';

const props = defineProps({ uid: { type: Number, required: true } });
defineEmits(['open']);
const loader = useLoader(() => hrmApi.changes({ user_id: props.uid, size: 200 }));
const { data, error, load } = loader;
const viewState = loader.view(() => !data.value?.rows?.length);
const cols = [
  { key: 'kind_label', label: 'Loại', width: 150 },
  { key: 'summary', label: 'Nội dung', minWidth: 200 },
  { key: 'created_at', label: 'Ngày gửi', width: 130 },
  { key: 'status', label: 'Trạng thái', width: 110 }
];
onMounted(load);
</script>
