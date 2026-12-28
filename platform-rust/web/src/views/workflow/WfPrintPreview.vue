<template>
  <PrintSheet
    :open="open"
    :title="`In phiếu ${job?.code || ''}`"
    :file-title="`phieu-quy-trinh-${job?.code || job?.id || ''}`"
    subtitle="Xem trước bản in khổ A4: thông tin phiếu, các bước, người xử lý, thời điểm, trường dữ liệu"
    :doc-title="'PHIẾU XỬ LÝ CÔNG VIỆC THEO QUY TRÌNH'"
    :doc-subtitle="job?.template?.name || ''"
    :loading="loadingComments"
    @close="$emit('close')"
  >
    <template #toolbar>
      <label class="wpp-check">
        <input v-model="withComments" type="checkbox" @change="onToggleComments" />
        <span>In kèm thảo luận</span>
      </label>
      <button
        v-for="tpl in job?.print_templates || []"
        :key="tpl.id"
        type="button"
        class="ps-btn"
        @click="downloadDocx(tpl)"
      >
        <AppIcon name="download" :size="14" />
        <span>{{ tpl.name }}</span>
      </button>
    </template>

    <template v-if="job">
      <table class="ps-table" style="margin-bottom: 8px">
        <tbody>
          <tr>
            <td style="width: 36%">Mã phiếu</td>
            <td><b>{{ job.code }}</b><span v-if="job.counter_no">, số phiếu {{ job.counter_no }}</span></td>
          </tr>
          <tr>
            <td>Tiêu đề</td>
            <td><b>{{ job.title }}</b><span v-if="job.urgent"> (khẩn)</span></td>
          </tr>
          <tr v-if="job.template?.department_name">
            <td>Phòng phụ trách quy trình</td>
            <td>{{ job.template.department_name }}</td>
          </tr>
          <tr>
            <td>Người tạo phiếu</td>
            <td>{{ job.creator_name }}, {{ fmtPrintDateTime(job.created_at) }}</td>
          </tr>
          <tr>
            <td>Trạng thái</td>
            <td>{{ statusLine }}</td>
          </tr>
          <tr v-if="job.tags?.length">
            <td>Nhãn</td>
            <td>{{ job.tags.join(', ') }}</td>
          </tr>
          <tr v-if="job.description">
            <td>Mô tả, ghi chú</td>
            <td class="ps-pre">{{ job.description }}</td>
          </tr>
        </tbody>
      </table>

      <template v-if="hasGeneralFields">
        <div class="ps-sec-title">I. Thông tin chung</div>
        <table class="ps-table">
          <tbody>
            <template v-for="f in generalFields" :key="f.key">
              <tr v-if="f.type === 'title'">
                <td colspan="2" class="ps-bold">{{ f.label }}</td>
              </tr>
              <tr v-else>
                <td style="width: 36%">{{ f.label }}</td>
                <td>
                  <div v-if="f.type === 'richtext'" v-html="sanitizeHtml(job.data?.[f.key] || '')" />
                  <table v-else-if="f.type === 'table' && Array.isArray(job.data?.[f.key]) && job.data[f.key].length" class="ps-table ps-compact">
                    <thead>
                      <tr>
                        <th v-for="col in f.columns || []" :key="col.key">{{ col.label }}</th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr v-for="(row, ri) in job.data[f.key]" :key="ri">
                        <td v-for="col in f.columns || []" :key="col.key">{{ cellText(col, row?.[col.key]) }}</td>
                      </tr>
                    </tbody>
                  </table>
                  <span v-else class="ps-pre">{{ fieldText(f, job.data?.[f.key]) }}</span>
                </td>
              </tr>
            </template>
          </tbody>
        </table>
      </template>

      <div class="ps-sec-title">{{ hasGeneralFields ? 'II' : 'I' }}. Các bước xử lý</div>
      <table class="ps-table">
        <thead>
          <tr>
            <th style="width: 5%">TT</th>
            <th>Bước</th>
            <th>Người xử lý</th>
            <th>Nhận lúc</th>
            <th>Kết thúc</th>
            <th>Kết quả, ý kiến</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="(v, i) in job.visits || []" :key="v.id || i">
            <td class="ps-center">{{ i + 1 }}</td>
            <td>{{ v.step_no }}. {{ v.step_name }}</td>
            <td>
              {{ v.assignee_name || '' }}
              <div v-if="v.ended_by && v.ended_by !== v.assignee_id" style="font-size: 10.5pt">
                Thực hiện: {{ v.ended_by_name || '' }}
              </div>
            </td>
            <td>
              {{ fmtPrintDateTime(v.started_at) }}
              <div v-if="v.due_at" style="font-size: 10.5pt">hạn {{ fmtPrintDate(v.due_at) }}</div>
            </td>
            <td>{{ v.ended_at ? fmtPrintDateTime(v.ended_at) : 'Đang xử lý' }}</td>
            <td>
              {{ v.result ? (meta.visitResults?.[v.result] || v.result) : '' }}
              <div v-if="v.note" class="ps-pre">{{ v.note }}</div>
            </td>
          </tr>
          <tr v-if="!job.visits?.length">
            <td colspan="6" class="ps-center">Chưa có lượt xử lý</td>
          </tr>
        </tbody>
      </table>

      <template v-if="stepGroups.length">
        <div class="ps-sec-title">{{ hasGeneralFields ? 'III' : 'II' }}. Dữ liệu theo bước</div>
        <template v-for="g in stepGroups" :key="g.step.id || g.step.step_key">
          <div style="margin: 6px 0 3px" class="ps-italic">Bước {{ g.step.step_no }}. {{ g.step.name }}</div>
          <table class="ps-table">
            <tbody>
              <template v-for="f in g.fields" :key="f.key">
                <tr v-if="f.type === 'title'">
                  <td colspan="2" class="ps-bold">{{ f.label }}</td>
                </tr>
                <tr v-else>
                  <td style="width: 36%">{{ f.label }}</td>
                  <td>
                    <div v-if="f.type === 'richtext'" v-html="sanitizeHtml(job.data?.[f.key] || '')" />
                    <table v-else-if="f.type === 'table' && Array.isArray(job.data?.[f.key]) && job.data[f.key].length" class="ps-table ps-compact">
                      <thead>
                        <tr>
                          <th v-for="col in f.columns || []" :key="col.key">{{ col.label }}</th>
                        </tr>
                      </thead>
                      <tbody>
                        <tr v-for="(row, ri) in job.data[f.key]" :key="ri">
                          <td v-for="col in f.columns || []" :key="col.key">{{ cellText(col, row?.[col.key]) }}</td>
                        </tr>
                      </tbody>
                    </table>
                    <span v-else class="ps-pre">{{ fieldText(f, job.data?.[f.key]) }}</span>
                  </td>
                </tr>
              </template>
            </tbody>
          </table>
        </template>
      </template>

      <template v-if="withComments">
        <div class="ps-sec-title">Thảo luận</div>
        <table v-if="comments.length" class="ps-table">
          <thead>
            <tr>
              <th style="width: 5%">TT</th>
              <th style="width: 22%">Người viết</th>
              <th style="width: 18%">Thời gian</th>
              <th>Nội dung</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="(c, i) in comments" :key="c.id || i">
              <td class="ps-center">{{ i + 1 }}</td>
              <td>{{ c.user_name }}</td>
              <td>{{ fmtPrintDateTime(c.created_at) }}</td>
              <td class="ps-pre">{{ c.body }}</td>
            </tr>
          </tbody>
        </table>
        <div v-else class="ps-italic">Không có thảo luận</div>
      </template>

      <figure v-if="qr" class="wpp-qr">
        <img :src="qr.src" alt="Mã QR mở phiếu trên hệ thống" width="96" height="96" />
        <figcaption>Quét để tra cứu phiếu {{ job.code }} (cần đăng nhập)</figcaption>
      </figure>

      <PrintSignatures :columns="signatures" :space-height="80" />

      <p class="ps-note">In từ Hệ thống Quản trị – Điều hành lúc {{ fmtPrintDateTime(new Date()) }}.</p>
    </template>
  </PrintSheet>
