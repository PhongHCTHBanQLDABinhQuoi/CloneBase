<template>
  <DetailDrawer :open="!!moveId" :width="760" :title="m ? `${m.type_label} — ${m.code}` : 'Biên bản'" @close="$emit('close')">
    <StateView :state="state" :message="error" @retry="load()">
      <template v-if="m">
        <StatusChip :tone="MOVE_TONE[m.status]">{{ m.status_label }}</StatusChip>
        <div v-if="banner" class="info-banner banner">{{ banner }}</div>
        <dl class="kv">
          <template v-for="[k, v] in info" :key="k"><dt>{{ k }}</dt><dd>{{ v }}</dd></template>
        </dl>
        <AstTable :columns="cols" :rows="m.items || []" clickable @row-click="(r) => $emit('open-asset', r.asset_id)">
          <template #cell-change="{ row }">{{ row.before_label }} → {{ row.after_label }}</template>
          <template #cell-current_label="{ row }">{{ row.current_label }}</template>
        </AstTable>
        <AttachmentsPanel entity="asset_move" :entity-id="m.id" :can-upload="!!m.perm?.attach" />
        <CommentsPanel entity="asset_move" :entity-id="m.id" />
      </template>
    </StateView>

    <template v-if="m" #footer>
      <BaseButton variant="ghost" size="sm" @click="printId = m.id"><AppIcon name="printer" :size="14" /><span>In biên bản</span></BaseButton>
      <BaseButton v-if="m.perm?.edit" variant="secondary" size="sm" @click="modal = 'edit'">Sửa</BaseButton>
      <BaseButton v-if="m.perm?.cancel" variant="ghost" size="sm" @click="modal = 'cancel'">{{ m.type === 'report' && m.created_by === auth.user?.id ? 'Rút báo cáo' : 'Hủy biên bản' }}</BaseButton>
      <BaseButton v-if="m.perm?.reject" variant="danger" size="sm" @click="modal = 'reject'">Từ chối</BaseButton>
      <BaseButton v-if="m.perm?.confirm" variant="ok" size="sm" @click="modal = 'confirm'">Xác nhận</BaseButton>
      <BaseButton v-if="m.perm?.complete" size="sm" @click="modal = 'complete'">Hoàn thành</BaseButton>
    </template>
  </DetailDrawer>

  <MoveConfirm :move="m" :action="['confirm', 'reject', 'cancel'].includes(modal) ? modal : ''" @close="modal = ''" @done="done" />
  <MovePrint :move-id="printId" @close="printId = null" />
  <FieldsModal :open="modal === 'edit'" title="Sửa biên bản" :fields="editFields" :initial="m" :loading="busy" @close="modal = ''" @submit="save" />
  <FieldsModal :open="modal === 'complete'" title="Hoàn thành sửa chữa / bảo dưỡng" :fields="completeFields" :initial="m" :loading="busy" ok-text="Hoàn thành" @close="modal = ''" @submit="complete" />
</template>

<script setup>
import { computed, ref, watch } from 'vue';
import DetailDrawer from '@/components/ui/DetailDrawer.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import AppIcon from '@/components/ui/AppIcon.vue';
import StateView from '@/components/shared/StateView.vue';
import CommentsPanel from '@/components/shared/CommentsPanel.vue';
import MoveConfirm from './MoveConfirm.vue';
import MovePrint from './MovePrint.vue';
import { useAuthStore } from '@/stores/auth';
import AttachmentsPanel from '@/components/shared/AttachmentsPanel.vue';
import AstTable from './AstTable.vue';
import FieldsModal from './FieldsModal.vue';
import { assetsApi } from '@/api/assets';
import { DISPOSE_METHODS, MOVE_TONE, dash, fmtDate, fmtMoney, useAction, useLoader } from './assetsShared';

const props = defineProps({ moveId: { type: [Number, String], default: null } });
const emit = defineEmits(['close', 'changed', 'open-asset']);
const { busy, run } = useAction();
const auth = useAuthStore();
const { data: m, state, error, load } = useLoader(() => assetsApi.move(props.moveId));
const modal = ref('');
const printId = ref(null);

// Nói trước hậu quả của nút sắp bấm.
const banner = computed(() => {
  const x = m.value;
  if (x?.status !== 'pending') return '';
  if (x.type === 'report') return 'Báo cáo chờ Phòng HCTH kiểm tra — xác nhận Hỏng thì tài sản đổi tình trạng; xác nhận Mất thì tài sản bị ghi giảm.';
  return `Chờ ${x.to_user_name || 'người nhận'} xác nhận đã nhận (Phòng HCTH có thể xác nhận thay khi đã ký biên bản giấy).`;
});

watch(() => props.moveId, (id) => {
  modal.value = '';
  printId.value = null;
  m.value = null;
  if (id) load();
}, { immediate: true });

