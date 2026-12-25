<template>
  <PrintSheet
    :open="!!moveId"
    :title="x ? `In ${x.code}` : 'In biên bản'"
    :file-title="x?.code || 'bien-ban'"
    subtitle="In, ký, quét rồi đính kèm lại vào biên bản"
    :loading="state === 'loading'"
    :error="error"
    :parent-org="x?.org?.parent || ''"
    :org-name="x?.org?.name || ''"
    :doc-no="x?.code || ''"
    :place="x?.org?.place || ''"
    :date-text="x ? fmtLongDate(x.move_date) : ''"
    :doc-title="x ? title : ''"
    @close="$emit('close')"
  >
    <template v-if="x">
      <p>Hôm nay, {{ fmtLongDate(x.move_date) }}, tại {{ x.org?.name || 'cơ quan' }}, chúng tôi gồm:</p>

      <template v-if="x.type === 'allocate' || x.type === 'transfer'">
        <p class="ps-bold">Bên giao:</p>
        <p class="line">- Ông/Bà: <b>{{ x.giver_name || DOTS }}</b>{{ role(x.giver_info) }}</p>
        <p class="ps-bold">Bên nhận:</p>
        <p class="line">- Ông/Bà: <b>{{ receiver || DOTS }}</b>{{ role(x.receiver_info) }}</p>
        <p v-if="x.to_dept_name" class="line">- Phòng/bộ phận sử dụng: {{ x.to_dept_name }}<template v-if="x.to_location_name">; địa điểm đặt: {{ x.to_location_name }}</template></p>
      </template>
      <template v-else-if="x.type === 'revoke'">
        <p class="ps-bold">Bên giao (người đang sử dụng):</p>
        <p class="line">- Ông/Bà: <b>{{ giverOfRevoke || DOTS }}</b>{{ role(x.giver_info || x.from_user_info) }}</p>
        <p class="ps-bold">Bên nhận (Phòng Hành chính - Tổng hợp):</p>
        <p class="line">- Ông/Bà: <b>{{ x.receiver_name || DOTS }}</b>{{ role(x.receiver_info) }}</p>
        <p v-if="x.to_location_name" class="line">- Nơi nhận tài sản: {{ x.to_location_name }}</p>
      </template>
      <template v-else-if="x.type === 'repair'">
        <p class="ps-bold">Bên giao (đơn vị sử dụng tài sản):</p>
        <p class="line">- Ông/Bà: <b>{{ x.giver_name || DOTS }}</b>{{ role(x.giver_info) }}</p>
        <p><b>Bên nhận sửa chữa, bảo dưỡng:</b> {{ x.vendor || DOTS }}</p>
      </template>
      <template v-else-if="x.type === 'dispose'">
        <p>Căn cứ Quyết định số <b>{{ x.decision_no }}</b><template v-if="x.decision_date"> ngày {{ fmtPrintDate(x.decision_date) }}</template> về việc thanh lý tài sản; hình thức thanh lý: <b>{{ x.method || DOTS }}</b>.</p>
        <p class="line">- Đại diện Phòng Hành chính - Tổng hợp: <b>{{ x.created_by_name || DOTS }}</b>{{ role(x.creator_info) }}</p>
        <p class="line">- Đại diện Phòng Kế hoạch - Tài chính: <b>{{ DOTS }}</b></p>
        <p class="line">- Thủ trưởng đơn vị: <b>{{ DOTS }}</b></p>
      </template>
      <template v-else>
        <p class="ps-bold">Người báo:</p>
        <p class="line">- Ông/Bà: <b>{{ x.created_by_name || DOTS }}</b>{{ role(x.creator_info) }}</p>
        <p class="ps-bold">Đại diện Phòng Hành chính - Tổng hợp:</p>
        <p class="line">- Ông/Bà: <b>{{ x.confirmed_by_name || DOTS }}</b></p>
      </template>

      <p>{{ intro }}</p>
      <table class="ps-table ps-compact">
        <thead>
          <tr>
            <th>STT</th><th>Mã tài sản</th><th>Tên tài sản, quy cách</th><th>ĐVT</th><th>SL</th><th>Nguyên giá (đồng)</th>
            <th v-if="showRemain">Giá trị còn lại (đồng)</th><th>Tình trạng</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="(it, i) in x.items" :key="it.id">
            <td class="ps-center">{{ i + 1 }}</td>
            <td>{{ it.code }}</td>
            <td>{{ it.name }}<div v-if="it.spec" class="ps-italic">{{ it.spec }}</div><div v-if="it.serial_no">Số seri: {{ it.serial_no }}</div></td>
            <td class="ps-center">{{ it.unit }}</td>
            <td class="ps-center">{{ it.quantity || 1 }}</td>
            <td class="ps-right">{{ fmtPrintNum(it.book_cost) }}</td>
            <td v-if="showRemain" class="ps-right">{{ fmtPrintNum(it.book_remaining) }}</td>
            <td>{{ condition(it) }}</td>
          </tr>
          <tr class="ps-bold">
            <td colspan="5" class="ps-center">Cộng</td>
            <td class="ps-right">{{ fmtPrintNum(sum('book_cost')) }}</td>
            <td v-if="showRemain" class="ps-right">{{ fmtPrintNum(sum('book_remaining')) }}</td>
            <td />
          </tr>
        </tbody>
      </table>

      <p v-if="x.reason"><b>{{ x.type === 'report' ? 'Mô tả' : x.type === 'repair' ? 'Tình trạng, nội dung yêu cầu' : 'Nội dung, lý do' }}:</b> {{ x.reason }}</p>
      <p v-if="x.type === 'repair'">
        Chi phí {{ x.status === 'done' ? 'thực tế' : 'dự kiến' }}: <b>{{ x.cost != null ? fmtMoney(x.cost) : DOTS }}</b><template v-if="x.status === 'done'">. Kết quả: {{ x.outcome_label }}<template v-if="x.result"> — {{ x.result }}</template> (hoàn thành ngày {{ fmtPrintDate(x.finish_date) }})</template>.
      </p>
      <p v-if="x.type === 'dispose'">
        Giá trị thu hồi: <b>{{ x.recovery_value != null ? fmtMoney(x.recovery_value) : DOTS }}</b><template v-if="x.cost != null">; chi phí thanh lý: <b>{{ fmtMoney(x.cost) }}</b></template>. Tài sản được ghi giảm trên sổ tài sản kể từ ngày {{ fmtPrintDate(x.move_date) }}.
      </p>
      <p v-if="x.note">Ghi chú: {{ x.note }}</p>
      <p v-if="x.confirmed_at && x.status === 'done' && x.type !== 'repair'" class="ps-italic">
        {{ x.type === 'report' ? 'Phòng HCTH xác nhận' : 'Đã xác nhận nhận bàn giao' }} trên Hệ thống Quản trị – Điều hành lúc {{ fmtPrintDateTime(x.confirmed_at) }}<template v-if="x.decided_note"> ({{ x.decided_note }})</template>.
      </p>
      <p>{{ x.type === 'dispose' ? 'Biên bản được lập thành 03 bản: Phòng Hành chính - Tổng hợp, Phòng Kế hoạch - Tài chính mỗi phòng giữ 01 bản, 01 bản lưu hồ sơ tài sản.' : 'Biên bản được lập thành 02 bản, mỗi bên giữ 01 bản có giá trị như nhau.' }}</p>
      <PrintSignatures :columns="signs" />
    </template>
  </PrintSheet>
