<template>
  <!-- Biểu mẫu soạn / sửa văn bản nội bộ. `form` là đối tượng reactive của màn hình gọi. -->
  <div class="field-row">
    <div class="field-group"><label>Sổ văn bản *</label><NSelect v-model:value="form.book_id" :options="bookOpts" :disabled="locked" @update:value="onBook" /></div>
    <div class="field-group"><label>Loại văn bản *</label><NSelect v-model:value="form.type_code" :options="typeOpts" :disabled="locked" filterable /></div>
    <div class="field-group"><label>Đơn vị soạn *</label><DeptSelect v-model="form.dept_id" :disabled="locked" /></div>
  </div>
  <p v-if="preview" class="faint" style="margin: -4px 0 10px">Ký hiệu sẽ cấp (dự kiến): <b class="mono">{{ preview }}</b></p>
  <div class="field-group"><label>Trích yếu *</label><NInput v-model:value="form.summary" /></div>
  <div class="field-group"><label>Nội dung</label><NInput v-model:value="form.content" type="textarea" :rows="5" /></div>
  <div class="field-row">
    <div class="field-group"><label>Người ký</label><UserSelect v-model="form.signer_id" /></div>
    <div class="field-group"><label>Độ khẩn</label><NSelect v-model:value="form.urgency" :options="opts(meta?.urgency)" /></div>
    <div class="field-group"><label>Hạn đọc</label><NDatePicker v-model:formatted-value="form.read_deadline" type="date" value-format="yyyy-MM-dd" format="dd/MM/yyyy" clearable style="width: 100%" /></div>
  </div>
  <div class="field-row">
    <div class="field-group"><label>Ngày có hiệu lực</label><NDatePicker v-model:formatted-value="form.effective_date" type="date" value-format="yyyy-MM-dd" format="dd/MM/yyyy" clearable style="width: 100%" /></div>
    <div class="field-group"><label>Ngày hết hiệu lực</label><NDatePicker v-model:formatted-value="form.expiry_date" type="date" value-format="yyyy-MM-dd" format="dd/MM/yyyy" clearable style="width: 100%" /></div>
  </div>
  <div class="field-row">
    <div class="field-group"><label>Phòng nhận</label><DeptSelect v-model="form.recipient_dept_ids" multiple /></div>
    <div class="field-group"><label>Cá nhân nhận</label><UserSelect v-model="form.recipient_user_ids" multiple /></div>
  </div>
  <div style="margin-bottom: 10px"><NCheckbox v-model:checked="form.require_confirm">Yêu cầu xác nhận đã đọc</NCheckbox></div>
  <div class="field-group"><label>Ghi chú</label><NInput v-model:value="form.note" type="textarea" :rows="2" /></div>
</template>

<script setup>
import { computed, ref, watch } from 'vue';
import { NCheckbox, NDatePicker, NInput, NSelect } from 'naive-ui';
import { docsApi } from '@/api/docs';
import UserSelect from '@/components/shared/UserSelect.vue';
import DeptSelect from '@/components/shared/DeptSelect.vue';
import { opts } from './docsFields';

const props = defineProps({
  form: { type: Object, required: true },
  meta: { type: Object, default: null },
  books: { type: Array, default: () => [] },
  locked: { type: Boolean, default: false },
  showPreview: { type: Boolean, default: false }
});

const preview = ref('');
const bookOpts = computed(() => props.books.filter((b) => (b.active !== false && b.active !== 0) || b.id === props.form.book_id).map((b) => ({ value: b.id, label: b.name })));
// Loại văn bản theo sổ đã chọn; sổ không giới hạn loại thì nhận mọi loại dùng cho văn bản đi/nội bộ.
function typesOf(bookId) {
  const codes = props.books.find((b) => b.id === bookId)?.type_codes || [];
  return (props.meta?.types || []).filter((t) => t.scope !== 'in' && (!codes.length || codes.includes(t.code)));
}
const typeOpts = computed(() => typesOf(props.form.book_id).map((t) => ({ value: t.code, label: t.name })));
function onBook(id) {
  const list = typesOf(id);
  if (!list.some((t) => t.code === props.form.type_code)) props.form.type_code = list[0]?.code || null;
}
watch(() => [props.form.book_id, props.form.type_code, props.form.dept_id], async ([book_id, type_code, dept_id]) => {
  preview.value = '';
  if (!props.showPreview || !book_id || !type_code || !dept_id) return;
  try { preview.value = (await docsApi.intPreviewSymbol({ book_id, type_code, dept_id }))?.symbol || ''; } catch { /* chỉ là gợi ý */ }
}, { immediate: true });
</script>
