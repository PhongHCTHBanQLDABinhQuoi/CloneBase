<template>
  <section class="sfc-card">
    <div class="sfc-head">
      <h4><AppIcon name="lock" :size="14" /> Tệp văn bản mật (chỉ xem có dấu chìm)</h4>
      <StatusChip tone="danger">{{ data?.secrecy_label || 'Mật' }}</StatusChip>
    </div>
    <p v-if="data && data.font_ok === false" class="sfc-warn" role="alert">Máy chủ thiếu phông chữ Unicode: dấu chìm có thể không hiện đúng chữ tiếng Việt.</p>
    <div v-if="loading" class="faint">Đang tải danh sách tệp mật...</div>
    <div v-else-if="!(data?.files || []).length" class="faint">Chưa có tệp nào.</div>
    <ul v-else class="sfc-list">
      <li v-for="f in data.files" :key="f.id" class="sfc-item">
        <div style="flex: 1; min-width: 0">
          <div class="bold">{{ f.original_name }}</div>
          <div class="faint">{{ fmtSize(f.size) }}</div>
        </div>
        <BaseButton v-if="f.viewable" variant="primary" size="sm" @click="viewing = f">Xem</BaseButton>
        <BaseButton variant="secondary" size="sm" @click="downloadWm(f.id)">Tải bản dấu chìm</BaseButton>
        <BaseButton v-if="data.can_original" variant="ghost" size="sm" @click="downloadOrig(f.id)">Bản gốc</BaseButton>
        <BaseButton v-if="canEdit" variant="ghost" size="sm" @click="removing = f">Xóa</BaseButton>
      </li>
    </ul>
    <div v-if="canSigned" class="sfc-up"><label>Tải bản đã ký (phát hành)<input type="file" multiple @change="upload($event, 'doc_outgoing_signed_mat')" /></label></div>
    <div v-if="canEdit" class="sfc-up"><label>Tải tệp mật lên<input type="file" multiple @change="upload($event, ENTITY[kind])" /></label></div>
    <BaseModal :open="!!viewing" :title="viewing?.original_name || ''" width="860px" @close="viewing = null">
      <div class="sfc-view" @contextmenu.prevent>
        <PdfViewer v-if="viewing" :src="`/api/docs/secure/file/${viewing.id}`" />
      </div>
    </BaseModal>
    <ConfirmModal :open="!!removing" title="Xóa tệp mật" :message="`Xóa tệp ${removing?.original_name || ''}?`" ok-text="Xóa" danger @close="removing = null" @confirm="remove" />
  </section>
</template>

<script setup>
import { ref, watch } from 'vue';
import { docsApi } from '@/api/docs';
import { useToastStore } from '@/stores/toast';
import { fmtSize } from '@/utils/format';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import ConfirmModal from '@/components/shared/ConfirmModal.vue';
import PdfViewer from '@/views/esign/PdfViewer.vue';
import { api } from '@/api/client';

const props = defineProps({
  kind: { type: String, required: true },
  docId: { type: [Number, String], required: true },
  canEdit: { type: Boolean, default: false },
  canSigned: { type: Boolean, default: false }
});
const viewing = ref(null);
const removing = ref(null);

const toast = useToastStore();
const loading = ref(false);
const data = ref(null);

async function load() {
  if (!props.docId) return;
  loading.value = true;
  try { data.value = await docsApi.secureFiles(props.kind, props.docId); } catch { data.value = null; }
  finally { loading.value = false; }
}
const ENTITY = { in: 'doc_incoming_mat', out: 'doc_outgoing_mat' };
async function upload(e, entity) {
  const files = e.target.files;
  if (!files?.length) return;
  try {
    await api.upload(files, { entity, entity_id: props.docId });
    toast.push('Đã tải tệp lên.', 'success');
    load();
  } catch (err) { toast.push(err.message, 'error'); }
  e.target.value = '';
}
async function remove() {
  try { await api.del(`/api/files/${removing.value.id}`); removing.value = null; load(); } catch (e) { toast.push(e.message, 'error'); }
}
async function downloadWm(fid) {
  try { await docsApi.secureDownload(fid, 1); } catch (e) { toast.push(e.message, 'error'); }
}
async function downloadOrig(fid) {
  try { await docsApi.secureOriginal(fid); } catch (e) { toast.push(e.message, 'error'); }
}
watch(() => [props.kind, props.docId], load, { immediate: true });
</script>

<style scoped>
.sfc-up input { max-width: 100%; }
section li { flex-wrap: wrap; }
.sfc-warn { margin: 0 0 8px; font-size: 12.5px; color: var(--danger); }
.sfc-up { margin-top: 10px; font-size: 12.5px; }
.sfc-up label { display: flex; flex-direction: column; gap: 4px; }
.sfc-view { max-height: 70vh; overflow: auto; user-select: none; }
.sfc-card { background: var(--danger-soft); border: 1px solid var(--danger-border); border-radius: var(--r-lg); padding: 14px 16px; }
.sfc-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 10px; flex-wrap: wrap; }
.sfc-head h4 { margin: 0; font-size: 13.5px; display: inline-flex; align-items: center; gap: 6px; color: var(--danger); }
.sfc-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 8px; }
.sfc-item { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; padding: 8px 10px; border-radius: var(--r-sm); background: var(--surface); font-size: 12.5px; }
</style>
