<template>
  <!-- Biểu mẫu vào sổ / sửa văn bản đến. `form` là đối tượng reactive của màn hình gọi. -->
  <div class="field-row">
    <div class="field-group">
      <label>Ngày đến *</label>
      <NDatePicker v-model:formatted-value="form.received_date" type="date" value-format="yyyy-MM-dd" format="dd/MM/yyyy" style="width: 100%" />
      <small v-if="nextNumber" class="faint">Số đến dự kiến: <b class="tabular">{{ nextNumber }}</b></small>
    </div>
    <div class="field-group"><label>Nguồn nhận</label><NSelect v-model:value="form.channel" :options="opts(meta?.channels)" clearable /></div>
  </div>
  <div class="field-row">
    <div class="field-group"><label>Số ký hiệu</label><NInput v-model:value="form.symbol" /></div>
    <div class="field-group"><label>Ngày văn bản</label><NDatePicker v-model:formatted-value="form.doc_date" type="date" value-format="yyyy-MM-dd" format="dd/MM/yyyy" clearable style="width: 100%" /></div>
  </div>
  <div class="field-group">
    <label>Cơ quan ban hành *</label>
    <NAutoComplete v-model:value="form.issuer" :options="issuers" placeholder="Gõ để gợi ý cơ quan đã nhận" @update:value="suggest" @focus="suggest(form.issuer)" />
  </div>
  <div class="field-row">
    <div class="field-group"><label>Loại văn bản *</label><NSelect v-model:value="form.type_code" :options="(meta?.types || []).map((t) => ({ value: t.code, label: t.name }))" filterable /></div>
    <div class="field-group"><label>Số trang</label><NInputNumber v-model:value="form.pages" :min="1" clearable style="width: 100%" /></div>
  </div>
  <div class="field-group"><label>Trích yếu nội dung *</label><NInput v-model:value="form.summary" type="textarea" :rows="3" /></div>
  <div class="field-row">
    <div class="field-group"><label>Độ khẩn</label><NSelect v-model:value="form.urgency" :options="opts(meta?.urgency)" /></div>
    <div class="field-group"><label>Độ mật</label><NSelect v-model:value="form.secrecy" :options="opts(meta?.secrecy)" /></div>
  </div>
  <template v-if="form.secrecy !== 'normal'">
    <SecretFields v-model:until="form.secret_until" v-model:marks="form.secret_marks" :meta="meta" :secrecy="form.secrecy" />
    <div class="field-group"><label>Người được xem văn bản mật</label><UserSelect v-model="form.viewer_ids" multiple /></div>
  </template>
  <div class="field-row">
    <div class="field-group"><label>Hạn xử lý</label><NDatePicker v-model:formatted-value="form.due_date" type="date" value-format="yyyy-MM-dd" format="dd/MM/yyyy" clearable style="width: 100%" /></div>
    <div class="field-group"><label>Ngày có hiệu lực</label><NDatePicker v-model:formatted-value="form.effective_date" type="date" value-format="yyyy-MM-dd" format="dd/MM/yyyy" clearable style="width: 100%" /></div>
    <div class="field-group"><label>Ngày hết hiệu lực</label><NDatePicker v-model:formatted-value="form.expiry_date" type="date" value-format="yyyy-MM-dd" format="dd/MM/yyyy" clearable style="width: 100%" /></div>
  </div>
  <div class="field-group"><label>Ghi chú</label><NInput v-model:value="form.note" type="textarea" :rows="2" /></div>
</template>

<script setup>
import { onMounted, ref, watch } from 'vue';
import { NAutoComplete, NDatePicker, NInput, NInputNumber, NSelect } from 'naive-ui';
import { docsApi } from '@/api/docs';
import UserSelect from '@/components/shared/UserSelect.vue';
import SecretFields from './SecretFields.vue';
import { opts } from './docsFields';

const props = defineProps({
  form: { type: Object, required: true },
  meta: { type: Object, default: null },
  showNext: { type: Boolean, default: false }
});

const issuers = ref([]);
const nextNumber = ref('');
let timer = null;

function suggest(v) {
  clearTimeout(timer);
  timer = setTimeout(async () => {
    try { issuers.value = (await docsApi.inIssuers(String(v || '').trim())).slice(0, 12); } catch { issuers.value = []; }
  }, 200);
}
// Số đến chỉ là dự kiến: máy chủ cấp số thật lúc lưu.
async function loadNext() {
  if (!props.showNext) return;
  try {
    const r = await docsApi.inNextNumber(String(props.form.received_date || '').slice(0, 4));
    nextNumber.value = `${r.number}/${r.year}`;
  } catch { nextNumber.value = ''; }
}
watch(() => props.form.received_date, loadNext);
onMounted(loadNext);
</script>
