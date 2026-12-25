<template>
  <StateView :state="state" :message="error" @retry="load()">
    <template v-if="data">
      <section v-if="data.pending.length" class="pending">
        <h3>Chờ bạn xác nhận đã nhận bàn giao ({{ data.pending.length }})</h3>
        <div v-for="p in data.pending" :key="p.id" class="prow">
          <div>
            <b>{{ p.code }}</b> · {{ p.type_label }} · {{ fmtDate(p.move_date) }}<template v-if="p.giver_name"> · Người giao: {{ p.giver_name }}</template>
            <div class="faint">{{ p.items.map((i) => `${i.code} – ${i.name}`).join('; ') }}</div>
          </div>
          <div class="acts">
            <BaseButton variant="ghost" size="sm" @click="printId = p.id"><AppIcon name="printer" :size="14" /><span>Biên bản</span></BaseButton>
            <BaseButton variant="ok" size="sm" @click="decide(p, 'confirm')">Xác nhận đã nhận</BaseButton>
            <BaseButton variant="secondary" size="sm" @click="decide(p, 'reject')">Từ chối</BaseButton>
          </div>
        </div>
      </section>

      <div class="stat-grid">
        <StatTile label="Tài sản đang giữ" :value="data.items.length" icon="box" tone="accent" />
        <StatTile label="Tổng nguyên giá" :value="fmtMoney(total)" icon="banknote" tone="info" />
        <StatTile label="Báo hỏng/mất chờ xác nhận" :value="data.reports.filter((r) => r.status === 'pending').length" icon="chart" tone="warn" />
        <component :is="data.managed_dept_ids.length ? 'button' : 'div'" type="button" class="tile-btn" @click="data.managed_dept_ids.length && $emit('open-dept')">
          <StatTile label="Tài sản phòng tôi quản lý" :value="data.managed_dept_ids.length ? data.dept.length : '—'" icon="check" tone="ok" />
        </component>
      </div>

      <h3>Tài sản tôi đang giữ ({{ data.items.length }})</h3>
      <AstTable :columns="cols" :rows="data.items" clickable empty-text="Bạn chưa được giao tài sản nào." @row-click="(r) => $emit('open', r.id)">
        <template #cell-name="{ row }">
          <b>{{ row.name }}</b>
          <div class="faint">{{ [row.category_name, row.quantity > 1 && `${row.quantity} ${row.unit || ''}`, row.serial_no && `S/N ${row.serial_no}`].filter(Boolean).join(' · ') }}</div>
        </template>
        <template #cell-since="{ row }">{{ fmtDate(row.received_confirmed_at || row.in_use_date) }}</template>
        <template #cell-status="{ row }">
          <StatusChip :tone="STATUS_TONE[row.status]">{{ row.status_label }}</StatusChip>
          <StatusChip v-if="row.pending_move_id" tone="review">Chờ xác nhận</StatusChip>
        </template>
        <template #cell-_actions="{ row }">
          <BaseButton v-if="!row.pending_move_id" variant="warn" size="sm" @click="$emit('report', row)">Báo hỏng / mất</BaseButton>
        </template>
      </AstTable>

      <h3>Báo hỏng / mất tôi đã gửi</h3>
      <AstTable :columns="reportCols" :rows="data.reports" clickable empty-text="Chưa có báo cáo nào." @row-click="(r) => $emit('open-move', r.id)">
        <template #cell-report_kind="{ row }">{{ row.report_kind === 'lost' ? 'Mất' : 'Hỏng' }}</template>
        <template #cell-status_label="{ row }"><StatusChip :tone="MOVE_TONE[row.status]">{{ row.status_label }}</StatusChip></template>
      </AstTable>

      <template v-if="data.managed_dept_ids.length">
        <div class="head">
          <h3>Tài sản của phòng tôi quản lý ({{ data.dept.length }})</h3>
          <BaseButton variant="secondary" size="sm" @click="$emit('open-dept')">Mở trong Sổ tài sản</BaseButton>
        </div>
        <AstTable :columns="deptCols" :rows="data.dept.slice(0, DEPT_ROWS)" clickable @row-click="(r) => $emit('open', r.id)">
          <template #cell-status="{ row }"><StatusChip :tone="STATUS_TONE[row.status]">{{ row.status_label }}</StatusChip></template>
        </AstTable>
        <p v-if="data.dept.length > DEPT_ROWS" class="faint">Hiện {{ DEPT_ROWS }} dòng đầu — xem đủ trong Sổ tài sản.</p>
      </template>

      <MoveConfirm :move="target" :action="action" @close="action = ''" @done="decided" />
      <MovePrint :move-id="printId" @close="printId = null" />
    </template>
  </StateView>
