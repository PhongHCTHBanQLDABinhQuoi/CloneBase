<template>
  <PrintSheet
    :open="open"
    :title="`In ${docTitle.toLowerCase()} #${item?.id || ''}`"
    :file-title="`don-nghi-${item?.id || ''}`"
    subtitle="Xem trước bản in khổ A4 theo thể thức văn bản hành chính; in, ký và lưu hồ sơ"
    place="Thành phố Hồ Chí Minh"
    :date-text="fmtLongDate(item?.created_at)"
    :doc-title="docTitle"
    :doc-subtitle="item ? `(${item.type_name})` : ''"
    :recipients="recipients"
    @close="$emit('close')"
  >
    <template #toolbar>
      <button v-if="item" type="button" class="ps-btn" @click="downloadDocx">
        <AppIcon name="download" :size="14" />
        <span>Tải bản Word</span>
      </button>
    </template>

    <template v-if="item">
      <p class="ps-indent">Tôi tên là: <b>{{ item.user_name }}</b></p>
      <p class="ps-indent">Chức vụ: {{ userTitle }}</p>
      <p class="ps-indent">Đơn vị công tác: {{ item.department_name || '…………………………………' }}</p>
      <p class="ps-indent">
        <template v-if="isBusiness">
          Nay tôi đăng ký đi họp, công tác bên ngoài cơ quan tại: <b>{{ item.location || '……………………' }}</b>
        </template>
        <template v-else>
          Nay tôi làm đơn này kính đề nghị cho tôi được {{ String(item.type_name || 'nghỉ').toLowerCase() }}
        </template>
        {{ rangeWords }}, tổng cộng <b>{{ fmtPrintNum(item.days) }}</b> ngày làm việc<template v-if="item.unit !== 'hour' && item.return_date">; ngày trở lại làm việc: {{ fmtPrintDate(item.return_date) }}</template>.
      </p>
      <p v-if="item.allocation_text" class="ps-indent">Đơn này trừ vào: {{ item.allocation_text }}.</p>
      <p class="ps-indent">Lý do: {{ item.reason || '……………………………………………' }}</p>
      <p v-if="item.handover_user_id || item.handover_user_name" class="ps-indent">
        Trong thời gian vắng mặt, tôi đã bàn giao công việc cho ông/bà <b>{{ item.handover_user_name || item.handover_name || '' }}</b><template v-if="item.handover_note">: {{ item.handover_note }}</template>.
      </p>
      <p v-if="item.balance && !isBusiness" class="ps-indent">
        Số ngày phép năm {{ item.balance.year }}: được nghỉ {{ fmtPrintNum(item.balance.total) }} ngày,
        đã nghỉ {{ fmtPrintNum(item.balance.used) }} ngày, còn lại {{ fmtPrintNum(item.balance.remaining) }} ngày.
      </p>
      <p class="ps-indent">Tôi xin cam kết thực hiện đúng nội quy, quy chế của cơ quan và chịu trách nhiệm về nội dung đơn này.</p>
      <p class="ps-indent">Trân trọng./.</p>

      <p v-if="decidedText" class="ps-indent">
        Ý kiến của người duyệt: <b>{{ decidedText }}</b><template v-if="item.decision_note && item.decision_note !== decidedText">. {{ item.decision_note }}</template><template v-if="item.decided_at"> ({{ fmtPrintDateTime(item.decided_at) }})</template>.
      </p>

      <PrintSignatures :columns="signatures" :space-height="84" />

      <p v-if="item.status !== 'pending'" class="ps-note" style="margin-top: 18px">
        Đơn đã được {{ statusVerb }} trên Hệ thống Quản trị – Điều hành (đơn #{{ item.id }}).
      </p>
    </template>
  </PrintSheet>
</template>

<script setup>
import { computed } from 'vue';
import { timeoffApi } from '@/api/timeoff';
import { useDirectoryStore } from '@/stores/directory';
import { useToastStore } from '@/stores/toast';
import AppIcon from '@/components/ui/AppIcon.vue';
import {
  PrintSheet,
  PrintSignatures,
  fmtLongDate,
  fmtPrintDate,
  fmtPrintDateTime,
  fmtPrintNum,
  useOrgInfo
} from '@/components/print';

const props = defineProps({
  open: { type: Boolean, default: false },
  item: { type: Object, default: null }
});

defineEmits(['close']);

const dir = useDirectoryStore();
const org = useOrgInfo();
const toast = useToastStore();

const LEVEL_LABELS = {
  dept_head: 'Trưởng phòng',
  deputy: 'Phó Giám đốc',
  director: 'Giám đốc'
};

const isBusiness = computed(() => props.item?.kind === 'business');
const docTitle = computed(() => {
  if (!props.item) return 'ĐƠN XIN NGHỈ PHÉP';
  if (isBusiness.value) return 'GIẤY ĐĂNG KÝ ĐI CÔNG TÁC';
  return props.item.type_code === 'PN' ? 'ĐƠN XIN NGHỈ PHÉP' : 'ĐƠN XIN NGHỈ';
});

const userTitle = computed(() => {
  const u = dir.user(props.item?.user_id);
  return u?.title || u?.position_name || '…………………………………';
});

const recipients = computed(() => {
  const r = props.item;
  if (!r) return [];
  const list = [`Giám đốc ${org.orgName || 'Ban Quản lý dự án'};`];
  if (r.approver_level && r.approver_level !== 'director' && r.approver_name) {
    list.push(`${r.approver_name} (${LEVEL_LABELS[r.approver_level] || 'người duyệt'});`);
  }
  list.push('Phòng Hành chính - Tổng hợp.');
  return list;
});

function partWords(p) {
  if (p === 'am') return ' (buổi sáng)';
  if (p === 'pm') return ' (buổi chiều)';
  return '';
}

const rangeWords = computed(() => {
  const r = props.item;
  if (!r) return '';
  if (r.unit === 'hour') {
    return `ngày ${fmtPrintDate(r.from_date)}, từ ${r.from_time || ''} đến ${r.to_time || ''} (${fmtPrintNum(r.hours)} giờ)`;
  }
  if (r.from_date === r.to_date) {
    if (r.from_part === 'am' || r.from_part === 'pm') {
      return `${r.from_part === 'am' ? 'buổi sáng' : 'buổi chiều'} ngày ${fmtPrintDate(r.from_date)}`;
    }
    return `ngày ${fmtPrintDate(r.from_date)}`;
  }
  return `từ ngày ${fmtPrintDate(r.from_date)}${partWords(r.from_part)} đến hết ngày ${fmtPrintDate(r.to_date)}${partWords(r.to_part)}`;
});

const decidedText = computed(() => {
  const s = props.item?.status;
  if (s === 'approved') return 'Đồng ý';
  if (s === 'rejected') return 'Không đồng ý';
  return '';
});

const statusVerb = computed(() => {
  const s = props.item?.status;
  if (s === 'approved') return 'duyệt';
  if (s === 'rejected') return 'cho ý kiến không duyệt';
  return 'hủy';
});

const signatures = computed(() => {
  const r = props.item;
  if (!r) return [];
  const approver = r.decided_by_name || r.approver_name || '';
  return [
    { title: 'NGƯỜI DUYỆT', note: '(Ký, ghi rõ họ tên)', name: r.status === 'pending' ? '' : approver },
    { title: 'NGƯỜI LÀM ĐƠN', note: '(Ký, ghi rõ họ tên)', name: r.user_name || '' }
  ];
});

async function downloadDocx() {
  if (!props.item?.id) return;
  try {
    await timeoffApi.docx(props.item.id);
  } catch (e) {
    toast.push(e?.message || 'Không tải được bản Word.', 'danger');
  }
}
</script>
