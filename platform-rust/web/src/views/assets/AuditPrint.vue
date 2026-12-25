<template>
  <PrintSheet
    :open="open"
    landscape
    :title="`In ${audit.code}`"
    :file-title="audit.code"
    subtitle="Khổ A4 ngang — in, ký, quét rồi đính kèm lại vào đợt kiểm kê"
    :parent-org="audit.org?.parent || ''"
    :org-name="audit.org?.name || ''"
    :doc-no="audit.code"
    :place="audit.org?.place || ''"
    :date-text="fmtLongDate(audit.audit_date)"
    doc-title="Biên bản kiểm kê tài sản"
    :doc-subtitle="`${audit.name} (${audit.code}) — thời điểm kiểm kê: ${fmtPrintDate(audit.audit_date)}`"
    @close="$emit('close')"
  >
    <template #toolbar>
      <span v-if="audit.status === 'open'" class="warn">Đợt chưa chốt — số liệu còn có thể thay đổi</span>
    </template>
    <p>Tổ kiểm kê gồm:</p>
    <p class="line">- {{ audit.leader_name || '……………' }} — Tổ trưởng</p>
    <p v-for="n in members" :key="n" class="line">- {{ n }} — Thành viên</p>
    <p>Phạm vi kiểm kê: {{ scope || 'toàn bộ tài sản còn trên sổ' }}. Kết quả như sau:</p>

    <table class="ps-table ps-compact">
      <thead>
        <tr>
          <th rowspan="2">STT</th><th rowspan="2">Mã tài sản</th><th rowspan="2">Tên tài sản</th><th rowspan="2">Phòng / người sử dụng</th>
          <th colspan="3">Theo sổ sách</th><th rowspan="2">SL thực tế</th><th rowspan="2">Chênh lệch</th><th rowspan="2">Kết quả</th><th rowspan="2">Ghi chú</th>
        </tr>
        <tr><th>SL</th><th>Nguyên giá</th><th>GT còn lại</th></tr>
      </thead>
      <tbody>
        <tr v-for="(r, i) in inScope" :key="r.id">
          <td class="ps-center">{{ i + 1 }}</td>
          <td>{{ r.code }}</td>
          <td>{{ r.name }}<div v-if="r.serial_no">Số seri: {{ r.serial_no }}</div></td>
          <td>{{ [r.book_dept_name, r.book_holder_name].filter(Boolean).join(' / ') }}</td>
          <td class="ps-center">{{ r.book_qty }}</td>
          <td class="ps-right">{{ fmtPrintNum(r.book_cost) }}</td>
          <td class="ps-right">{{ fmtPrintNum(r.book_remaining) }}</td>
          <td class="ps-center">{{ counted(r) ?? '' }}</td>
          <td class="ps-center">{{ diff(r) }}</td>
          <td>{{ r.result_label }}</td>
          <td>{{ r.note }}</td>
        </tr>
        <tr class="ps-bold">
          <td colspan="4" class="ps-center">Cộng</td>
          <td class="ps-center">{{ audit.stats.book_qty }}</td>
          <td class="ps-right">{{ fmtPrintNum(audit.stats.book_cost) }}</td>
          <td class="ps-right">{{ fmtPrintNum(audit.stats.book_remaining) }}</td>
          <td class="ps-center">{{ audit.stats.actual_qty }}</td>
          <td colspan="3" />
        </tr>
      </tbody>
    </table>

    <template v-if="extra.length">
      <p class="ps-bold">Tài sản thừa (ngoài sổ sách / ngoài phạm vi):</p>
      <table class="ps-table ps-compact">
        <thead><tr><th>STT</th><th>Mã tài sản</th><th>Tên tài sản</th><th>SL thực tế</th><th>Giá trị</th><th>Ghi chú</th></tr></thead>
        <tbody>
          <tr v-for="(r, i) in extra" :key="r.id">
            <td class="ps-center">{{ i + 1 }}</td><td>{{ r.code || 'Chưa có trên sổ' }}</td><td>{{ r.name || r.surplus_name }}</td>
            <td class="ps-center">{{ r.counted_qty ?? r.book_qty }}</td><td class="ps-right">{{ fmtPrintNum(r.book_cost) }}</td><td>{{ r.note }}</td>
          </tr>
        </tbody>
      </table>
    </template>

    <p>
      Tổng hợp: theo sổ sách {{ s.total }} tài sản (số lượng {{ s.book_qty }}, nguyên giá {{ fmtMoney(s.book_cost) }}, giá trị còn lại {{ fmtMoney(s.book_remaining) }});
      thực tế kiểm kê số lượng {{ s.actual_qty }}; trong đó còn tốt {{ s.found }}, hỏng {{ s.broken }} tài sản.
      Thiếu so với sổ sách: {{ s.missing_qty }} đơn vị ({{ s.missing }} tài sản không có, nguyên giá {{ fmtMoney(s.missing_cost) }}, giá trị còn lại {{ fmtMoney(s.missing_remaining) }}).
      Thừa: {{ s.surplus_qty }} đơn vị ({{ s.surplus }} mục).<template v-if="s.pending"> Chưa kiểm: {{ s.pending }}.</template>
    </p>
    <p>Kết luận, kiến nghị: {{ audit.conclusion || '…………………………………………………………' }}</p>
    <p>Biên bản được lập thành 02 bản: Phòng Hành chính - Tổng hợp giữ 01 bản, Phòng Kế hoạch - Tài chính giữ 01 bản.</p>
    <PrintSignatures :columns="signs" />
  </PrintSheet>
</template>

<script setup>
import { computed } from 'vue';
import { PrintSheet, PrintSignatures, fmtLongDate, fmtPrintDate, fmtPrintNum } from '@/components/print';
import { fmtMoney } from './assetsShared';

const props = defineProps({
  open: { type: Boolean, default: false },
  audit: { type: Object, required: true },
  members: { type: Array, default: () => [] },
  scope: { type: String, default: '' }
});
defineEmits(['close']);

const s = computed(() => props.audit.stats);
const inScope = computed(() => props.audit.items.filter((r) => r.in_scope));
const extra = computed(() => props.audit.items.filter((r) => !r.in_scope));
const counted = (r) => r.counted_qty ?? (r.result === 'missing' ? 0 : r.result === 'pending' ? null : r.book_qty);
const diff = (r) => {
  const c = counted(r);
  if (c === null) return '';
  const d = c - r.book_qty;
  return d > 0 ? `Thừa ${d}` : d < 0 ? `Thiếu ${-d}` : '';
};
const signs = ['TỔ TRƯỞNG TỔ KIỂM KÊ', 'THÀNH VIÊN TỔ KIỂM KÊ', 'THỦ TRƯỞNG ĐƠN VỊ'].map((title) => ({ title, note: '(Ký, ghi rõ họ tên)' }));
</script>

<style scoped>
.line { padding-left: 1.2em; }
.warn { color: var(--warn); font-size: 13px; }
</style>
