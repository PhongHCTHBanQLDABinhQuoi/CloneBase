<template>
  <PrintSheet
    :open="open && !!v"
    title="Xem trước văn bản"
    :subtitle="v?._secret ? secretNote : 'Kiểm tra nội dung trước khi in, trình ký.'"
    :file-title="v ? `${v._kind}-${v.ma_don}` : ''"
    :parent-org="v?.co_quan_chu_quan"
    :org-name="v?.ten_co_quan"
    :doc-no="v?.so_van_ban"
    :date-text="v?.dia_danh_ngay"
    :doc-title="doc.title"
    :doc-subtitle="doc.sub"
    @close="$emit('close')"
  >
    <template v-if="v">
      <p class="ps-center">Kính gửi: {{ doc.to }}</p>
      <p v-for="(t, i) in doc.body" :key="i" class="para">{{ t }}</p>
      <SheetFoot :receivers="doc.recv" :title="v.chuc_vu_nguoi_ky" note="(Ký, ghi rõ họ tên, đóng dấu)" :name="v.nguoi_ky" />
    </template>
  </PrintSheet>
</template>

<script setup>
// Mẫu in mặc định (thể thức NĐ 30/2020/NĐ-CP) dựng từ `GET /petitions/{id}/docdata/{kind}`.
// Danh tính đã được máy chủ che theo quyền; số CCCD không có trong dữ liệu in.
import { computed } from 'vue';
import { PrintSheet } from '@/components/print';
import SheetFoot from './SheetFoot.vue';

const props = defineProps({
  open: { type: Boolean, default: false },
  vars: { type: Object, default: null }
});
defineEmits(['close']);
const v = computed(() => props.vars);
const secretNote = 'Danh tính người tố cáo được giữ bí mật: bản in thể hiện "(Được giữ bí mật)". Người có quyền đặc biệt lập văn bản gửi người tố cáo.';

const doc = computed(() => {
  const d = props.vars || {};
  const blank = '…………………………';
  const recv = `Ngày ${d.ngay_nhan_don}, ${d.ten_co_quan_thuong} nhận được đơn ${d.loai_don_thuong} của ông (bà) ${d.nguoi_dung_don}${d.dia_chi_nguoi_dung_don ? `, địa chỉ: ${d.dia_chi_nguoi_dung_don}` : ''} (số vào sổ ${d.ma_don})${d.co_quan_chuyen_den ? `, do ${d.co_quan_chuyen_den} chuyển đến${d.so_van_ban_chuyen_den ? ` theo văn bản số ${d.so_van_ban_chuyen_den}` : ''}` : ''}.`;
  const content = `Nội dung đơn: ${d.noi_dung}`;
  const org = d.co_quan_tham_quyen || blank;
  const what = d._category === 'khieu_nai' ? (Number(d._round) === 2 ? 'khiếu nại lần hai' : 'khiếu nại') : d._category === 'to_cao' ? 'tố cáo' : `đơn ${d.loai_don_thuong}`;
  const cats = (d._categories || []).join(', ').toLowerCase();
  if (d._kind === 'guide') {
    return {
      title: 'PHIẾU HƯỚNG DẪN', sub: '', to: `Ông (bà) ${d.nguoi_dung_don}`,
      body: [recv, content, d._multi
        ? `Đơn của ông (bà) có nhiều nội dung khác nhau${cats ? ` (${cats})` : ''}; đề nghị ông (bà) tách riêng từng nội dung và gửi đến cơ quan, tổ chức, đơn vị, cá nhân có thẩm quyền giải quyết theo quy định của pháp luật.`
        : `Sau khi xem xét nội dung đơn, căn cứ quy định của pháp luật, nội dung đơn không thuộc thẩm quyền giải quyết của ${d.ten_co_quan_thuong}. Đề nghị ông (bà) gửi đơn đến ${org} để được xem xét, giải quyết theo quy định của pháp luật.`],
      recv: ['Như trên;', 'Lưu: VT, HCTH.']
    };
  }
  if (d._kind === 'forward') {
    return {
      title: 'PHIẾU CHUYỂN ĐƠN', sub: '', to: org,
      body: [recv, content,
        `Căn cứ quy định của pháp luật, ${d.ten_co_quan_thuong} chuyển đơn đến ${org} để xem xét, giải quyết theo thẩm quyền và thông báo kết quả cho người gửi đơn theo quy định.`,
        ...(d._category === 'to_cao' ? ['Đề nghị cơ quan tiếp nhận giữ bí mật họ tên, địa chỉ, bút tích và các thông tin cá nhân khác của người tố cáo theo quy định của Luật Tố cáo.'] : []),
        'Kèm theo: đơn và tài liệu có liên quan (nếu có).'],
      recv: ['Như trên;', d._category === 'to_cao' ? 'Người tố cáo (để biết);' : 'Người gửi đơn (để biết);', 'Lưu: VT, HCTH.']
    };
  }
  if (d._kind === 'accept') {
    return {
      title: 'THÔNG BÁO', sub: `Về việc thụ lý giải quyết ${what}`, to: `Ông (bà) ${d.nguoi_dung_don}`,
      body: [recv, content,
        `Xét thấy đơn đủ điều kiện thụ lý và thuộc thẩm quyền giải quyết, ${d.ten_co_quan_thuong} thông báo đã thụ lý giải quyết đơn của ông (bà) kể từ ngày ${d.ngay_thu_ly || blank}. Thời hạn giải quyết: ${d.thoi_han_giai_quyet} (dự kiến đến ngày ${d.han_giai_quyet || blank}).`,
        ...(d.ma_tra_cuu ? [`Ông (bà) có thể tra cứu tình trạng giải quyết đơn bằng mã tra cứu: ${d.ma_tra_cuu}.`] : []),
        `${d.ten_co_quan_thuong} thông báo để ông (bà) biết./.`],
      recv: ['Như trên;', 'Cơ quan, đơn vị chuyển đơn (nếu có);', 'Lưu: VT, HCTH.']
    };
  }
  return {
    title: 'THÔNG BÁO', sub: `Về việc không thụ lý giải quyết ${what}`, to: `Ông (bà) ${d.nguoi_dung_don}`,
    body: [recv, content, `Qua xem xét, đơn của ông (bà) không đủ điều kiện thụ lý giải quyết với lý do: ${d.ly_do || blank}.`,
      `Căn cứ quy định của pháp luật, ${d.ten_co_quan_thuong} thông báo không thụ lý giải quyết đơn của ông (bà)./.`],
    recv: ['Như trên;', 'Cơ quan, đơn vị chuyển đơn (nếu có);', 'Lưu: VT, HCTH.']
  };
});
</script>

<style scoped>
.para { text-align: justify; text-indent: 1.27cm; margin: 0 0 8px; white-space: pre-wrap; }
</style>
