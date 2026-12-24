<template>
  <DetailDrawer :open="!!assetId" :width="780" :title="a ? a.name : 'Chi tiết tài sản'" @close="$emit('close')">
    <StateView :state="state" :message="error" @retry="load()">
      <template v-if="a">
        <div class="chips">
          <span class="mono">{{ a.code }}</span>
          <StatusChip :tone="STATUS_TONE[a.status]">{{ a.status_label }}</StatusChip>
          <StatusChip tone="info">{{ a.kind_label }}</StatusChip>
        </div>
        <div v-if="a.threshold_warning" class="info-banner">{{ a.threshold_warning }}</div>
        <div v-if="a.pending_move" class="info-banner">
          Đang chờ xác nhận biên bản
          <button type="button" class="link" @click="$emit('open-move', a.pending_move.id)">{{ a.pending_move.code }}</button>
        </div>
        <div v-if="a.pending_report" class="info-banner">
          Có báo cáo hỏng/mất đang chờ:
          <button type="button" class="link" @click="$emit('open-move', a.pending_report.id)">{{ a.pending_report.code }}</button>
        </div>

        <SubNav v-model="tab" :tabs="tabs" aria-label="Chi tiết tài sản" />

        <template v-if="tab === 'info'">
          <img v-if="a.photo_file_id" class="photo" :src="`/api/files/${a.photo_file_id}?inline=1`" alt="Ảnh tài sản" />
          <dl class="kv">
            <template v-for="[k, v] in info" :key="k"><dt>{{ k }}</dt><dd>{{ v }}</dd></template>
          </dl>
          <div class="qr">
            <img :src="assetsApi.qrSvgUrl(a.id)" alt="Mã QR tài sản" />
            <div>
              <div class="faint">{{ a.qr_content }}</div>
              <div class="row">
                <BaseButton variant="secondary" size="sm" @click="print"><AppIcon name="printer" :size="14" /><span>In tem</span></BaseButton>
                <BaseButton variant="ghost" size="sm" :loading="busy" @click="run(() => assetsApi.downloadQrPng(a.id))">Tải PNG</BaseButton>
              </div>
            </div>
          </div>
        </template>

        <template v-else-if="tab === 'dep'">
          <p class="muted">
            Tỷ lệ {{ a.depreciation?.rate ?? 0 }}%/năm · mức năm {{ fmtMoney(a.depreciation?.annual) }}
            <template v-if="a.depreciation?.opening"> · số dư đầu kỳ {{ a.depreciation.opening.year }}: {{ fmtMoney(a.depreciation.opening.accumulated) }}</template>
          </p>
          <AstTable :columns="depCols" :rows="a.depreciation?.rows || []" empty-text="Không tính hao mòn.">
            <template #cell-closed="{ row }">{{ row.closed ? 'Đã chốt' : '' }}</template>
          </AstTable>
          <BaseButton variant="ghost" size="sm" :loading="busy" @click="run(() => assetsApi.exportDepreciation(a.id))"><AppIcon name="download" :size="14" /><span>CSV</span></BaseButton>
        </template>

        <template v-else-if="tab === 'moves'">
          <p class="muted">Tổng chi phí sửa chữa đã hoàn thành: {{ fmtMoney(a.repair_total) }}</p>
          <AstTable :columns="moveCols" :rows="a.moves || []" clickable @row-click="(r) => $emit('open-move', r.id)">
            <template #cell-status_label="{ row }"><StatusChip :tone="MOVE_TONE[row.status]">{{ row.status_label }}</StatusChip></template>
          </AstTable>
          <h4>Kiểm kê</h4>
          <AstTable :columns="auditCols" :rows="a.audits || []" clickable @row-click="(r) => $emit('open-audit', r.id)">
            <template #cell-result="{ row }"><StatusChip :tone="RESULT_TONE[row.result]">{{ meta.auditResult?.[row.result] || row.result }}</StatusChip></template>
          </AstTable>
        </template>

        <template v-else-if="tab === 'history'">
          <ul class="hist">
            <li v-for="h in a.history" :key="h.id">
              <div>{{ h.text }}</div>
              <div class="faint">{{ h.user_name || 'Hệ thống' }} · {{ fmtDateTime(h.created_at) }}<template v-if="h.move_code"> · {{ h.move_code }}</template></div>
            </li>
            <li v-if="!a.history?.length" class="faint">Chưa có lịch sử.</li>
          </ul>
        </template>

        <template v-else>
          <AttachmentsPanel entity="asset" :entity-id="a.id" :can-upload="!!a.perm?.manage" />
          <CommentsPanel entity="asset" :entity-id="a.id" :can-comment="!!a.perm?.comment" />
        </template>
      </template>
    </StateView>

    <template v-if="a" #footer>
      <template v-if="a.perm?.manage">
        <BaseButton v-for="m in moveButtons" :key="m.type" variant="secondary" size="sm" @click="$emit('move', m.type, a)">{{ m.label }}</BaseButton>
        <BaseButton v-if="canSetStatus" variant="ghost" size="sm" @click="modal = 'status'">Đổi tình trạng</BaseButton>
        <BaseButton variant="ghost" size="sm" @click="$emit('edit', a)">Sửa</BaseButton>
        <BaseButton variant="danger" size="sm" @click="modal = 'delete'">Xóa</BaseButton>
      </template>
      <BaseButton v-if="a.perm?.report" variant="warn" size="sm" @click="$emit('move', 'report', a)">Báo hỏng / mất</BaseButton>
      <BaseButton v-if="a.perm?.confirm && a.pending_move" variant="ok" size="sm" @click="$emit('open-move', a.pending_move.id)">Xác nhận nhận</BaseButton>
    </template>
  </DetailDrawer>

  <FieldsModal :open="modal === 'status'" title="Đổi tình trạng" :fields="statusFields" :loading="busy" @close="modal = ''" @submit="setStatus" />
  <ConfirmModal
    :open="modal === 'delete'"
    title="Xóa tài sản ghi nhầm"
    :message="a ? `Xóa ${a.code} – ${a.name}? Chỉ xóa được tài sản chưa phát sinh biến động hay chốt hao mòn.` : ''"
    ok-text="Xóa"
    danger
    :loading="busy"
    @close="modal = ''"
    @confirm="remove"
  />
