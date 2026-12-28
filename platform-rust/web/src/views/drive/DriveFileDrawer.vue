<template>
  <DetailDrawer :open="!!target" :title="item?.name || 'Chi tiết'" :width="640" @close="$emit('close')">
    <StateView :state="state" :message="error" @retry="load">
      <template v-if="item">
        <div class="drv-chips">
          <StatusChip v-if="item.trashed" tone="danger">Đang ở thùng rác</StatusChip>
          <StatusChip v-if="item.sign_locked" tone="review" icon="lock">Khóa trình ký — không xóa, không thay phiên bản được</StatusChip>
          <StatusChip v-if="item.lock && !item.lock.mine" tone="review" icon="lock">
            {{ item.lock.user_name }} đang sửa, khóa đến {{ hhmm(item.lock.expires_at) }}
          </StatusChip>
          <StatusChip v-if="item.lock && item.lock.mine" tone="info" icon="lock">Bạn đang giữ khóa sửa</StatusChip>
          <StatusChip v-if="isDoc(item)" tone="accent">Tài liệu soạn thảo</StatusChip>
          <StatusChip v-if="item.shared" tone="info" icon="users">Đang được chia sẻ</StatusChip>
          <StatusChip v-if="item.favorite" tone="review" icon="star">Yêu thích</StatusChip>
        </div>

        <img v-if="!isFolder && IMG_MIME.test(item.mime || '') && item.current_file_id" class="drv-img" :src="fileUrl(item.current_file_id, true)" :alt="item.name" />
        <div v-if="!isFolder && item.mime === 'application/pdf' && item.current_file_id" class="drv-pdf-box">
          <div class="drv-pdf-head">
            <span class="faint">Xem trước PDF</span>
            <a class="drv-pdf-link" :href="fileUrl(item.current_file_id, true)" target="_blank" rel="noopener">Mở tab mới</a>
          </div>
          <iframe :src="fileUrl(item.current_file_id, true)" :title="item.name" class="drv-pdf-frame" />
        </div>

        <div class="kv-list">
          <div class="kv"><span class="kv-k">Vị trí</span><span class="kv-v">{{ item.location || '—' }}</span></div>
          <template v-if="isFolder">
            <div class="kv"><span class="kv-k">Số mục bên trong</span><span class="kv-v tabular">{{ item.item_count ?? 0 }}</span></div>
          </template>
          <template v-else>
            <div class="kv"><span class="kv-k">Loại</span><span class="kv-v">{{ isDoc(item) ? 'Tài liệu soạn thảo' : item.mime || '—' }}</span></div>
            <div class="kv"><span class="kv-k">Kích thước</span><span class="kv-v tabular">{{ fmtSize(item.size) }}</span></div>
            <div class="kv"><span class="kv-k">Phiên bản hiện hành</span><span class="kv-v">v{{ item.version }}</span></div>
          </template>
          <div class="kv"><span class="kv-k">Người tạo</span><span class="kv-v">{{ item.created_by_name || '—' }}, {{ fmtDateTime(item.created_at) }}</span></div>
          <div class="kv"><span class="kv-k">Cập nhật lần cuối</span><span class="kv-v">{{ item.updated_by_name ? `${item.updated_by_name}, ` : '' }}{{ fmtDateTime(item.updated_at) }}</span></div>
          <div class="kv"><span class="kv-k">Mô tả</span><span class="kv-v drv-pre">{{ item.description || '—' }}</span></div>
          <div class="kv"><span class="kv-k">Quyền của bạn</span><span class="kv-v"><StatusChip :tone="levelMeta(item.level).tone">{{ levelMeta(item.level).label }}</StatusChip></span></div>
        </div>

        <template v-if="item.esign?.length">
          <div class="drv-sec">Hồ sơ ký điện tử liên quan ({{ item.esign.length }})</div>
          <div v-for="d in item.esign" :key="d.id" class="drv-ver">
            <StatusChip :tone="SIGN_STATUS[d.status]?.tone || 'todo'">{{ SIGN_STATUS[d.status]?.label || d.status }}</StatusChip>
            <div class="drv-ver-main">
              <div class="drv-ver-name">
                <RouterLink v-if="d.can_open" class="drv-link" :to="{ path: '/esign', query: { id: d.id } }">{{ d.code }} · {{ d.title }}</RouterLink>
                <template v-else>{{ d.code }}</template>
              </div>
              <div class="faint">
                <template v-if="d.creator_name">{{ d.creator_name }} trình · </template>{{ fmtDateTime(d.created_at) }}
                <template v-if="d.completed_at"> · hoàn tất {{ fmtDateTime(d.completed_at) }}</template>
              </div>
              <div v-if="d.signers?.length" class="faint">
                <span v-for="(s, i) in d.signers" :key="i">{{ i ? ', ' : '' }}{{ s.name }} ({{ SIGNER_STATUS[s.status] || s.status }})</span>
              </div>
            </div>
          </div>
        </template>

        <template v-if="!isFolder">
          <div class="drv-sec">Lịch sử phiên bản ({{ (item.versions || []).length }})</div>
          <div v-for="v in item.versions || []" :key="v.id" class="drv-ver">
            <StatusChip :tone="v.version === item.version ? 'done' : 'todo'">v{{ v.version }}</StatusChip>
            <div class="drv-ver-main">
              <div class="drv-ver-name">{{ isDoc(item) ? v.note || 'Phiên bản' : v.name }}</div>
              <div class="faint">
                {{ v.created_by_name || '—' }} · {{ fmtDateTime(v.created_at) }} · {{ fmtSize(v.size) }}
                <template v-if="!isDoc(item) && v.note"> · {{ v.note }}</template>
              </div>
            </div>
            <template v-if="!isDoc(item)">
              <a class="drv-link" :href="fileUrl(v.file_id)" title="Tải phiên bản này" aria-label="Tải phiên bản này"><AppIcon name="download" :size="15" /></a>
              <BaseButton v-if="item.can?.edit && !item.trashed && !item.sign_locked && v.version !== item.version" variant="ghost" size="sm" @click="confirmVer = v">Khôi phục</BaseButton>
            </template>
          </div>
          <div v-if="isDoc(item)" class="faint">Xem và khôi phục phiên bản tài liệu soạn thảo trong trình soạn thảo.</div>
        </template>
      </template>
    </StateView>

    <template v-if="item && !item.trashed" #footer>
      <div class="drv-foot">
        <BaseButton v-if="item.can?.manage" variant="secondary" size="sm" @click="act('share')"><AppIcon name="share" :size="14" /><span>Chia sẻ</span></BaseButton>
        <BaseButton variant="ghost" size="sm" @click="act('favorite')"><AppIcon name="star" :size="14" /><span>{{ item.favorite ? 'Bỏ yêu thích' : 'Yêu thích' }}</span></BaseButton>
        <BaseButton variant="ghost" size="sm" @click="act('link')"><AppIcon name="link" :size="14" /><span>Liên kết</span></BaseButton>
        <BaseButton v-if="item.can?.edit" variant="ghost" size="sm" @click="act('rename')">Đổi tên</BaseButton>
        <BaseButton v-if="item.can?.edit" variant="ghost" size="sm" @click="act('describe')">Sửa mô tả</BaseButton>
        <template v-if="isFolder">
          <BaseButton size="sm" @click="act('open')">Mở thư mục</BaseButton>
        </template>
        <template v-else>
          <BaseButton v-if="item.lock && item.lock.mine" variant="warn" size="sm" @click="unlock">Mở khóa</BaseButton>
          <BaseButton v-if="item.can?.edit && !isDoc(item) && !item.sign_locked" variant="secondary" size="sm" @click="act('version')"><AppIcon name="upload" :size="14" /><span>Tải phiên bản mới</span></BaseButton>
          <BaseButton v-if="item.text_editable" variant="secondary" size="sm" @click="act('text')">{{ item.can?.edit ? 'Sửa trực tiếp' : 'Xem nội dung' }}</BaseButton>
          <BaseButton v-if="isDoc(item)" variant="secondary" size="sm" @click="act('doc')">{{ item.can?.edit ? 'Mở trình soạn thảo' : 'Xem tài liệu' }}</BaseButton>
          <BaseButton v-if="isPdf(item) && auth.hasPerm('esign.use')" size="sm" variant="secondary" @click="act('esign')">Gửi trình ký</BaseButton>
          <BaseButton v-if="canPreview(item)" variant="secondary" size="sm" @click="act('preview')"><AppIcon name="eye" :size="14" /><span>Xem trước</span></BaseButton>
          <BaseButton size="sm" @click="act('download')"><AppIcon name="download" :size="14" /><span>{{ isDoc(item) ? 'Xuất Word' : 'Tải xuống' }}</span></BaseButton>
        </template>
      </div>
    </template>
  </DetailDrawer>

  <ConfirmModal
    :open="!!confirmVer"
    title="Khôi phục phiên bản"
    message="Khôi phục phiên bản này thành phiên bản hiện hành? Phiên bản hiện tại vẫn được giữ trong lịch sử."
    ok-text="Khôi phục"
    :loading="busy"
    @close="confirmVer = null"
    @confirm="restore"
  />
