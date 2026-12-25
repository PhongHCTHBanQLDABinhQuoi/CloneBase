<template>
  <div>
    <div v-if="!canView" class="fp-guard" role="note">
      <AppIcon name="shield" :size="15" />
      <span>Tệp hồ sơ ({{ count }} tệp) chỉ hiển thị với cán bộ bồi thường phụ trách hồ sơ hoặc người có quyền tài chính bồi thường.</span>
    </div>
    <template v-else>
      <div class="fp-head">
        <span class="faint">{{ files ? `${files.length} tệp` : '' }}</span>
        <label v-if="canEdit" :class="['fp-upload', { busy }]">
          <AppIcon name="plus" :size="14" />
          <span>{{ busy ? 'Đang tải lên...' : 'Tải tệp lên' }}</span>
          <input type="file" multiple hidden :disabled="busy" @change="pick" />
        </label>
      </div>
      <StateView v-if="error" state="error" :message="error" @retry="load" />
      <StateView v-else-if="!files" state="loading" :rows="2" />
      <p v-else-if="!files.length" class="faint">Chưa có tệp hồ sơ.</p>
      <ul v-else class="fp-list">
        <li v-for="f in files" :key="f.id">
          <div class="fp-info">
            <a :href="`/api/files/${f.id}`">{{ f.original_name }}</a>
            <span class="faint">{{ fmtSize(f.size) }}<template v-if="f.uploaded_by_name"> · {{ f.uploaded_by_name }}</template><template v-if="f.created_at"> · {{ fmtDateTime(f.created_at) }}</template></span>
          </div>
          <BaseButton v-if="canEdit" variant="ghost" size="sm" @click="toDelete = f">
            <AppIcon name="x" :size="14" /><span>Xóa</span>
          </BaseButton>
        </li>
      </ul>
    </template>

    <ConfirmModal
      :open="!!toDelete"
      title="Xóa tệp hồ sơ"
      :message="toDelete ? `Xóa tệp “${toDelete.original_name}”? Tệp đã khóa để trình ký sẽ không xóa được.` : ''"
      ok-text="Xóa tệp"
      danger
      :loading="deleting"
      @close="toDelete = null"
      @confirm="remove"
    />
  </div>
</template>

<script setup>
// Tệp của hồ sơ: danh sách qua /api/files (lõi), gắn/xóa qua tuyến /api/gpmb/cases/{id}/files (kiểm quyền hồ sơ).
import { ref, watch } from 'vue';
import { gpmbApi } from '@/api/gpmb';
import { useToastStore } from '@/stores/toast';
import { fmtSize } from '@/utils/format';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import ConfirmModal from '@/components/shared/ConfirmModal.vue';
import StateView from '@/components/shared/StateView.vue';
import { errText, fmtDateTime } from './gpmbShared';

const props = defineProps({
  caseId: { type: Number, required: true },
  canView: { type: Boolean, default: false },
  canEdit: { type: Boolean, default: false },
  count: { type: Number, default: 0 }
});
const emit = defineEmits(['changed']);
const toast = useToastStore();

const files = ref(null);
const error = ref('');
const busy = ref(false);
const toDelete = ref(null);
const deleting = ref(false);
let seq = 0;

async function load() {
  const s = ++seq;
  error.value = '';
  if (!props.canView) return;
  try {
    const res = await gpmbApi.files(props.caseId);
    if (s === seq) files.value = Array.isArray(res) ? res : [];
  } catch (e) {
    if (s === seq) error.value = errText(e, 'Không tải được danh sách tệp');
  }
}

async function pick(ev) {
  const input = ev.target;
  if (!input.files || !input.files.length) return;
  busy.value = true;
  const id = props.caseId;
  try {
    const up = await gpmbApi.uploadTemp(input.files);
    await gpmbApi.attachFiles(id, (up || []).map((f) => f.id));
    toast.push('Đã đính kèm tệp', 'ok');
    await load();
    emit('changed');
  } catch (e) {
    toast.push(errText(e, 'Không tải lên được tệp'), 'danger', 4500);
  } finally {
    busy.value = false;
    input.value = '';
  }
}

async function remove() {
  if (!toDelete.value) return;
  deleting.value = true;
  try {
    await gpmbApi.deleteFile(props.caseId, toDelete.value.id);
    toDelete.value = null;
    toast.push('Đã xóa tệp', 'ok');
    await load();
    emit('changed');
  } catch (e) {
    toast.push(errText(e), 'danger', 4500);
  } finally {
    deleting.value = false;
  }
}

watch(() => [props.caseId, props.canView], () => { files.value = null; load(); }, { immediate: true });
</script>

<style scoped>
.fp-guard {
  display: flex;
  gap: 8px;
  padding: 10px 12px;
  border-radius: var(--r-sm);
  border: 1px solid var(--info-border);
  background: var(--info-soft);
  color: var(--info);
  font-size: 13px;
}
.fp-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 10px;
}
.fp-upload {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 6px 12px;
  border: 1px solid var(--border);
  border-radius: var(--r-sm);
  background: var(--surface-2);
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
}
.fp-upload.busy {
  opacity: 0.6;
  pointer-events: none;
}
.fp-list {
  list-style: none;
  margin: 0;
  padding: 0;
}
.fp-list li {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 10px;
  padding: 9px 0;
  border-bottom: 1px solid var(--border);
}
.fp-info {
  display: flex;
  flex-direction: column;
  min-width: 0;
  overflow-wrap: anywhere;
  font-size: 13.5px;
}
.fp-info a {
  font-weight: 600;
  color: var(--accent-strong);
}
.fp-info span {
  font-size: 12px;
}
</style>
