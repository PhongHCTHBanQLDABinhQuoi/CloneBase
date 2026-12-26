<template>
  <BaseModal :open="!!template" :title="`Nhập phiếu từ tệp — ${template?.name || ''}`" width="820px" @close="$emit('close')">
    <div class="wi-guide faint">
      <b>Hướng dẫn định dạng:</b> Tệp UTF-8; ngày <code>dd/mm/yyyy</code>; số tiền <code>1.234.567</code>; nhiều lựa chọn cách nhau dấu <code>;</code>; người dùng ghi tên đăng nhập hoặc họ tên; trường kiểu Tệp không nhập từ tệp.
      <BaseButton variant="link" size="sm" style="margin-left: 6px" @click="downloadSampleCsv">Tải CSV mẫu</BaseButton>
    </div>
    <div class="field-group"><label>Tệp CSV hoặc Excel (.xlsx), tối đa 5 MB / 3.000 dòng</label><input :key="template?.id" type="file" accept=".csv,.txt,.xlsx" aria-label="Tệp phiếu cần nhập" @change="pick" /></div>
    <div v-if="busy && !preview" class="faint">Đang đọc tệp...</div>
    <template v-if="preview">
      <p class="faint">{{ preview.total }} dòng dữ liệu</p>
      <div v-for="(h, i) in preview.headers" :key="i" class="wi-map">
        <div><b>{{ h || `Cột ${i + 1}` }}</b><div class="faint">{{ preview.sample.map((r) => r[i]).filter(Boolean).slice(0, 2).join(' · ') }}</div></div>
        <NSelect v-model:value="mapping[i]" :options="targetOptions" />
      </div>
      <div class="field-group"><label>Bước bắt đầu</label><NSelect v-model:value="startStep" :options="preview.steps.map((s) => ({ value: s.id, label: `${s.step_no}. ${s.name}` }))" @update:value="result = null" /></div>
      <div class="field-group"><NCheckbox v-model:checked="allowMissing">Cho phép thiếu trường bắt buộc</NCheckbox></div>
      <template v-if="result">
        <div style="display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap">
          <p style="margin: 0"><b>{{ result.dry_run ? 'Chạy thử' : 'Đã nhập' }}:</b> {{ result.created }} hợp lệ, {{ result.failed }} lỗi / {{ result.total }} dòng.</p>
          <BaseButton v-if="result.failed" variant="secondary" size="sm" @click="downloadErrorCsv">Tải danh sách dòng lỗi</BaseButton>
        </div>
        <div class="wi-res">
          <div v-for="r in result.results" :key="r.line">Dòng {{ r.line }}: {{ r.title }} — {{ r.ok ? (result.dry_run ? `hợp lệ (${r.assignee_name})` : `${r.code} · ${r.assignee_name}`) : r.error }}</div>
        </div>
      </template>
    </template>
    <template #footer>
      <BaseButton variant="ghost" @click="$emit('close')">Đóng</BaseButton>
      <template v-if="preview && !(result && !result.dry_run)">
        <BaseButton variant="secondary" :loading="busy" @click="run(true)">Chạy thử</BaseButton>
        <BaseButton :loading="busy" :disabled="!result?.dry_run || !result.created" @click="run(false)">Nhập thật</BaseButton>
      </template>
    </template>
  </BaseModal>
</template>

<script setup>
import { computed, ref, watch } from 'vue';
import { NCheckbox, NSelect } from 'naive-ui';
import { workflowApi } from '@/api/workflow';
import { useToastStore } from '@/stores/toast';
import BaseModal from '@/components/ui/BaseModal.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import { fileToB64 } from './wfUtils';

const props = defineProps({ template: { type: Object, default: null } });
const emit = defineEmits(['close', 'done']);
const toast = useToastStore();
const source = ref(null);
const preview = ref(null);
const result = ref(null);
const mapping = ref([]);
const startStep = ref(null);
const allowMissing = ref(false);
const busy = ref(false);

const targetOptions = computed(() => [{ value: '', label: 'Bỏ qua cột này' }, ...(preview.value?.targets || []).map((t) => ({ value: t.value, label: `${t.group}: ${t.label}${t.required ? ' *' : ''}` }))]);

function reset() { source.value = null; preview.value = null; result.value = null; }
watch(() => props.template?.id, reset);
watch([mapping, allowMissing], () => { if (result.value?.dry_run) result.value = null; }, { deep: true });

async function pick(e) {
  const file = e.target.files?.[0];
  reset();
  if (!file) return;
  busy.value = true;
  try {
    source.value = /\.xlsx$/i.test(file.name) ? { xlsx: await fileToB64(file) } : { csv: await file.text() };
    const p = await workflowApi.importPreview({ template_id: props.template.id, ...source.value });
    mapping.value = [...p.suggestions];
    startStep.value = p.start_step_id;
    preview.value = p;
  } catch (err) { toast.push(err.message, 'danger', 5000); } finally { busy.value = false; }
}
function triggerCsv(name, rows) {
  const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const csv = '\uFEFF' + rows.map((r) => r.map(esc).join(',')).join('\r\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  URL.revokeObjectURL(a.href);
}
function downloadSampleCsv() {
  const t = props.template;
  if (!t) return;
  const fields = (t.fields || []).filter((f) => !['title', 'file', 'formula', 'table'].includes(f.type));
  triggerCsv(`mau-${t.code || t.id}.csv`, [['Tiêu đề phiếu', 'Mô tả', 'Khẩn', 'Người tạo', 'Người xử lý', 'Người theo dõi', ...fields.map((f) => f.label)]]);
}
function downloadErrorCsv() {
  const errs = (result.value?.results || []).filter((r) => !r.ok);
  if (!errs.length) return;
  triggerCsv('dong-loi-nhap-quy-trinh.csv', [['Dòng', 'Tiêu đề', 'Lỗi'], ...errs.map((r) => [r.line, r.title, r.error])]);
}

async function run(dry) {
  if (!mapping.value.includes('__title')) return toast.push('Vui lòng ghép ít nhất một cột với “Tiêu đề phiếu”.', 'warn');
  busy.value = true;
  try {
    result.value = await workflowApi.importRun({ template_id: props.template.id, ...source.value, mapping: mapping.value, start_step_id: startStep.value, allow_missing: allowMissing.value, dry_run: dry });
    if (!dry) { toast.push(`Đã nhập ${result.value.created} phiếu`, 'ok'); emit('done'); }
  } catch (err) { toast.push(err.message, 'danger', 5000); } finally { busy.value = false; }
}
</script>

<style scoped>
.wi-guide { padding: 8px 10px; border-radius: var(--r-sm); background: var(--surface-2); border: 1px solid var(--border); margin-bottom: 10px; font-size: 12.5px; }
.wi-map { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin-bottom: 8px; align-items: center; }
.wi-res { max-height: 240px; overflow-y: auto; font-size: 12.5px; }
</style>
