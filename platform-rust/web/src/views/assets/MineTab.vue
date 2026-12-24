<template>
  <StateView :state="state" :message="error" @retry="load()">
    <template v-if="data">
      <template v-if="data.pending.length">
        <h3>Chờ bạn xác nhận đã nhận</h3>
        <AstTable :columns="pendingCols" :rows="data.pending" clickable @row-click="(r) => $emit('open-move', r.id)">
          <template #cell-items="{ row }">{{ row.items.map((i) => `${i.code} – ${i.name}`).join('; ') }}</template>
        </AstTable>
      </template>

      <h3>Tài sản tôi đang giữ ({{ data.items.length }})</h3>
      <AstTable :columns="cols" :rows="data.items" clickable empty-text="Bạn chưa được giao tài sản nào." @row-click="(r) => $emit('open', r.id)">
        <template #cell-status="{ row }"><StatusChip :tone="STATUS_TONE[row.status]">{{ row.status_label }}</StatusChip></template>
      </AstTable>

      <h3>Báo hỏng / mất tôi đã gửi</h3>
      <AstTable :columns="reportCols" :rows="data.reports" clickable empty-text="Chưa có báo cáo nào." @row-click="(r) => $emit('open-move', r.id)">
        <template #cell-report_kind="{ row }">{{ row.report_kind === 'lost' ? 'Mất' : 'Hỏng' }}</template>
        <template #cell-status_label="{ row }"><StatusChip :tone="MOVE_TONE[row.status]">{{ row.status_label }}</StatusChip></template>
      </AstTable>

      <template v-if="data.managed_dept_ids.length">
        <h3>Tài sản của phòng tôi quản lý ({{ data.dept.length }})</h3>
        <AstTable :columns="deptCols" :rows="data.dept" clickable @row-click="(r) => $emit('open', r.id)">
          <template #cell-status="{ row }"><StatusChip :tone="STATUS_TONE[row.status]">{{ row.status_label }}</StatusChip></template>
        </AstTable>
      </template>
    </template>
  </StateView>
</template>

<script setup>
import { watch } from 'vue';
import StateView from '@/components/shared/StateView.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import AstTable from './AstTable.vue';
import { assetsApi } from '@/api/assets';
import { MOVE_TONE, STATUS_TONE, useLoader } from './assetsShared';

const props = defineProps({ version: { type: Number, default: 0 } });
defineEmits(['open', 'open-move']);
const { data, state, error, load } = useLoader(() => assetsApi.mine());

const cols = [
  { key: 'code', label: 'Mã' }, { key: 'name', label: 'Tên tài sản' }, { key: 'location_name', label: 'Địa điểm' },
  { key: 'original_cost', label: 'Nguyên giá', type: 'money', align: 'right' }, { key: 'status', label: 'Tình trạng' }
];
const deptCols = [{ key: 'code', label: 'Mã' }, { key: 'name', label: 'Tên tài sản' }, { key: 'department_name', label: 'Phòng' }, { key: 'holder_name', label: 'Người sử dụng' }, { key: 'status', label: 'Tình trạng' }];
const pendingCols = [{ key: 'code', label: 'Biên bản' }, { key: 'type_label', label: 'Nghiệp vụ' }, { key: 'items', label: 'Tài sản' }, { key: 'giver_name', label: 'Người giao' }, { key: 'move_date', label: 'Ngày', type: 'date' }];
const reportCols = [{ key: 'code', label: 'Số' }, { key: 'report_kind', label: 'Báo' }, { key: 'asset_codes', label: 'Tài sản' }, { key: 'move_date', label: 'Ngày', type: 'date' }, { key: 'status_label', label: 'Trạng thái' }, { key: 'decided_note', label: 'Phản hồi' }];

watch(() => props.version, () => load(true));
load();
</script>