</template>

<script setup>
import { computed, watch } from 'vue';
import { PrintSheet, PrintSignatures, fmtLongDate, fmtPrintDate, fmtPrintDateTime, fmtPrintNum } from '@/components/print';
import { assetsApi } from '@/api/assets';
import { fmtMoney, useLoader } from './assetsShared';

const props = defineProps({ moveId: { type: [Number, String], default: null } });
defineEmits(['close']);
const DOTS = '……………………………';
const { data: x, state, error, load } = useLoader(() => assetsApi.move(props.moveId));
watch(() => props.moveId, (id) => {
  x.value = null;
  if (id) load();
}, { immediate: true });

const TITLES = {
  allocate: 'Biên bản bàn giao tài sản', transfer: 'Biên bản bàn giao tài sản (điều chuyển)', revoke: 'Biên bản thu hồi tài sản',
  repair: 'Biên bản giao nhận tài sản sửa chữa, bảo dưỡng', dispose: 'Biên bản thanh lý tài sản'
};
const title = computed(() => (x.value.type === 'report' ? `Biên bản ghi nhận tài sản ${x.value.report_kind === 'lost' ? 'bị mất' : 'hư hỏng'}` : TITLES[x.value.type]));
const intro = computed(() => ({
  allocate: 'Thống nhất bàn giao tài sản sau để quản lý, sử dụng:',
  transfer: 'Thống nhất bàn giao (điều chuyển) tài sản sau:',
  revoke: 'Thống nhất thu hồi tài sản sau:',
  repair: 'Thống nhất giao nhận tài sản sau để sửa chữa, bảo dưỡng:',
  dispose: 'Tiến hành thanh lý tài sản sau:',
  report: `Ghi nhận tài sản sau bị ${x.value.report_kind === 'lost' ? 'mất' : 'hư hỏng'}:`
})[x.value.type]);

const role = (i) => {
  const t = [i?.title || i?.position_name, i?.department_name].filter(Boolean).join(', ');
  return t ? ` — ${t}` : '';
};
const receiver = computed(() => x.value.receiver_name || x.value.to_user_name);
const giverOfRevoke = computed(() => x.value.giver_name || x.value.from_user_name || x.value.items?.[0]?.from_holder_name || '');
const showRemain = computed(() => ['dispose', 'revoke', 'report'].includes(x.value.type));
const sum = (k) => (x.value.items || []).reduce((t, it) => t + (Number(it[k]) || 0), 0);
const condition = (it) => (['allocate', 'transfer'].includes(x.value.type) && ['in_use', 'unused'].includes(it.before_status) ? 'Hoạt động bình thường' : it.before_label);

const signs = computed(() => {
  const m = x.value;
  const col = (t, name) => ({ title: t, note: '(Ký, ghi rõ họ tên)', name: name || '' });
  switch (m.type) {
    case 'allocate':
    case 'transfer': return [col('BÊN GIAO', m.giver_name), col('BÊN NHẬN', receiver.value)];
    case 'revoke': return [col('BÊN GIAO', giverOfRevoke.value), col('BÊN NHẬN', m.receiver_name)];
    case 'repair': return [col('BÊN GIAO', m.giver_name), col('ĐẠI DIỆN ĐƠN VỊ SỬA CHỮA')];
    case 'dispose': return [col('PHÒNG HÀNH CHÍNH - TỔNG HỢP', m.created_by_name), col('PHÒNG KẾ HOẠCH - TÀI CHÍNH'), col('THỦ TRƯỞNG ĐƠN VỊ')];
    default: return [col('NGƯỜI BÁO', m.created_by_name), col('PHÒNG HÀNH CHÍNH - TỔNG HỢP', m.confirmed_by_name)];
  }
});
</script>

<style scoped>
.line { padding-left: 1.2em; }
</style>