</template>

<script setup>
import { computed, ref, watch } from 'vue';
import { driveApi } from '@/api/drive';
import { useToastStore } from '@/stores/toast';
import { fmtDateTime } from '@/utils/format';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import DetailDrawer from '@/components/ui/DetailDrawer.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import StateView from '@/components/shared/StateView.vue';
import ConfirmModal from '@/components/shared/ConfirmModal.vue';
import { useAuthStore } from '@/stores/auth';
import { IMG_MIME, isPdf, canPreview, fileUrl, fmtSize, hhmm, isDoc, levelMeta } from './driveUtils';

const props = defineProps({
  target: { type: Object, default: null }, // { type, id }
  refreshKey: { type: Number, default: 0 }
});
const emit = defineEmits(['close', 'action', 'changed']);
const toast = useToastStore();
const auth = useAuthStore();
const SIGN_STATUS = { pending: { label: 'Chờ ký', tone: 'review' }, completed: { label: 'Hoàn tất', tone: 'done' }, rejected: { label: 'Bị từ chối', tone: 'danger' }, voided: { label: 'Đã hủy', tone: 'todo' } };
const SIGNER_STATUS = { waiting: 'chờ lượt', pending: 'đang chờ ký', signed: 'đã ký', approved: 'đã xác nhận', rejected: 'từ chối' };

