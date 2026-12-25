<template>
  <section class="ap-box">
    <div class="ap-head">
      <div class="ap-title">
        <AppIcon name="paperclip" :size="15" />
        <span>{{ title }} ({{ files.length }})</span>
      </div>
      <label v-if="canUpload" class="ap-upload-btn" :class="{ disabled: uploading }">
        <AppIcon name="upload" :size="14" />
        <span>{{ uploading ? 'Đang tải...' : 'Tải lên' }}</span>
        <input
          type="file"
          multiple
          hidden
          :disabled="uploading"
          :accept="accept"
          @change="onPickFiles"
        />
      </label>
    </div>

    <div v-if="loading" class="ap-muted">Đang tải danh sách tệp...</div>
    <div v-else-if="errorMsg" class="ap-err">
      <span>{{ errorMsg }}</span>
      <button type="button" class="ap-link" @click="load">Thử lại</button>
    </div>
    <div v-else-if="!files.length" class="ap-muted">{{ emptyText }}</div>

    <ul v-else class="ap-list">
      <li v-for="f in files" :key="f.id" class="ap-item">
        <div class="ap-info">
          <div class="ap-name-row">
            <AppIcon v-if="isLocked(f.id)" name="lock" :size="13" class="ap-lock" />
            <a :href="`/api/files/${f.id}`" class="ap-name" :title="f.original_name">
              {{ f.original_name }}
            </a>
            <span class="ap-size tabular">{{ fmtSize(f.size) }}</span>
          </div>
          <div class="ap-meta">
            {{ f.uploaded_by_name || '' }}<span v-if="f.created_at"> · {{ relTime(f.created_at) }}</span>
          </div>
        </div>
        <div class="ap-actions">
          <a
            v-if="canPreview(f.mime)"
            :href="`/api/files/${f.id}?inline=1`"
            target="_blank"
            rel="noopener"
            class="ap-act-btn"
            aria-label="Xem tệp"
            title="Xem trước"
          >
            <AppIcon name="eye" :size="14" />
          </a>
          <a
            :href="`/api/files/${f.id}`"
            class="ap-act-btn"
            aria-label="Tải tệp xuống"
            title="Tải xuống"
          >
            <AppIcon name="download" :size="14" />
          </a>
          <slot name="file-actions" :file="f" :locked="isLocked(f.id)" />
          <button
            v-if="canDeleteFile(f)"
            type="button"
            class="ap-act-btn danger"
            aria-label="Xóa tệp"
            title="Xóa tệp"
            @click="confirmDel = f"
          >
            <AppIcon name="trash" :size="14" />
          </button>
        </div>
      </li>
    </ul>

    <ConfirmModal
      :open="!!confirmDel"
      title="Xóa tệp đính kèm"
      :message="confirmDel ? `Bạn có chắc muốn xóa tệp “${confirmDel.original_name}”?` : ''"
      ok-text="Xóa tệp"
      danger
      :loading="deleting"
      @close="confirmDel = null"
      @confirm="doDelete"
    />
  </section>
</template>

<script setup>
import { computed, ref, watch } from 'vue';
import { api } from '@/api/client';
import { useAuthStore } from '@/stores/auth';
import { useToastStore } from '@/stores/toast';
import { fmtSize, relTime } from '@/utils/format';
import AppIcon from '@/components/ui/AppIcon.vue';
import ConfirmModal from './ConfirmModal.vue';

const PREVIEW_RE = /^(image\/|application\/pdf|text\/plain)/;

const props = defineProps({
  entity: { type: String, required: true },
  entityId: { type: [Number, String], required: true },
  canUpload: { type: Boolean, default: true },
  title: { type: String, default: 'Tệp đính kèm' },
  emptyText: { type: String, default: 'Chưa có tệp đính kèm.' },
  accept: { type: String, default: '' },
  lockedIds: { type: Array, default: () => [] }
});

const emit = defineEmits(['change', 'loaded']);
const auth = useAuthStore();
const toast = useToastStore();

const files = ref([]);
const loading = ref(false);
const uploading = ref(false);
const deleting = ref(false);
const errorMsg = ref('');
const confirmDel = ref(null);

const lockedSet = computed(() => new Set((props.lockedIds || []).map(Number)));
const isLocked = (id) => lockedSet.value.has(Number(id));
const canPreview = (mime) => PREVIEW_RE.test(mime || '');

