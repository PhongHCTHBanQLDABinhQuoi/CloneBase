<template>
  <section class="cp-box">
    <div class="cp-head">
      <div class="cp-title">
        <AppIcon name="comment" :size="15" />
        <span>{{ title }} ({{ rows.length }})</span>
      </div>
    </div>

    <div v-if="disabledMessage" class="cp-note">{{ disabledMessage }}</div>

    <template v-else>
      <div v-if="loading" class="cp-muted">Đang tải trao đổi...</div>
      <div v-else-if="errorMsg" class="cp-err">
        <span>{{ errorMsg }}</span>
        <button type="button" class="cp-link" @click="load">Thử lại</button>
      </div>
      <div v-else-if="!rows.length" class="cp-muted">Chưa có trao đổi nào.</div>

      <div v-else class="cp-list">
        <article v-for="c in thread" :key="c.id" class="cp-item" :style="c.depth ? { marginLeft: `${Math.min(c.depth, 4) * 24}px` } : null">
          <span class="cp-avatar" :style="{ background: c.avatar_color || 'var(--accent)' }">
            {{ userInitials(c.user_name) }}
          </span>
          <div class="cp-body">
            <div class="cp-meta">
              <b>{{ c.user_name || 'Người dùng' }}</b>
              <span class="cp-time">· {{ relTime(c.created_at) }}<template v-if="c.updated_at"> (đã sửa)</template></span>
              <button v-if="repliesUrl && canComment" type="button" class="cp-link" @click="replyTo = c">Trả lời</button>
              <button
                v-if="canDeleteComment(c)"
                type="button"
                class="cp-del"
                aria-label="Xóa trao đổi"
                title="Xóa trao đổi"
                @click="confirmDel = c"
              >
                <AppIcon name="trash" :size="13" />
              </button>
            </div>
            <div class="cp-text">{{ c.body }}</div>
            <div v-if="c.files?.length" class="cp-files">
              <a
                v-for="f in c.files"
                :key="f.id"
                :href="`/api/files/${f.id}`"
                class="cp-file-chip"
                :title="f.original_name"
              >
                <AppIcon name="paperclip" :size="12" />
                <span>{{ f.original_name }}</span>
                <small>{{ fmtSize(f.size) }}</small>
              </a>
            </div>
          </div>
        </article>
      </div>

      <div v-if="canComment" class="cp-composer">
        <span class="cp-avatar self">{{ userInitials(auth.user?.full_name || auth.user?.username) }}</span>
        <div class="cp-input-wrap">
          <div v-if="replyTo" class="cp-muted">
            Đang trả lời <b>{{ replyTo.user_name }}</b>
            <button type="button" class="cp-link" @click="replyTo = null">Hủy</button>
          </div>
          <NInput
            v-model:value="draft"
            type="textarea"
            :rows="2"
            :autosize="{ minRows: 2, maxRows: 6 }"
            placeholder="Viết trao đổi... (gõ @tendangnhap để nhắc tên, Ctrl+Enter để gửi)"
            @keydown.ctrl.enter.prevent="send"
          />
          <div v-if="pendingFiles.length" class="cp-pending">
            <span v-for="pf in pendingFiles" :key="pf.id" class="cp-file-chip">
              <AppIcon name="paperclip" :size="12" />
              <span>{{ pf.original_name }}</span>
              <button type="button" class="cp-chip-x" aria-label="Bỏ tệp" @click="removePending(pf.id)">
                <AppIcon name="x" :size="11" />
              </button>
            </span>
          </div>
          <div class="cp-composer-foot">
            <label v-if="!replyTo" class="cp-attach-btn" :class="{ disabled: uploading }">
              <AppIcon name="paperclip" :size="14" />
              <span>{{ uploading ? 'Đang tải...' : 'Đính kèm' }}</span>
              <input type="file" multiple hidden :disabled="uploading" @change="onPickFiles" />
            </label>
            <BaseButton variant="primary" size="sm" :loading="sending" :disabled="!canSend" @click="send">
              <AppIcon name="send" :size="14" />
              <span>Gửi</span>
            </BaseButton>
          </div>
        </div>
      </div>
    </template>

    <ConfirmModal
      :open="!!confirmDel"
      title="Xóa trao đổi"
      message="Bạn có chắc muốn xóa bình luận này?"
      ok-text="Xóa"
      danger
      :loading="deleting"
      @close="confirmDel = null"
      @confirm="doDelete"
    />
  </section>