const cols = [
  { key: 'code', label: 'Mã' }, { key: 'name', label: 'Tên tài sản' }, { key: 'quantity', label: 'SL', align: 'right' },
  { key: 'book_cost', label: 'Nguyên giá', type: 'money', align: 'right' }, { key: 'book_remaining', label: 'Còn lại', type: 'money', align: 'right' },
  { key: 'change', label: 'Trước → sau' }, { key: 'current_label', label: 'Hiện tại' }
];

const info = computed(() => {
  const x = m.value;
  const rows = [
    ['Ngày lập', fmtDate(x.move_date)],
    ['Người lập', dash(x.created_by_name)],
    ['Người giao', dash(x.giver_name)],
    ['Người nhận', dash(x.receiver_name || x.to_user_name)],
    ['Từ', [x.from_user_name, x.from_dept_name].filter(Boolean).join(' · ') || '—'],
    ['Đến', [x.to_user_name, x.to_dept_name, x.to_location_name].filter(Boolean).join(' · ') || '—'],
    ['Lý do / nội dung', dash(x.reason)],
    ['Ghi chú', dash(x.note)]
  ];
  if (x.type === 'repair') rows.push(['Hình thức', x.repair_kind === 'maintenance' ? 'Bảo dưỡng' : 'Sửa chữa'], ['Đơn vị thực hiện', dash(x.vendor)], ['Chi phí', fmtMoney(x.cost)], ['Ngày hoàn thành', fmtDate(x.finish_date)], ['Kết quả', [x.outcome_label, x.result].filter(Boolean).join(' — ') || '—']);
  if (x.type === 'dispose') rows.push(['Số quyết định', dash(x.decision_no)], ['Ngày quyết định', fmtDate(x.decision_date)], ['Hình thức thanh lý', dash(x.method)], ['Chi phí', fmtMoney(x.cost)], ['Giá trị thu hồi', fmtMoney(x.recovery_value)]);
  if (x.type === 'report') rows.push(['Báo', x.report_kind === 'lost' ? 'Mất' : 'Hỏng']);
  if (x.confirmed_by_name) rows.push(['Người xử lý', x.confirmed_by_name]);
  if (x.decided_note) rows.push(['Ý kiến xử lý', x.decided_note]);
  return rows;
});

const editFields = computed(() => {
  const t = m.value?.type;
  const f = [
    { name: 'move_date', label: 'Ngày lập', type: 'date' },
    { name: 'giver_id', label: 'Người giao', type: 'user' },
    { name: 'receiver_id', label: 'Người nhận biên bản', type: 'user' }
  ];
  if (t === 'repair') f.push({ name: 'vendor', label: 'Đơn vị thực hiện', max: 300 }, { name: 'cost', label: 'Chi phí', type: 'money' }, { name: 'result', label: 'Kết quả', type: 'textarea', max: 2000 });
  if (t === 'dispose') f.push({ name: 'decision_no', label: 'Số quyết định', required: true, max: 100 }, { name: 'decision_date', label: 'Ngày quyết định', type: 'date' }, { name: 'method', label: 'Hình thức', type: 'select', options: DISPOSE_METHODS.map((x) => ({ value: x, label: x })) }, { name: 'cost', label: 'Chi phí', type: 'money' }, { name: 'recovery_value', label: 'Giá trị thu hồi', type: 'money' });
  f.push({ name: 'reason', label: 'Lý do / nội dung', type: 'textarea', max: 2000 }, { name: 'note', label: 'Ghi chú', type: 'textarea', max: 2000 });
  return f;
});
const completeFields = [
  { name: 'outcome', label: 'Kết quả', type: 'select', required: true, options: [{ value: 'fixed', label: 'Đã sửa xong, sử dụng bình thường' }, { value: 'maintained', label: 'Đã bảo dưỡng' }, { value: 'unfixable', label: 'Không sửa được' }] },
  { name: 'finish_date', label: 'Ngày hoàn thành', type: 'date' },
  { name: 'cost', label: 'Chi phí thực tế', type: 'money' },
  { name: 'propose_disposal', label: 'Đề nghị thanh lý', type: 'bool', when: (f) => f.outcome === 'unfixable' },
  { name: 'result', label: 'Mô tả kết quả', type: 'textarea', max: 2000 }
];

function done() {
  modal.value = '';
  load(true);
  emit('changed');
}
async function save(body) {
  if (await run(() => assetsApi.updateMove(m.value.id, body), 'Đã lưu biên bản')) done();
}
async function complete(body) {
  const payload = Object.fromEntries(Object.entries(body).filter(([, v]) => v !== null));
  if (await run(() => assetsApi.moveAction(m.value.id, 'complete', payload), 'Đã hoàn thành phiếu')) done();
}
</script>

<style scoped>
.banner { margin: 10px 0 0; }
.kv { display: grid; grid-template-columns: 160px 1fr; gap: 7px 14px; font-size: 13.5px; margin: 12px 0 16px; }
.kv dt { color: var(--ink-faint); }
.kv dd { margin: 0; white-space: pre-wrap; overflow-wrap: anywhere; }
@media (max-width: 560px) { .kv { grid-template-columns: 1fr; gap: 2px; } }
</style>
