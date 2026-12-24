<template>
  <div>
    <div class="sec-head">
      <div class="sec-kicker">Tệp đính kèm ({{ files.length + nHidden }})</div>
      <BaseButton v-if="canUpload" variant="ghost" size="sm" :loading="uploading" @click="input?.click()">
        <AppIcon name="plus" :size="14" />
        <span>Tải tệp lên</span>
      </BaseButton>
    </div>
    <div v-if="nHidden" class="secret-box" style="margin: 0 0 8px">
      <AppIcon name="shield" :size="16" />
      <span>Có {{ nHidden }} tệp — chỉ người được xem danh tính mới mở được.</span>
    </div>
    <div v-if="files.length" class="sub-list">
      <div v-for="x in files" :key="x.id" class="sub-item">
        <AppIcon name="file" :size="15" />
        <div class="sub-main">
          <button type="button" class="link-btn" @click="download(x)">{{ x.original_name }}</button>
          <span class="faint"> · {{ fmtSize(x.size) }}{{ x.uploaded_by_name ? ` · ${x.uploaded_by_name}` : '' }}</span>
        </div>
        <BaseButton v-if="x.can_delete" variant="ghost" size="sm" aria-label="Xóa tệp" @click="target = x">
          <AppIcon name="x" :size="14" />
        </BaseButton>
      </div>
    </div>
    <p v-else-if="!nHidden" class="faint">Chưa có tệp đính kèm.</p>
    <input ref="input" type="file" multiple hidden @change="upload" />

    <FormDialog
      :open="!!target"
      title="Xóa tệp đính kèm"
      :intro="`Xóa tệp “${target?.original_name || ''}”? Thao tác được ghi vào lịch sử.`"
      intro-tone="warn"
      :fields="[]"
      submit-text="Xóa tệp"
      variant="danger"
      :busy="deleting"
      :error="error"
      :form-id="`ct-file-del-${kind}`"
      @close="target = null"
      @submit="remove"
    />
  </div>
</template>

<script setup>
// Tệp đính kèm của đơn / lượt tiếp. Nút xóa theo cờ `can_delete` của từng tệp; tải lên theo cờ quyền của bản ghi.
import { computed, ref, watch } from 'vue';
import { citizenApi } from '@/api/citizen';
import { useToastStore } from '@/stores/toast';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import FormDialog from './FormDialog.vue';
import { fmtSize } from './shared';

const props = defineProps({
  kind: { type: String, required: true }, // petitions | receptions
  recordId: { type: Number, required: true },
  files: { type: Array, default: () => [] },
  hidden: { type: [Number, String], default: 0 },
  canUpload: { type: Boolean, default: false }
});
const emit = defineEmits(['changed']);

const toast = useToastStore();
const input = ref(null);
const uploading = ref(false);
const deleting = ref(false);
const target = ref(null);
const error = ref('');
const nHidden = computed(() => Number(props.hidden) || 0);
watch(target, () => { error.value = ''; });

async function upload(ev) {
  const list = Array.from(ev.target?.files || []);
  ev.target.value = '';
  if (!list.length) return;
  if (list.length > 20) {
    toast.push('Chỉ tải lên tối đa 20 tệp mỗi lần', 'danger');
    return;
  }
  uploading.value = true;
  try {
    await citizenApi.uploadFiles(props.kind, props.recordId, list);
    toast.push(`Đã tải lên ${list.length} tệp`, 'ok');
    emit('changed');
  } catch (e) {
    toast.push(e?.message || 'Không tải được tệp lên', 'danger');
  } finally {
    uploading.value = false;
  }
}

async function download(x) {
  try {
    await citizenApi.downloadAttachment(x.id, x.original_name);
  } catch (e) {
    toast.push(e?.message || 'Không tải được tệp', 'danger');
  }
}

async function remove() {
  deleting.value = true;
  error.value = '';
  try {
    await citizenApi.deleteFile(target.value.id);
    target.value = null;
    toast.push('Đã xóa tệp', 'ok');
    emit('changed');
  } catch (e) {
    error.value = e?.message || 'Không xóa được tệp';
  } finally {
    deleting.value = false;
  }
}
</script>

<style scoped src="./citizen.css"></style>
