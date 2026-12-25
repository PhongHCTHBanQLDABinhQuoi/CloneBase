<template>
  <PrintSheet
    :open="open"
    :landscape="true"
    :title="`In biên bản kết quả — ${campaign?.title || ''}`"
    :file-title="`bien-ban-tuyen-dung-${campaign?.code || campaign?.id || ''}`"
    subtitle="Xem trước bản in khổ A4 ngang: in, ký, đóng dấu và đính kèm lại vào đợt tuyển dụng"
    left-title="HỘI ĐỒNG TUYỂN DỤNG"
    place="Bình Quới"
    :date-text="fmtLongDate(campaign?.finalized_at)"
    :doc-title="'BIÊN BẢN\nTổng hợp kết quả tuyển dụng'"
    :doc-subtitle="subtitleText"
    :loading="loading"
    :error="error"
    @close="$emit('close')"
  >
    <template v-if="data">
      <p class="ps-justify">Hội đồng tuyển dụng {{ org.orgName || '' }} gồm:</p>
      <div v-for="m in data.council || []" :key="m.user_id" style="margin: 2px 0 2px 18px">
        - {{ m.full_name }}<span v-if="m.title">, {{ m.title }}</span>: {{ ROLE_LABELS[m.role] || m.role }}
      </div>

      <p class="ps-justify" style="margin-top: 8px">
        Hội đồng đã tổ chức xét chọn theo các vòng: {{ roundNames }}.
        Người trúng tuyển là người có điểm vòng tính kết quả
        <template v-if="data.final_round && data.final_round.scoring !== 'pass_fail'">
          từ {{ fmtPrintNum(data.final_round.pass_score) }} điểm trở lên
        </template>
        <template v-else>đạt yêu cầu</template><template v-if="data.use_priority">, cộng điểm ưu tiên (nếu có)</template>,
        lấy theo thứ tự từ cao xuống thấp trong phạm vi chỉ tiêu của từng vị trí. Kết quả như sau:
      </p>

      <template v-for="p in data.positions || []" :key="p.id">
        <p style="margin-top: 10px"><b>Vị trí: {{ p.position_name }}</b>, chỉ tiêu {{ p.quota }}</p>
        <table class="ps-table ps-compact">
          <thead>
            <tr>
              <th style="width: 4%">STT</th>
              <th>Họ và tên</th>
              <th style="width: 10%">Ngày sinh</th>
              <th style="width: 7%">Giới tính</th>
              <th v-for="rd in data.rounds || []" :key="rd.id" style="width: 7.5%">Vòng {{ rd.seq }}</th>
              <th style="width: 7.5%">Điểm ưu tiên</th>
              <th style="width: 7.5%">Tổng điểm</th>
              <th style="width: 6.5%">Xếp hạng</th>
              <th style="width: 14%">Kết quả</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="(x, i) in p.candidates || []" :key="x.id">
              <td class="ps-center">{{ i + 1 }}</td>
              <td>{{ x.full_name }}</td>
              <td class="ps-center">{{ fmtPrintDate(x.birth_date) }}</td>
              <td class="ps-center">{{ x.gender || '' }}</td>
              <td v-for="rd in data.rounds || []" :key="rd.id" class="ps-center">
                {{ roundScoreText(x, rd) }}
              </td>
              <td class="ps-center">{{ x.priority_points ? fmtPrintNum(x.priority_points) : '' }}</td>
              <td class="ps-center">{{ fmtPrintNum(x.total_score) }}</td>
              <td class="ps-center">{{ x.rank_no || '' }}</td>
              <td>{{ candidateResultText(x) }}</td>
            </tr>
            <tr v-if="!(p.candidates || []).length">
              <td :colspan="8 + (data.rounds?.length || 0)" class="ps-center">Không có ứng viên</td>
            </tr>
          </tbody>
        </table>
      </template>

      <p class="ps-justify" style="margin-top: 10px">
        Biên bản được lập thành 02 bản, 01 bản lưu hồ sơ tuyển dụng, 01 bản trình người đứng đầu đơn vị công nhận kết quả.
      </p>

      <PrintSignatures :columns="signatures" :space-height="80" />
    </template>
  </PrintSheet>
</template>

<script setup>
import { computed, ref, watch } from 'vue';
import { api } from '@/api/client';
import {
  PrintSheet,
  PrintSignatures,
  fmtLongDate,
  fmtPrintDate,
  fmtPrintNum,
  useOrgInfo
} from '@/components/print';

const props = defineProps({
  open: { type: Boolean, default: false },
  campaignId: { type: [Number, String], default: null }
});

defineEmits(['close']);

const org = useOrgInfo();
const data = ref(null);
const loading = ref(false);
const error = ref('');

const ROLE_LABELS = {
  chair: 'Chủ tịch hội đồng',
  vice_chair: 'Phó Chủ tịch hội đồng',
  secretary: 'Ủy viên kiêm thư ký',
  member: 'Ủy viên'
};

const RESULT_LABELS = {
  passed: 'Trúng tuyển',
  not_passed: 'Không trúng tuyển',
  tie: 'Đồng điểm, chờ quyết định'
};

const campaign = computed(() => data.value?.campaign || null);
const roundNames = computed(() => (data.value?.rounds || []).map((r) => r.name).join('; '));
const subtitleText = computed(() => {
  const c = campaign.value;
  if (!c) return '';
  const code = c.code ? ` (${c.code})` : '';
  const method = c.method_label ? `, hình thức: ${String(c.method_label).toLowerCase()}` : '';
  return `${c.title}${code}${method}`;
});

function roundScoreText(cand, rd) {
  const rr = (cand.round_results || []).find((y) => y.round_id === rd.id) || {};
  if (rd.scoring === 'pass_fail') {
    if (rr.passed === 1 || rr.passed === true) return 'Đạt';
    if (rr.passed === 0 || rr.passed === false) return 'Không đạt';
    return '';
  }
  return fmtPrintNum(rr.score);
}

function candidateResultText(cand) {
  if (cand.status === 'rejected') {
    return `Bị loại${cand.reject_reason ? ` (${cand.reject_reason})` : ''}`;
  }
  return RESULT_LABELS[cand.result] || '';
}

const signatures = computed(() => {
  const council = data.value?.council || [];
  const secretary = council.find((x) => x.role === 'secretary');
  const chair = council.find((x) => x.role === 'chair');
  return [
    { title: 'THƯ KÝ HỘI ĐỒNG', note: '(Ký, ghi rõ họ tên)', name: secretary?.full_name || '' },
    { title: 'CHỦ TỊCH HỘI ĐỒNG', note: '(Ký, ghi rõ họ tên)', name: chair?.full_name || '' }
  ];
});

async function load() {
  if (!props.campaignId) return;
  loading.value = true;
  error.value = '';
  data.value = null;
  try {
    data.value = await api.get(`/api/recruit/campaigns/${props.campaignId}/result`);
  } catch (e) {
    error.value = e?.message || 'Không tải được dữ liệu biên bản kết quả.';
  } finally {
    loading.value = false;
  }
}

watch(
  () => [props.open, props.campaignId],
  ([isOpen]) => {
    if (isOpen) load();
  }
);
</script>
