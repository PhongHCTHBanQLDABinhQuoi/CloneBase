<template>
  <BaseModal :open="open" :title="`Nhập ${LABEL[kind] || ''} từ Excel`" width="560px" @close="$emit('close')">
    <p class="faint">Tải tệp mẫu, điền dữ liệu (tối đa 500 dòng), chọn lại tệp để xem thử rồi mới ghi.</p>
    <div class="im-row">
      <BaseButton variant="secondary" size="sm" @click="downloadTemplate">
        <AppIcon name="external" :size="14" />
        <span>Tải tệp mẫu</span>
      </BaseButton>
      <input type="file" accept=".xlsx" aria-label="Chọn tệp Excel cần nhập" :disabled="busy" @change="pick" />
    </div>
    <div v-if="error" class="error-banner" role="alert"><span>{{ error }}</span></div>
    <div v-if="result" role="status">
      <p class="tabular">
        <strong>{{ result.dry_run ? 'Xem thử' : 'Đã ghi' }}:</strong>
        {{ result.ok }} dòng {{ result.dry_run ? 'đọc được' : 'đã nhập' }}, {{ result.errors.length }} dòng lỗi.
      </p>
      <ul v-if="result.errors.length" class="im-err">
        <li v-for="e in result.errors" :key="e.line">Dòng {{ e.line }}: {{ e.message }}</li>
      </ul>
    </div>
    <template #footer>
      <BaseButton variant="ghost" @click="$emit('close')">Đóng</BaseButton>
      <BaseButton :loading="busy" :disabled="!result || !result.dry_run || !result.ok" @click="send(false)">Ghi {{ result && result.dry_run ? result.ok : '' }} dòng</BaseButton>
    </template>
  </BaseModal>
</template>

<script setup>
import { ref, watch } from 'vue';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import { ipmApi } from '@/api/ipm';
import { errText } from './ipmUtil';

const props = defineProps({
  open: { type: Boolean, default: false },
  kind: { type: String, default: 'projects' }
});
const emit = defineEmits(['close', 'imported']);

const LABEL = { projects: 'dự án', contracts: 'hợp đồng', plans: 'kế hoạch vốn' };
const file = ref('');
const result = ref(null);
const busy = ref(false);
const error = ref('');

watch(
  () => props.open,
  () => {
    file.value = '';
    result.value = null;
    error.value = '';
  }
);

async function downloadTemplate() {
  try {
    await ipmApi.importTemplate(props.kind);
  } catch (e) {
    error.value = errText(e, 'Không tải được tệp mẫu');
  }
}

function pick(e) {
  const f = e.target.files && e.target.files[0];
  result.value = null;
  error.value = '';
  if (!f) return;
  if (f.size > 1024 * 1024) {
    error.value = 'Tệp tối đa 1 MB';
    return;
  }
  const reader = new FileReader();
  reader.onload = () => {
    file.value = String(reader.result);
    send(true);
  };
  reader.readAsDataURL(f);
}

async function send(dry) {
  busy.value = true;
  error.value = '';
  try {
    result.value = await ipmApi.importRows(props.kind, { file_b64: file.value, dry_run: dry });
    if (!dry) emit('imported');
  } catch (e) {
    error.value = errText(e, 'Không nhập được tệp');
  } finally {
    busy.value = false;
  }
}
</script>

<style scoped>
.im-row {
  display: flex;
  gap: 10px;
  align-items: center;
  flex-wrap: wrap;
  margin: 10px 0;
}
.im-err {
  max-height: 40vh;
  overflow: auto;
  padding-left: 18px;
  font-size: 13px;
}
</style>
