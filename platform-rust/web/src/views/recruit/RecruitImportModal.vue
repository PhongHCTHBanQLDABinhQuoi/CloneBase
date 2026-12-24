<template>
  <BaseModal :open="open" title="Nhập ứng viên từ tệp" width="720px" @close="$emit('close')">
    <div v-if="error" class="rc-form-error" role="alert">{{ error }}</div>
    <p class="rc-hint">Nhận .xlsx hoặc .csv (tối đa 3 MB). <a class="rc-link" :href="`/api/recruit/campaigns/${rc.ctx?.id}/import-template`" target="_blank" rel="noopener">Tải tệp mẫu</a></p>
    <input type="file" accept=".xlsx,.csv,.txt" aria-label="Chọn tệp ứng viên" @change="pick" />
    <NCheckbox v-model:checked="skipDup" style="display: flex; margin-top: 8px" @update:checked="file && preview()">Bỏ qua hồ sơ nghi trùng trong đợt</NCheckbox>

    <div v-if="summary" style="margin-top: 12px">
      <div class="rc-chips">
        <StatusChip tone="info">{{ summary.total }} dòng</StatusChip>
        <StatusChip tone="done">{{ summary.valid }} hợp lệ</StatusChip>
        <StatusChip v-if="summary.errors" tone="danger">{{ summary.errors }} lỗi</StatusChip>
        <StatusChip v-if="summary.duplicates" tone="review">{{ summary.duplicates }} nghi trùng</StatusChip>
      </div>
      <div v-if="summary.unknown_headers?.length" class="rc-hint">Cột không nhận diện: {{ summary.unknown_headers.join(', ') }}</div>
      <div class="rc-list" style="max-height: 300px; overflow: auto; margin-top: 8px">
        <div v-for="r in summary.rows || []" :key="r.line" class="rc-item">
          <div class="rc-item-main">
            <div class="rc-item-title">Dòng {{ r.line }}: {{ r.full_name || '—' }}</div>
            <div class="faint">{{ [r.position, ...(r.errors || []), ...(r.duplicates || []).map((d) => `trùng ${d.full_name} (${d.campaign_title || ''})`)].filter(Boolean).join(' · ') }}</div>
          </div>
          <StatusChip :tone="r.skip ? 'danger' : 'done'">{{ r.skip ? 'Bỏ qua' : 'Sẽ nhập' }}</StatusChip>
        </div>
      </div>
    </div>

    <template #footer>
      <BaseButton variant="ghost" @click="$emit('close')">Đóng</BaseButton>
      <BaseButton :disabled="!summary || !willImport" :loading="busy" @click="commit">Nhập {{ willImport || '' }} hồ sơ</BaseButton>
    </template>
  </BaseModal>
</template>

<script setup>
import { computed, ref, watch } from 'vue';
import { NCheckbox } from 'naive-ui';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import { useRecruit } from './useRecruit';

const props = defineProps({ open: { type: Boolean, default: false } });
const emit = defineEmits(['close']);
const rc = useRecruit();
const file = ref(null);
const summary = ref(null);
const skipDup = ref(true);
const busy = ref(false);
const error = ref('');
const willImport = computed(() => (summary.value?.rows || []).filter((r) => !r.skip).length);

function toBase64(f) {
  return new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onload = () => resolve(String(fr.result).split(',')[1] || '');
    fr.onerror = () => reject(new Error('Không đọc được tệp'));
    fr.readAsDataURL(f);
  });
}
async function send(dry) {
  busy.value = true;
  error.value = '';
  const r = await rc.mutate({ url: `/api/recruit/campaigns/${rc.ctx.id}/import`, body: { ...file.value, dry_run: dry, skip_duplicates: skipDup.value }, fail: 'Chưa đọc được tệp' });
  busy.value = false;
  if (r.error) error.value = r.message;
  return r;
}
async function preview() {
  summary.value = null;
  const r = await send(true);
  if (r.ok) summary.value = r.data;
}
async function pick(e) {
  const f = e.target.files?.[0];
  file.value = null;
  summary.value = null;
  if (!f) return;
  if (f.size > 3 * 1024 * 1024) { error.value = 'Tệp quá lớn (tối đa 3 MB).'; return; }
  file.value = { filename: f.name, data: await toBase64(f) };
  await preview();
}
async function commit() {
  const r = await send(false);
  if (!r.ok) return;
  rc.toast.push(`Đã nhập ${r.data?.imported ?? 0} hồ sơ, bỏ qua ${r.data?.skipped ?? 0}`, 'ok');
  emit('close');
  await rc.refresh();
}
watch(() => props.open, () => { file.value = null; summary.value = null; error.value = ''; });
</script>