const item = ref(null);
const state = ref('loading');
const error = ref('');
const busy = ref(false);
const confirmVer = ref(null);
let seq = 0;

const isFolder = computed(() => item.value?.type === 'folder');

async function load() {
  const t = props.target;
  const my = ++seq;
  if (!t) return;
  if (!item.value || item.value.id !== t.id || item.value.type !== t.type) {
    item.value = null;
    state.value = 'loading';
  }
  try {
    const res = t.type === 'folder' ? await driveApi.folder(t.id) : await driveApi.file(t.id);
    if (my !== seq) return;
    item.value = { favorite: t.favorite, ...res, type: t.type };
    state.value = 'ready';
  } catch (e) {
    if (my !== seq) return;
    item.value = null;
    error.value = e.message;
    state.value = e.status === 403 ? 'forbidden' : e.status === 404 ? 'not-found' : 'error';
  }
}

watch(() => [props.target?.type, props.target?.id, props.refreshKey], load, { immediate: true });

function act(name) {
  emit('action', name, item.value);
}

async function unlock() {
  try {
    await driveApi.unlock(item.value.id);
    toast.push('Đã mở khóa', 'ok');
    await load();
  } catch (e) {
    toast.push(e.message, 'danger');
  }
}

async function restore() {
  busy.value = true;
  try {
    const r = await driveApi.restoreVersion(item.value.id, confirmVer.value.id);
    toast.push(`Đã khôi phục (phiên bản ${r.version})`, 'ok');
    confirmVer.value = null;
    await load();
    emit('changed');
  } catch (e) {
    toast.push(e.message, 'danger');
  } finally {
    busy.value = false;
  }
}
</script>

<style scoped>
.drv-chips { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 10px; }
.drv-img { display: block; max-width: 100%; max-height: 40vh; margin: 0 auto 12px; border-radius: 8px; }
.drv-pdf-box { margin: 0 0 14px; border: 1px solid var(--border); border-radius: 8px; overflow: hidden; background: var(--surface-2); }
.drv-pdf-head { display: flex; justify-content: space-between; align-items: center; padding: 6px 10px; border-bottom: 1px solid var(--border); }
.drv-pdf-link { font-size: 12px; font-weight: 600; color: var(--accent-strong); }
.drv-pdf-frame { display: block; width: 100%; height: 420px; border: 0; background: #fff; }
.kv-list { display: flex; flex-direction: column; }
.kv { display: flex; gap: 14px; padding: 9px 0; border-bottom: 1px solid var(--border); font-size: 13.5px; }
.kv-k { width: 140px; flex-shrink: 0; color: var(--ink-faint); }
.kv-v { flex: 1; color: var(--ink); min-width: 0; overflow-wrap: anywhere; }
.drv-pre { white-space: pre-wrap; }
.drv-sec { font-weight: 700; margin: 16px 0 8px; }
.drv-ver { display: flex; align-items: center; gap: 10px; padding: 8px 0; border-bottom: 1px solid var(--border); }
.drv-ver-main { flex: 1; min-width: 0; font-size: 13px; }
.drv-ver-name { overflow-wrap: anywhere; font-weight: 600; }
.drv-link { display: inline-flex; padding: 6px; color: var(--accent-strong); }
.drv-foot { display: flex; flex-wrap: wrap; gap: 6px; justify-content: flex-end; }
</style>