</template>

<script setup>
import { computed, ref, watch } from 'vue';
import { api } from '@/api/client';
import { workflowApi } from '@/api/workflow';
import { useDirectoryStore } from '@/stores/directory';
import { useToastStore } from '@/stores/toast';
import { fmtMoney, fmtNumber, moneyToWords, sanitizeHtml } from '@/utils/format';
import AppIcon from '@/components/ui/AppIcon.vue';
import { PrintSheet, PrintSignatures, fmtPrintDate, fmtPrintDateTime } from '@/components/print';
import { cellText, isEmptyValue, jobStatus } from './wfUtils';

const props = defineProps({
  open: { type: Boolean, default: false },
  job: { type: Object, default: null },
  meta: { type: Object, default: () => ({}) }
});

defineEmits(['close']);

const dir = useDirectoryStore();
const toast = useToastStore();

const withComments = ref(false);
const comments = ref([]);
const loadingComments = ref(false);

const hiddenSet = computed(() => new Set(props.job?.hidden_fields || []));

const generalFields = computed(() => {
  const list = (props.job?.fields || []).filter((f) => !f.stage_key && !hiddenSet.value.has(f.key));
  return list;
});

const hasGeneralFields = computed(() => generalFields.value.some((f) => f.type !== 'title'));

const stepGroups = computed(() => {
  const j = props.job;
  if (!j?.steps?.length) return [];
  return j.steps
    .map((step) => ({
      step,
      fields: (j.fields || []).filter((f) => f.stage_key === step.step_key && !hiddenSet.value.has(f.key))
    }))
    .filter((g) => g.fields.some((f) => f.type !== 'title'));
});