</template>

<script setup>
import { computed, ref, watch } from 'vue';
import DetailDrawer from '@/components/ui/DetailDrawer.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import SubNav from '@/components/ui/SubNav.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import AppIcon from '@/components/ui/AppIcon.vue';
import StateView from '@/components/shared/StateView.vue';
import ConfirmModal from '@/components/shared/ConfirmModal.vue';
import AttachmentsPanel from '@/components/shared/AttachmentsPanel.vue';
import CommentsPanel from '@/components/shared/CommentsPanel.vue';
import AstTable from './AstTable.vue';
import FieldsModal from './FieldsModal.vue';
import { assetsApi } from '@/api/assets';
import { fmtDateTime } from '@/utils/format';
import { MOVE_TONE, RESULT_TONE, STATUS_TONE, dash, fmtDate, fmtMoney, opts, printLabels, useAction, useLoader } from './assetsShared';

const props = defineProps({
  assetId: { type: [Number, String], default: null },
  meta: { type: Object, required: true },
  version: { type: Number, default: 0 }
});
const emit = defineEmits(['close', 'edit', 'move', 'open-move', 'open-audit', 'changed']);
const { busy, run, toast } = useAction();
const { data: a, state, error, load } = useLoader(() => assetsApi.detail(props.assetId));
const tab = ref('info');
const modal = ref('');

watch(() => props.assetId, (id) => {
  tab.value = 'info';
  modal.value = '';
  a.value = null;
  if (id) load();
}, { immediate: true });
watch(() => props.version, () => props.assetId && load(true));

const tabs = [
  { key: 'info', label: 'Thông tin' },
  { key: 'dep', label: 'Hao mòn' },
  { key: 'moves', label: 'Biến động' },
  { key: 'history', label: 'Lịch sử' },
  { key: 'files', label: 'Tệp & trao đổi' }
];
const depCols = [
  { key: 'year', label: 'Năm' },
  { key: 'amount', label: 'Hao mòn năm', type: 'money', align: 'right' },
  { key: 'accumulated', label: 'Lũy kế', type: 'money', align: 'right' },
  { key: 'remaining', label: 'Còn lại', type: 'money', align: 'right' },
  { key: 'closed', label: '' }
];
const moveCols = [
  { key: 'code', label: 'Số biên bản' },
  { key: 'type_label', label: 'Nghiệp vụ' },
  { key: 'move_date', label: 'Ngày', type: 'date' },
  { key: 'status_label', label: 'Trạng thái' }
];
const auditCols = [
  { key: 'code', label: 'Đợt' },
  { key: 'name', label: 'Tên' },
  { key: 'audit_date', label: 'Ngày', type: 'date' },
  { key: 'result', label: 'Kết quả' }
];