</template>

<script setup>
import { computed, ref, watch } from 'vue';
import StateView from '@/components/shared/StateView.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import StatTile from '@/components/ui/StatTile.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import AppIcon from '@/components/ui/AppIcon.vue';
import AstTable from './AstTable.vue';
import MoveConfirm from './MoveConfirm.vue';
import MovePrint from './MovePrint.vue';
import { assetsApi } from '@/api/assets';
import { useAuthStore } from '@/stores/auth';
import { MOVE_TONE, STATUS_TONE, fmtDate, fmtMoney, useLoader } from './assetsShared';

const DEPT_ROWS = 50;
const props = defineProps({ version: { type: Number, default: 0 } });
const emit = defineEmits(['open', 'open-move', 'open-dept', 'report', 'changed']);
const auth = useAuthStore();
const { data, state, error, load } = useLoader(() => assetsApi.mine());

const printId = ref(null);
const target = ref(null);
const action = ref('');
const total = computed(() => (data.value?.items || []).reduce((t, a) => t + (Number(a.original_cost) || 0), 0));

function decide(move, what) {
  target.value = { ...move, to_user_id: auth.user?.id };
  action.value = what;
}
function decided() {
  action.value = '';
  emit('changed');
}

const cols = [
  { key: 'code', label: 'Mã' }, { key: 'name', label: 'Tài sản' }, { key: 'location_name', label: 'Địa điểm' },
  { key: 'since', label: 'Nhận từ ngày' }, { key: 'status', label: 'Tình trạng' }, { key: '_actions', label: '' }
];
const deptCols = [{ key: 'code', label: 'Mã' }, { key: 'name', label: 'Tên tài sản' }, { key: 'department_name', label: 'Phòng' }, { key: 'holder_name', label: 'Người sử dụng' }, { key: 'status', label: 'Tình trạng' }];
const reportCols = [{ key: 'code', label: 'Số' }, { key: 'report_kind', label: 'Báo' }, { key: 'asset_codes', label: 'Tài sản' }, { key: 'move_date', label: 'Ngày', type: 'date' }, { key: 'status_label', label: 'Trạng thái' }, { key: 'decided_note', label: 'Phản hồi' }];

watch(() => props.version, () => load(true));
load();
</script>

<style scoped>
.pending { border: 1px solid var(--warn-border); border-left: 4px solid var(--warn); background: var(--warn-soft); border-radius: var(--r-lg); padding: 12px 16px; margin-bottom: 16px; }
.pending h3 { margin: 0 0 8px; }
.prow { display: flex; justify-content: space-between; gap: 12px; flex-wrap: wrap; align-items: center; padding: 8px 0; border-top: 1px solid var(--warn-border); }
.acts { display: flex; gap: 8px; flex-wrap: wrap; }
.stat-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 14px; margin-bottom: 16px; }
.tile-btn { display: block; width: 100%; background: none; border: 0; padding: 0; text-align: left; font: inherit; color: inherit; }
button.tile-btn { cursor: pointer; }
.head { display: flex; justify-content: space-between; align-items: center; gap: 10px; flex-wrap: wrap; }
@media (max-width: 1023px) { .stat-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
@media (max-width: 560px) { .stat-grid { grid-template-columns: 1fr; } }
</style>
