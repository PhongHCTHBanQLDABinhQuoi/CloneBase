<template>
  <BaseModal :open="open" :title="item ? 'Sửa biểu mẫu công khai' : 'Tạo biểu mẫu công khai'" width="720px" @close="emit('close')">
    <PiiNotice :texts="[form.name, form.intro, form.fields.filter((f) => f.on).map((f) => [f.label, f.help, f.col.name])]" />
    <div class="field-group"><label>Tên biểu mẫu *</label><NInput v-model:value="form.name" :maxlength="200" /></div>
    <div class="field-group"><label>Lời giới thiệu</label><NInput v-model:value="form.intro" type="textarea" :autosize="{ minRows: 2, maxRows: 5 }" :maxlength="4000" /></div>
    <div class="field-group"><label>Lời cảm ơn sau khi gửi</label><NInput v-model:value="form.thanks" type="textarea" :autosize="{ minRows: 2, maxRows: 4 }" :maxlength="2000" /></div>
    <div class="field-group"><NCheckbox v-model:checked="form.enabled">Đang nhận phản hồi</NCheckbox></div>
    <label>Trường trên biểu mẫu (cột bắt buộc của bảng phải có mặt)</label>
    <div v-for="(f, idx) in form.fields" :key="f.col.id" class="fld">
      <NCheckbox v-model:checked="f.on" :disabled="f.col.required && f.on">{{ f.col.name }} <span class="faint">({{ f.col.type_label }})</span></NCheckbox>
      <div v-if="f.on" class="fld-opts">
        <NInput v-model:value="f.label" size="small" placeholder="Nhãn hiển thị" :maxlength="200" />
        <NInput v-model:value="f.help" size="small" placeholder="Hướng dẫn" :maxlength="500" />
        <NCheckbox v-model:checked="f.required" :disabled="f.col.required">Bắt buộc</NCheckbox>
      </div>
      <div v-if="f.on && !f.col.required && sources(idx).length" class="fld-opts">
        <NSelect v-model:value="f.when" :options="sources(idx)" clearable size="small" :aria-label="`Chỉ hiện ${f.col.name} khi`" placeholder="Luôn hiện (hoặc: chỉ hiện khi…)" style="min-width: 220px" @update:value="f.value = null" />
        <NSelect v-if="isChoice(f.when)" v-model:value="f.value" :options="choicesOf(f.when)" size="small" aria-label="Có giá trị" placeholder="bằng giá trị…" style="min-width: 180px" />
        <span v-else-if="f.when" class="faint">được đánh dấu</span>
      </div>
    </div>
    <template #footer>
      <BaseButton variant="ghost" @click="emit('close')">Hủy</BaseButton>
      <BaseButton :loading="saving" :disabled="!form.name.trim() || !form.fields.some((f) => f.on)" @click="save">Lưu</BaseButton>
    </template>
  </BaseModal>
</template>

<script setup>
import { reactive, ref, watch } from 'vue';
import { NCheckbox, NInput, NSelect } from 'naive-ui';
import { tablesApi } from '@/api/tables';
import { useToastStore } from '@/stores/toast';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import PiiNotice from './PiiNotice.vue';

const props = defineProps({
  open: { type: Boolean, default: false },
  table: { type: Object, required: true },
  item: { type: Object, default: null },
  publicTypes: { type: Array, default: () => [] }
});
const emit = defineEmits(['close', 'saved']);
const toast = useToastStore();
const saving = ref(false);
const form = reactive({ name: '', intro: '', thanks: '', enabled: true, fields: [] });

watch(() => props.open, (open) => {
  if (!open) return;
  const it = props.item;
  form.name = it?.name || '';
  form.intro = it?.intro || '';
  form.thanks = it?.thanks || '';
  form.enabled = it ? it.enabled : true;
  const cols = props.table.columns.filter((c) => props.publicTypes.includes(c.type));
  const saved = it?.fields || [];
  // Giữ thứ tự trường đã lưu, cột còn lại theo thứ tự bảng.
  const ordered = [...saved.map((s) => cols.find((c) => c.id === s.col_id)).filter(Boolean), ...cols.filter((c) => !saved.some((s) => s.col_id === c.id))];
  form.fields = ordered.map((col) => {
    const s = saved.find((x) => x.col_id === col.id);
    return { col, on: !!s || col.required, label: s?.label || col.name, help: s?.help || '', required: !!s?.required || col.required, when: s?.show_if?.col_id ?? null, value: s?.show_if?.value ?? null };
  });
});

/** Trường đứng trên, đang dùng, thuộc loại làm điều kiện được. */
const sources = (idx) => form.fields.slice(0, idx).filter((x) => x.on && ['select', 'checkbox'].includes(x.col.type)).map((x) => ({ value: x.col.id, label: `Chỉ hiện khi "${x.col.name}"` }));
const fieldOf = (id) => form.fields.find((x) => x.col.id === id);
const isChoice = (id) => fieldOf(id)?.col.type === 'select';
const choicesOf = (id) => (fieldOf(id)?.col.options?.choices || []).map((c) => ({ value: c.label ?? c, label: c.label ?? c }));
function rule(f, idx) {
  if (f.col.required || !sources(idx).some((o) => o.value === f.when)) return {};
  return { show_if: { col_id: f.when, value: isChoice(f.when) ? f.value : '1' } };
}

async function save() {
  saving.value = true;
  try {
    const body = {
      name: form.name.trim(), intro: form.intro, thanks: form.thanks, enabled: form.enabled ? 1 : 0,
      fields: form.fields.flatMap((f, idx) => (f.on ? [{ col_id: f.col.id, label: f.label, help: f.help, required: f.required, ...rule(f, idx) }] : []))
    };
    if (props.item) await tablesApi.updateForm(props.table.id, props.item.id, body);
    else await tablesApi.createForm(props.table.id, body);
    toast.push('Đã lưu biểu mẫu', 'ok');
    emit('saved');
  } catch (e) {
    toast.push(e.message, 'danger');
  } finally {
    saving.value = false;
  }
}
</script>

<style scoped>
.fld { padding: 8px 0; border-bottom: 1px solid var(--border); }
.fld-opts { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin: 6px 0 0 24px; }
.fld-opts .n-input { width: 220px; }
</style>