</template>

<script setup>
import { computed, ref, watch } from 'vue';
import { NInput } from 'naive-ui';
import { api } from '@/api/client';
import { useAuthStore } from '@/stores/auth';
import { useToastStore } from '@/stores/toast';
import { fmtSize, relTime, userInitials } from '@/utils/format';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import ConfirmModal from './ConfirmModal.vue';

const props = defineProps({
  entity: { type: String, required: true },
  entityId: { type: [Number, String], required: true },
  canComment: { type: Boolean, default: true },
  title: { type: String, default: 'Trao đổi' },
  disabledMessage: { type: String, default: '' },
  /** Đường dẫn trả lời lồng nhau (GET: quan hệ cha – con, POST: gửi trả lời). Bỏ trống = danh sách phẳng. */
  repliesUrl: { type: String, default: '' }
});

const emit = defineEmits(['posted']);
const auth = useAuthStore();
const toast = useToastStore();

const rows = ref([]);
const loading = ref(false);
const errorMsg = ref('');
const draft = ref('');
const pendingFiles = ref([]);
const uploading = ref(false);
const sending = ref(false);
const deleting = ref(false);
const confirmDel = ref(null);
const parents = ref({});
const replyTo = ref(null);

/** Xếp trả lời ngay dưới bình luận cha; cha đã xóa thì hiện ở gốc. */
const thread = computed(() => {
  if (!props.repliesUrl) return rows.value;
  const ids = new Set(rows.value.map((c) => c.id));
  const kids = new Map();
  for (const c of rows.value) {
    const p = ids.has(parents.value[c.id]) ? parents.value[c.id] : 0;
    if (!kids.has(p)) kids.set(p, []);
    kids.get(p).push(c);
  }
  const out = [];
  const walk = (p, depth) => {
    for (const c of kids.get(p) || []) {
      out.push({ ...c, depth });
      walk(c.id, depth + 1);
    }
  };
  walk(0, 0);
  return out;
});

const canSend = computed(() => draft.value.trim().length > 0 || pendingFiles.value.length > 0);

function canDeleteComment(c) {
  // Ưu tiên cờ quyền do MÁY CHỦ quyết (per-object). Máy chủ là nơi kiểm quyền thật.
  if (typeof c.can_delete === 'boolean') return c.can_delete;
  // Máy chủ CHƯA trả cờ `can_delete` cho GET /api/comments (xem docs/giao-dien/THIEU-API.md):
  // tạm suy ở client, KHÔNG nới rộng. Máy chủ vẫn kiểm lại khi xóa (403 nếu không đủ quyền).
  return Number(c.user_id) === Number(auth.user?.id) || auth.user?.is_admin;
}

async function load() {
  if (props.disabledMessage || !props.entity || !props.entityId) return;
  loading.value = true;
  errorMsg.value = '';
  try {
    const res = await api.get('/api/comments', { query: { entity: props.entity, entity_id: props.entityId } });
    if (props.repliesUrl) {
      const links = await api.get(props.repliesUrl);
      parents.value = Object.fromEntries((links.items || []).map((l) => [l.comment_id, l.parent_id]));
    }
    rows.value = Array.isArray(res) ? res : [];
  } catch (e) {
    errorMsg.value = e.message || 'Không tải được bình luận.';
  } finally {
    loading.value = false;
  }
}

async function onPickFiles(e) {
  const list = e.target.files;
  if (!list || !list.length) return;
  uploading.value = true;
  try {
    const uploaded = await api.upload(list);
    if (Array.isArray(uploaded)) {
      pendingFiles.value = pendingFiles.value.concat(uploaded);
    }
  } catch (err) {
    toast.push(err.message || 'Không tải được tệp đính kèm.', 'error');
  } finally {
    uploading.value = false;
    e.target.value = '';
  }
}

function removePending(id) {
  pendingFiles.value = pendingFiles.value.filter((f) => f.id !== id);
}