const info = computed(() => {
  const x = a.value;
  return [
    ['Loại tài sản', dash(x.category_name)],
    ['Quy cách', dash(x.spec)],
    ['Số seri', dash(x.serial_no)],
    ['Sản xuất', [x.origin_country, x.manufacture_year].filter(Boolean).join(' · ') || '—'],
    ['Số lượng', `${dash(x.quantity)} ${x.unit || ''}`],
    ['Phòng sử dụng', dash(x.department_name)],
    ['Người sử dụng', dash(x.holder_name)],
    ['Địa điểm', dash(x.location_name)],
    ['Ngày mua', fmtDate(x.purchase_date)],
    ['Ngày đưa vào sử dụng', fmtDate(x.in_use_date)],
    ['Nguyên giá', fmtMoney(x.original_cost)],
    [`Hao mòn lũy kế ${x.value_year || ''}`, fmtMoney(x.accumulated)],
    ['Giá trị còn lại', fmtMoney(x.remaining)],
    ['Nguồn hình thành', dash(x.source_name)],
    ['Nhà cung cấp', dash(x.supplier)],
    ['Chứng từ', [x.voucher_no, x.voucher_date && fmtDate(x.voucher_date)].filter(Boolean).join(' · ') || '—'],
    ['Hạn bảo hành', fmtDate(x.warranty_until)],
    ['Chu kỳ bảo dưỡng', x.maint_months_effective ? `${x.maint_months_effective} tháng` : '—'],
    ['Bảo dưỡng gần nhất', fmtDate(x.last_maintenance_date)],
    ['Hạn bảo dưỡng kế tiếp', fmtDate(x.next_maintenance_date)],
    ...(x.decrease_date ? [['Ghi giảm', `${fmtDate(x.decrease_date)} — ${x.decrease_reason || ''}`]] : []),
    ['Ghi chú', dash(x.note)]
  ];
});

const onBook = computed(() => !['disposed', 'lost'].includes(a.value?.status));
const canSetStatus = computed(() => onBook.value && a.value?.status !== 'repairing');
const moveButtons = computed(() => {
  if (!onBook.value || a.value?.pending_move) return [];
  const x = a.value;
  const assigned = x.holder_id || x.department_id;
  const types = [];
  if (!x.holder_id && ['unused', 'in_use'].includes(x.status)) types.push('allocate');
  if (x.status !== 'repairing') {
    types.push('transfer');
    if (assigned) types.push('revoke');
    types.push('repair', 'dispose');
  }
  return types.map((type) => ({ type, label: props.meta.moveType?.[type] || type }));
});
const statusFields = computed(() => [
  { name: 'status', label: 'Tình trạng mới', type: 'select', required: true, full: true, options: opts(props.meta.status).filter((o) => ['in_use', 'unused', 'broken', 'pending_disposal'].includes(o.value)) },
  { name: 'note', label: 'Ghi chú', type: 'textarea', max: 1000 }
]);

function print() {
  printLabels(() => assetsApi.labels({ ids: String(a.value.id) }), toast);
}
async function setStatus(body) {
  if (!(await run(() => assetsApi.setStatus(a.value.id, body), 'Đã đổi tình trạng'))) return;
  modal.value = '';
  load(true);
  emit('changed');
}
async function remove() {
  if (!(await run(() => assetsApi.remove(a.value.id), 'Đã xóa tài sản'))) return;
  modal.value = '';
  emit('changed');
  emit('close');
}
</script>

<style scoped>
.chips, .row { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; margin-bottom: 10px; }
.kv { display: grid; grid-template-columns: 170px 1fr; gap: 8px 14px; font-size: 13.5px; margin: 0 0 16px; }
.kv dt { color: var(--ink-faint); }
.kv dd { margin: 0; white-space: pre-wrap; overflow-wrap: anywhere; }
.photo { max-width: 100%; max-height: 220px; margin-bottom: 12px; border-radius: 8px; }
.qr { display: flex; gap: 14px; align-items: center; }
.qr img { width: 110px; height: 110px; }
.hist { list-style: none; padding: 0; margin: 0; }
.hist li { padding: 9px 0; border-bottom: 1px solid var(--border); font-size: 13.5px; }
.link { background: none; border: 0; padding: 0; color: var(--accent); cursor: pointer; font: inherit; text-decoration: underline; }
@media (max-width: 560px) { .kv { grid-template-columns: 1fr; gap: 2px; } }
</style>
