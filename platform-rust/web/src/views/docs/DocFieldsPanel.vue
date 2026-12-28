<template>
  <div>
    <StateView :state="state" icon="settings" title="Chưa có trường bổ sung nào" :message="error" @retry="load">
      <ul class="fp">
        <li v-for="f in fields" :key="f.id">
          <div class="fp-main">
            <b>{{ f.label }}</b> <span class="mono faint">{{ f.code }}</span>
            <div class="faint">{{ KINDS[f.kind] }}{{ f.type_code ? ` · chỉ ${typeName(f.type_code)}` : '' }} · {{ meta?.cfTypes?.[f.field_type] || f.field_type }}{{ f.required ? ' · bắt buộc' : '' }}{{ f.active ? '' : ' · đang ẩn' }}</div>
          </div>
          <BaseButton variant="ghost" size="sm" @click="edit(f)">Sửa</BaseButton>
          <BaseButton variant="ghost" size="sm" @click="deleting = f">Xóa</BaseButton>
        </li>
      </ul>
    </StateView>

    <form class="fp-form" @submit.prevent="save">
      <h4>{{ form.id ? 'Sửa trường' : 'Thêm trường' }}</h4>
      <div class="field-row">
        <div class="field-group"><label>Tên trường *</label><NInput v-model:value="form.label" :maxlength="100" /></div>
        <div class="field-group"><label>Kiểu dữ liệu *</label><NSelect v-model:value="form.field_type" :options="opts(meta?.cfTypes)" /></div>
      </div>
      <div class="field-row">
        <div class="field-group"><label>Sổ văn bản *</label><NSelect v-model:value="form.kind" :disabled="!!form.id" :options="opts(KINDS)" /></div>
        <div class="field-group"><label>Chỉ loại văn bản</label><NSelect v-model:value="form.type_code" clearable filterable :options="(meta?.types || []).map((t) => ({ value: t.code, label: t.name }))" /></div>
      </div>
      <div v-if="form.field_type === 'select'" class="field-group"><label>Các lựa chọn (mỗi dòng một giá trị) *</label><NInput v-model:value="form.options" type="textarea" :rows="3" /></div>
      <div class="field-group"><label>Gợi ý nhập</label><NInput v-model:value="form.help" :maxlength="300" /></div>
      <div class="fp-actions">
        <NCheckbox v-model:checked="form.required">Bắt buộc nhập</NCheckbox>
        <NCheckbox v-model:checked="form.active">Đang dùng</NCheckbox>
      </div>
      <div class="fp-actions">
        <BaseButton type="submit" size="sm" variant="primary" :loading="saving">{{ form.id ? 'Lưu trường' : 'Thêm trường' }}</BaseButton>
        <BaseButton v-if="form.id" variant="ghost" size="sm" @click="reset">Hủy sửa</BaseButton>
      </div>
    </form>
    <ConfirmModal :open="!!deleting" title="Xóa trường bổ sung" :message="`Xóa trường “${deleting?.label || ''}”? Giá trị đã nhập không còn hiển thị.`" ok-text="Xóa" danger @close="deleting = null" @confirm="remove" />
  </div>
</template>

<script setup>
import { onMounted, reactive, ref } from 'vue';
import { NCheckbox, NInput, NSelect } from 'naive-ui';
import { docsApi } from '@/api/docs';
import { useToastStore } from '@/stores/toast';
import BaseButton from '@/components/ui/BaseButton.vue';
import StateView from '@/components/shared/StateView.vue';
import ConfirmModal from '@/components/shared/ConfirmModal.vue';
import { opts } from './docsFields';

const KINDS = { in: 'Văn bản đến', out: 'Văn bản đi', internal: 'Văn bản nội bộ' };
const toast = useToastStore();
const meta = ref(null);
const fields = ref([]);
const state = ref('loading');
const error = ref('');
const saving = ref(false);
const deleting = ref(null);
const empty = () => ({ id: null, kind: 'in', type_code: null, label: '', field_type: 'text', options: '', help: '', required: false, active: true });
const form = reactive(empty());
const typeName = (c) => (meta.value?.types || []).find((t) => t.code === c)?.name || c;
const reset = () => Object.assign(form, empty());
const edit = (f) => Object.assign(form, { id: f.id, kind: f.kind, type_code: f.type_code || null, label: f.label, field_type: f.field_type, options: (f.options || []).join('\n'), help: f.help || '', required: !!f.required, active: !!f.active });

// Đọc lại cả meta để hộp soạn thảo ở các sổ thấy ngay định nghĩa mới.
async function load() {
  state.value = 'loading';
  try {
    const [m, list] = await Promise.all([docsApi.meta(), docsApi.customFields()]);
    meta.value = m;
    fields.value = Array.isArray(list) ? list : [];
    state.value = fields.value.length ? 'ready' : 'empty';
  } catch (e) { error.value = e.message; state.value = 'error'; }
}
async function save() {
  if (!form.label.trim()) { toast.push('Vui lòng nhập tên trường.', 'warning'); return; }
  const { id, options, ...rest } = form;
  const body = { ...rest, label: form.label.trim(), options: form.field_type === 'select' ? options.split('\n').map((x) => x.trim()).filter(Boolean) : [] };
  if (form.field_type === 'select' && !body.options.length) { toast.push('Danh sách chọn cần ít nhất một lựa chọn.', 'warning'); return; }
  saving.value = true;
  try {
    if (id) await docsApi.updateCustomField(id, body);
    else await docsApi.createCustomField(body);
    toast.push('Đã lưu trường.', 'success');
    reset();
    await load();
  } catch (e) { toast.push(e.message, 'error'); }
  finally { saving.value = false; }
}
async function remove() {
  try { await docsApi.deleteCustomField(deleting.value.id); await load(); }
  catch (e) { toast.push(e.message, 'error'); }
  finally { deleting.value = null; }
}
onMounted(load);
</script>

<style scoped>
.fp { list-style: none; margin: 0; padding: 0; }
.fp li { display: flex; gap: 8px; align-items: flex-start; padding: 8px 0; border-bottom: 1px solid var(--border); }
.fp-main { flex: 1; min-width: 0; overflow-wrap: anywhere; }
.fp-form { margin-top: 14px; }
.fp-form h4 { margin: 0 0 8px; }
.fp-actions { display: flex; gap: 14px; flex-wrap: wrap; margin-bottom: 10px; }
</style>
