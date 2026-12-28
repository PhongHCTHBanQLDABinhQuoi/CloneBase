<template>
  <!-- Biểu mẫu soạn / sửa đầy đủ văn bản đi. `form` là đối tượng reactive của màn hình gọi. -->
  <div class="field-row">
    <div class="field-group"><label>Loại văn bản *</label><NSelect v-model:value="form.type_code" :options="typeOpts" :disabled="locked" filterable @update:value="suggestSigner" /></div>
    <div class="field-group"><label>Phòng soạn *</label><DeptSelect v-model="form.dept_id" :disabled="locked" /></div>
  </div>
  <p v-if="preview" class="faint" style="margin: -4px 0 10px">Ký hiệu sẽ cấp (dự kiến): <b class="mono">{{ preview }}</b></p>
  <div class="field-group"><label>Trích yếu *</label><NInput v-model:value="form.summary" type="textarea" :rows="3" /></div>
  <div class="field-row">
    <div class="field-group"><label>Hình thức ký</label><NSelect v-model:value="form.sign_mode" :options="opts(meta?.signModes)" @update:value="suggestByMode" /></div>
    <div class="field-group"><label>Người ký *</label><UserSelect v-model="form.signer_id" /></div>
    <div class="field-group"><label>Người ký nháy</label><UserSelect v-model="form.reviewer_id" /></div>
  </div>
  <div class="field-group">
    <label>Trả lời văn bản đến</label>
    <NSelect v-model:value="form.reply_to_incoming_id" :options="incoming" filterable clearable placeholder="Không trả lời văn bản nào" />
  </div>
  <div class="field-row">
    <div class="field-group"><label>Độ khẩn</label><NSelect v-model:value="form.urgency" :options="opts(meta?.urgency)" /></div>
    <div class="field-group"><label>Độ mật</label><NSelect v-model:value="form.secrecy" :options="opts(meta?.secrecy)" :disabled="locked" /></div>
    <div class="field-group"><label>Số bản</label><NInputNumber v-model:value="form.copies" :min="1" style="width: 100%" /></div>
  </div>
  <SecretFields v-if="form.secrecy !== 'normal'" v-model:until="form.secret_until" v-model:marks="form.secret_marks" :meta="meta" :secrecy="form.secrecy" />
  <div class="field-group"><label>Nơi nhận (ghi trên văn bản)</label><NInput v-model:value="form.recipients" type="textarea" :rows="2" /></div>
  <div class="field-row">
    <div class="field-group"><label>Nơi nhận nội bộ (phòng)</label><DeptSelect v-model="form.internal_dept_ids" multiple /></div>
    <div class="field-group"><label>Nơi nhận nội bộ (cá nhân)</label><UserSelect v-model="form.internal_user_ids" multiple /></div>
  </div>
  <div class="field-row">
    <div class="field-group"><label>Ngày có hiệu lực</label><NDatePicker v-model:formatted-value="form.effective_date" type="date" value-format="yyyy-MM-dd" format="dd/MM/yyyy" clearable style="width: 100%" /></div>
    <div class="field-group"><label>Ngày hết hiệu lực</label><NDatePicker v-model:formatted-value="form.expiry_date" type="date" value-format="yyyy-MM-dd" format="dd/MM/yyyy" clearable style="width: 100%" /></div>
  </div>
  <div class="field-group"><label>Ghi chú</label><NInput v-model:value="form.note" type="textarea" :rows="2" /></div>
</template>

<script setup>
import { computed, onMounted, ref, watch } from 'vue';
import { NDatePicker, NInput, NInputNumber, NSelect } from 'naive-ui';
import { docsApi } from '@/api/docs';
import UserSelect from '@/components/shared/UserSelect.vue';
import DeptSelect from '@/components/shared/DeptSelect.vue';
import SecretFields from './SecretFields.vue';
import { opts } from './docsFields';

const props = defineProps({
  form: { type: Object, required: true },
  meta: { type: Object, default: null },
  locked: { type: Boolean, default: false },
  showPreview: { type: Boolean, default: false }
});

const incoming = ref([]);
const preview = ref('');
const typeOpts = computed(() => (props.meta?.types || []).filter((t) => t.scope !== 'in').map((t) => ({ value: t.code, label: t.name })));

// Gợi ý theo loại văn bản: loại được ký thừa lệnh thì TL., còn lại Giám đốc ký. Người soạn vẫn đổi được.
function suggestSigner(code) {
  const t = (props.meta?.types || []).find((x) => x.code === code);
  props.form.sign_mode = t?.tl ? 'tl' : 'gd';
  suggestByMode(props.form.sign_mode);
}
function suggestByMode(mode) {
  if (mode === 'gd') props.form.signer_id = props.meta?.directorId || null;
  else if (mode === 'kt') props.form.signer_id = props.meta?.deputyIds?.[0] || null;
  else props.form.signer_id = null;
}
watch(() => [props.form.type_code, props.form.dept_id, props.form.secrecy], async ([type_code, dept_id, secrecy]) => {
  preview.value = '';
  if (!props.showPreview || !type_code || !dept_id) return;
  try { preview.value = (await docsApi.outPreviewSymbol({ type_code, dept_id, secrecy }))?.symbol || ''; } catch { /* chỉ là gợi ý */ }
}, { immediate: true });
onMounted(async () => {
  try {
    const list = await docsApi.inOptions('');
    incoming.value = (Array.isArray(list) ? list : []).map((x) => ({ value: x.id, label: x.label }));
  } catch { incoming.value = []; }
});
</script>