async function send() {
  if (!canSend.value || sending.value) return;
  sending.value = true;
  try {
    if (replyTo.value) {
      await api.post(props.repliesUrl, { parent_id: replyTo.value.id, body: draft.value.trim() });
      replyTo.value = null;
    } else await api.post('/api/comments', {
      entity: props.entity,
      entity_id: Number(props.entityId),
      body: draft.value.trim(),
      file_ids: pendingFiles.value.map((f) => f.id)
    });
    draft.value = '';
    pendingFiles.value = [];
    await load();
    emit('posted');
  } catch (err) {
    toast.push(err.message || 'Không gửi được trao đổi.', 'error');
  } finally {
    sending.value = false;
  }
}

async function doDelete() {
  if (!confirmDel.value) return;
  deleting.value = true;
  try {
    await api.del(`/api/comments/${confirmDel.value.id}`);
    confirmDel.value = null;
    await load();
  } catch (err) {
    toast.push(err.message || 'Không xóa được trao đổi.', 'error');
  } finally {
    deleting.value = false;
  }
}

watch(() => [props.entity, props.entityId, props.disabledMessage], load, { immediate: true });
defineExpose({ reload: load });
</script>

<style scoped>
.cp-box {
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: var(--r-lg);
  padding: 14px 16px;
}
.cp-head {
  margin-bottom: 12px;
}
.cp-title {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  font-size: 13.5px;
  font-weight: 700;
  color: var(--ink);
}
.cp-note,
.cp-muted {
  font-size: 12.5px;
  color: var(--ink-faint);
}
.cp-err {
  display: flex;
  gap: 10px;
  font-size: 12.5px;
  color: var(--danger);
}
.cp-link {
  border: none;
  background: transparent;
  color: var(--accent-strong);
  font-weight: 600;
  text-decoration: underline;
  padding: 0;
}
.cp-list {
  display: flex;
  flex-direction: column;
  gap: 12px;
  margin-bottom: 14px;
}
.cp-item {
  display: flex;
  gap: 10px;
  align-items: flex-start;
}
.cp-avatar {
  width: 30px;
  height: 30px;
  border-radius: var(--r-pill);
  color: #fff;
  display: grid;
  place-items: center;
  font-size: 11px;
  font-weight: 700;
  flex-shrink: 0;
}
.cp-avatar.self {
  background: var(--accent);
}
.cp-body {
  flex: 1;
  min-width: 0;
  background: var(--surface-2);
  border: 1px solid var(--border);
  border-radius: var(--r);
  padding: 8px 12px;
}
.cp-meta {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 12.5px;
  margin-bottom: 4px;
}
.cp-time {
  color: var(--ink-faint);
  font-size: 11.5px;
  flex: 1;
}
.cp-del {
  border: none;
  background: transparent;
  color: var(--ink-faint);
  padding: 2px 4px;
  border-radius: var(--r-xs);
}
.cp-del:hover {
  color: var(--danger);
  background: var(--danger-soft);
}
.cp-text {
  font-size: 13.5px;
  color: var(--ink);
  white-space: pre-wrap;
  word-break: break-word;
}
.cp-files,
.cp-pending {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 8px;
}
.cp-file-chip {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 12px;
  padding: 3px 8px;
  border-radius: var(--r-xs);
  border: 1px solid var(--border);
  background: var(--surface);
  color: var(--accent-strong);
  max-width: 260px;
}
.cp-file-chip span {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.cp-file-chip small {
  color: var(--ink-faint);
}
.cp-chip-x {
  border: none;
  background: transparent;
  color: var(--ink-faint);
  padding: 0 2px;
  display: grid;
  place-items: center;
}
.cp-composer {
  display: flex;
  gap: 10px;
  align-items: flex-start;
  padding-top: 12px;
  border-top: 1px solid var(--border);
}
.cp-input-wrap {
  flex: 1;
  min-width: 0;
}
.cp-composer-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-top: 8px;
}
.cp-attach-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 12.5px;
  font-weight: 600;
  color: var(--ink-soft);
  padding: 5px 10px;
  border-radius: var(--r-sm);
  border: 1px solid var(--border);
  background: var(--surface-2);
  cursor: pointer;
}
.cp-attach-btn:hover {
  border-color: var(--accent);
  color: var(--accent-strong);
}
.cp-attach-btn.disabled {
  opacity: 0.6;
  pointer-events: none;
}
</style>