function canDeleteFile(f) {
  // Tệp đang khóa (trình ký) KHÔNG xóa được, kể cả quản trị — chặn trước mọi cờ.
  if (!props.canUpload || isLocked(f.id)) return false;
  // Ưu tiên cờ quyền do MÁY CHỦ quyết (per-object). Máy chủ là nơi kiểm quyền thật.
  if (typeof f.can_delete === 'boolean') return f.can_delete;
  // Máy chủ CHƯA trả cờ `can_delete` cho GET /api/files (xem docs/giao-dien/THIEU-API.md):
  // tạm suy ở client để hiện nút, KHÔNG nới rộng. Máy chủ vẫn kiểm lại khi xóa (403 nếu không đủ quyền).
  const uid = Number(auth.user?.id);
  return Number(f.uploaded_by) === uid || auth.user?.is_admin || auth.hasPerm('*');
}

async function load() {
  if (!props.entity || !props.entityId) return;
  loading.value = true;
  errorMsg.value = '';
  try {
    const res = await api.get('/api/files', { query: { entity: props.entity, entity_id: props.entityId } });
    files.value = Array.isArray(res) ? res : [];
    emit('loaded', files.value);
  } catch (e) {
    errorMsg.value = e.message || 'Không tải được danh sách tệp.';
  } finally {
    loading.value = false;
  }
}

async function onPickFiles(e) {
  const list = e.target.files;
  if (!list || !list.length) return;
  uploading.value = true;
  try {
    await api.upload(list, { entity: props.entity, entity_id: props.entityId });
    toast.push('Đã tải tệp lên thành công.', 'success');
    await load();
    emit('change', files.value);
  } catch (err) {
    toast.push(err.message || 'Không tải lên được tệp.', 'error');
  } finally {
    uploading.value = false;
    e.target.value = '';
  }
}

async function doDelete() {
  if (!confirmDel.value) return;
  deleting.value = true;
  try {
    await api.del(`/api/files/${confirmDel.value.id}`);
    toast.push('Đã xóa tệp.', 'success');
    confirmDel.value = null;
    await load();
    emit('change', files.value);
  } catch (err) {
    toast.push(err.message || 'Không xóa được tệp.', 'error');
  } finally {
    deleting.value = false;
  }
}

watch(() => [props.entity, props.entityId], load, { immediate: true });
defineExpose({ reload: load, files });
</script>

<style scoped>
.ap-box {
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: var(--r-lg);
  padding: 14px 16px;
}
.ap-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin-bottom: 10px;
}
.ap-title {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  font-size: 13.5px;
  font-weight: 700;
  color: var(--ink);
}
.ap-upload-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 12.5px;
  font-weight: 600;
  padding: 5px 10px;
  border-radius: var(--r-sm);
  border: 1px solid var(--border);
  background: var(--surface-2);
  color: var(--ink-soft);
  cursor: pointer;
  transition: border-color var(--t-fast), color var(--t-fast);
}
.ap-upload-btn:hover {
  border-color: var(--accent);
  color: var(--accent-strong);
}
.ap-upload-btn.disabled {
  opacity: 0.6;
  pointer-events: none;
}
.ap-muted {
  font-size: 12.5px;
  color: var(--ink-faint);
}
.ap-err {
  display: flex;
  align-items: center;
  gap: 10px;
  font-size: 12.5px;
  color: var(--danger);
}
.ap-link {
  border: none;
  background: transparent;
  color: var(--accent-strong);
  font-weight: 600;
  text-decoration: underline;
  padding: 0;
}
.ap-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.ap-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 8px 10px;
  border-radius: var(--r-sm);
  background: var(--surface-2);
  border: 1px solid var(--border);
}
.ap-info {
  min-width: 0;
  flex: 1;
}
.ap-name-row {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}
.ap-lock {
  color: var(--warn);
  flex-shrink: 0;
}
.ap-name {
  font-size: 13px;
  font-weight: 600;
  color: var(--accent-strong);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.ap-name:hover {
  text-decoration: underline;
}
.ap-size {
  font-size: 11.5px;
  color: var(--ink-faint);
  flex-shrink: 0;
}
.ap-meta {
  font-size: 11.5px;
  color: var(--ink-faint);
  margin-top: 2px;
}
.ap-actions {
  display: flex;
  align-items: center;
  gap: 4px;
  flex-shrink: 0;
}
.ap-act-btn {
  width: 28px;
  height: 28px;
  border-radius: var(--r-xs);
  border: 1px solid transparent;
  background: transparent;
  color: var(--ink-soft);
  display: grid;
  place-items: center;
  transition: background var(--t-fast), color var(--t-fast), border-color var(--t-fast);
}
.ap-act-btn:hover {
  background: var(--surface);
  border-color: var(--border);
  color: var(--ink);
}
.ap-act-btn.danger:hover {
  color: var(--danger);
  border-color: var(--danger-border);
  background: var(--danger-soft);
}
</style>
