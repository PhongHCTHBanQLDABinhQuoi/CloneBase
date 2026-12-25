<template>
  <BaseModal :open="true" title="Nhập số liệu dán từ Excel / CSV" width="760px" @close="$emit('close')">
    <p class="faint" style="margin: 0 0 8px">Dòng đầu là tiêu đề, bắt buộc có cột "Tên đăng nhập". Tiêu đề cột dữ liệu trùng mã hoặc tên cột của bảng lương.</p>
    <div class="field-group" style="margin-bottom: 8px">
      <label for="im-file">Chọn tệp CSV (tối đa 3 MB), hoặc dán dữ liệu vào ô bên dưới</label>
      <input id="im-file" type="file" accept=".csv,.tsv,.txt,text/csv,text/plain" @change="pickFile" />
    </div>
    <NInput v-model:value="text" type="textarea" :autosize="{ minRows: 6, maxRows: 12 }" aria-label="Dữ liệu dán" @update:value="result = null" />
    <div v-if="error" class="error-banner" role="alert" style="margin-top: 10px"><span>{{ error }}</span></div>
    <template v-if="result">
      <p style="margin: 10px 0 6px">
        <strong>{{ result.valid }}</strong> dòng hợp lệ ({{ result.new_people }} người mới) · <strong>{{ result.invalid }}</strong> dòng lỗi
      </p>
      <p class="faint" style="margin: 0 0 8px">
        Cột: <span v-for="h in result.headers" :key="h.index">{{ h.text }} ({{ HEAD[h.status] || h.status }}); </span>
      </p>
      <div class="table-wrap im-wrap">
        <table class="im-table">
          <thead><tr><th>Dòng</th><th>Tên đăng nhập</th><th>Họ và tên</th><th>Kết quả</th></tr></thead>
          <tbody>
            <tr v-for="r in result.rows" :key="r.line">
              <td>{{ r.line }}</td>
              <td>{{ r.username || '—' }}</td>
              <td>{{ r.full_name || '—' }}</td>
              <td>
                <div v-for="(e, i) in r.errors" :key="`e${i}`" style="color: var(--danger)">{{ e }}</div>
                <div v-for="(w, i) in r.warnings" :key="`w${i}`" style="color: var(--warn)">{{ w }}</div>
                <span v-if="!r.errors.length && !r.warnings.length">{{ r.in_period ? 'Cập nhật' : 'Thêm mới' }}</span>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </template>
    <template #footer>
      <BaseButton variant="ghost" @click="$emit('close')">Đóng</BaseButton>
      <BaseButton variant="secondary" :loading="busy" :disabled="!text.trim()" @click="preview">Xem trước</BaseButton>
      <BaseButton :loading="busy" :disabled="!result || !result.valid" @click="run">Nhập {{ result ? result.valid : '' }} dòng</BaseButton>
    </template>
  </BaseModal>
</template>

<script setup>
import { ref } from 'vue';
import { NInput } from 'naive-ui';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import { usePayroll } from './payrollApi';

const props = defineProps({ periodId: { type: Number, required: true } });
const emit = defineEmits(['close', 'done']);
const pr = usePayroll();

const HEAD = { username: 'khóa khớp người', fullname: 'đối chiếu họ tên', column: 'nhập', formula: 'cột công thức, bỏ qua', ignored: 'bỏ qua', unknown: 'không nhận diện', duplicate: 'trùng cột' };

const text = ref('');
const result = ref(null);
const busy = ref(false);
const error = ref('');

async function call(path, after) {
  busy.value = true;
  error.value = '';
  try {
    after(await pr.post(`/periods/${props.periodId}/${path}`, { text: text.value }));
  } catch (e) {
    error.value = e?.message || 'Không xử lý được dữ liệu';
  } finally {
    busy.value = false;
  }
}
async function pickFile(e) {
  const file = e.target.files?.[0];
  e.target.value = '';
  if (!file) return;
  error.value = '';
  if (file.size > 3 * 1024 * 1024) {
    error.value = 'Tệp vượt quá 3 MB.';
    return;
  }
  const content = await file.text();
  if (content.includes('\uFFFD')) {
    error.value = 'Tệp không phải UTF-8. Hãy lưu lại dạng "CSV UTF-8" rồi chọn lại.';
    return;
  }
  text.value = content;
  result.value = null;
  await preview();
}
const preview = () => call('import/preview', (r) => { result.value = r; });
const run = () => call('import', (r) => {
  pr.toast.push(`Đã nhập ${r.imported} dòng${r.added ? `, thêm ${r.added} người` : ''}${r.skipped ? `, bỏ qua ${r.skipped} dòng lỗi` : ''}`, 'ok');
  emit('done');
});
</script>

<style scoped>
.im-wrap { max-height: 280px; overflow: auto; }
.im-table { width: 100%; border-collapse: collapse; font-size: 13px; }
.im-table th, .im-table td { text-align: left; padding: 6px 8px; border-bottom: 1px solid var(--border); vertical-align: top; }
</style>