const statusLine = computed(() => {
  const j = props.job;
  if (!j) return '';
  const parts = [jobStatus(j.status).label];
  if (j.status === 'active' && j.current_step) {
    const due = j.step_due_at ? `, hạn ${fmtPrintDateTime(j.step_due_at)}` : '';
    parts.push(`đang ở bước ${j.current_step.step_no}. ${j.current_step.name} (${j.assignee_name || ''} xử lý${due})`);
  }
  if (j.completed_at) parts.push(`hoàn thành lúc ${fmtPrintDateTime(j.completed_at)}`);
  if (j.failed_at) parts.push(`thất bại lúc ${fmtPrintDateTime(j.failed_at)}: ${j.fail_reason || ''}`);
  if (j.cancelled_at) parts.push(`hủy lúc ${fmtPrintDateTime(j.cancelled_at)}: ${j.cancel_reason || ''}`);
  return parts.join(', ');
});

const signatures = computed(() => {
  const j = props.job;
  if (!j) return [];
  const lastHandler = [...(j.visits || [])].reverse().find((v) => v.ended_by) || null;
  const rightName = j.status === 'active'
    ? (j.assignee_name || '')
    : (lastHandler ? (lastHandler.ended_by_name || lastHandler.assignee_name || '') : (j.assignee_name || ''));
  return [
    { title: 'NGƯỜI TẠO PHIẾU', note: '(Ký, ghi rõ họ tên)', name: j.creator_name || '' },
    { title: j.status === 'active' ? 'NGƯỜI ĐANG XỬ LÝ' : 'NGƯỜI XỬ LÝ CUỐI', note: '(Ký, ghi rõ họ tên)', name: rightName }
  ];
});

function fieldText(f, v) {
  if (f.type === 'checkbox') return v ? 'Có' : 'Không';
  if (isEmptyValue(v)) return '';
  const fm = props.job?.files_meta || {};
  switch (f.type) {
    case 'money':
    case 'currency':
      return `${fmtMoney(v)} (${moneyToWords(v)})`;
    case 'formula':
      return f.format === 'money' ? `${fmtMoney(v)} (${moneyToWords(v)})` : fmtNumber(v, 4);
    case 'table_ref':
      return v && typeof v === 'object' ? (v.label || `#${v.id}`) : String(v);
    case 'int':
    case 'float':
    case 'number':
      return fmtNumber(v, 4);
    case 'date':
      return fmtPrintDate(v);
    case 'datetime':
      return fmtPrintDateTime(v);
    case 'user':
      return dir.userName(v);
    case 'users':
      return (Array.isArray(v) ? v : [v]).map((id) => dir.userName(id)).join(', ');
    case 'select_multi':
      return (Array.isArray(v) ? v : [v]).join(', ');
    case 'file':
      return (Array.isArray(v) ? v : []).map((id) => fm[id]?.original_name).filter(Boolean).join('; ');
    default:
      return String(v);
  }
}

async function onToggleComments() {
  if (!withComments.value || !props.job?.id) {
    comments.value = [];
    return;
  }
  loadingComments.value = true;
  try {
    const res = await api.get('/api/comments', { query: { entity: 'workflow_job', entity_id: props.job.id } });
    comments.value = Array.isArray(res) ? res : [];
  } catch {
    comments.value = [];
  } finally {
    loadingComments.value = false;
  }
}

async function downloadDocx(tpl) {
  try {
    await workflowApi.printJob(props.job.id, tpl.id, withComments.value || !!tpl.include_comments);
  } catch (e) {
    toast.push(e?.message || 'Không tải được mẫu Word.', 'danger');
  }
}

watch(
  () => [props.open, props.job?.id],
  () => {
    withComments.value = false;
    comments.value = [];
  }
);

// Mã QR chỉ là tiện ích: không lấy được thì bản in vẫn đủ nội dung.
const qr = ref(null);
watch(() => [props.open, props.job?.id], async ([open, id]) => {
  qr.value = null;
  if (!open || !id) return;
  const res = await workflowApi.qr(id).catch(() => null);
  if (res && props.job?.id === id) qr.value = { src: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(res.svg)}` };
}, { immediate: true });
</script>

<style scoped>
.wpp-check {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 13px;
  color: #e2e8f0;
  cursor: pointer;
  margin-right: 4px;
}
.wpp-qr { display: flex; align-items: center; gap: 10px; margin: 12px 0; font-size: 11px; break-inside: avoid; }
</style>
