<template>
  <section class="sfc-card">
    <div class="sfc-head">
      <h4><AppIcon name="lock" :size="14" /> Tệp văn bản mật (chỉ xem có dấu chìm)</h4>
      <StatusChip tone="danger">{{ data?.secrecy_label || 'Mật' }}</StatusChip>
    </div>
    <div v-if="loading" class="faint">Đang tải danh sách tệp mật...</div>
    <div v-else-if="!(data?.files || []).length" class="faint">Chưa có tệp nào.</div>
    <ul v-else class="sfc-list">
      <li v-for="f in data.files" :key="f.id" class="sfc-item">
        <div style="flex: 1; min-width: 0">
          <div class="bold">{{ f.original_name }}</div>
          <div class="faint">{{ fmtSize(f.size) }}</div>
        </div>
        <BaseButton variant="secondary" size="sm" @click="downloadWm(f.id)">Tải bản dấu chìm</BaseButton>
        <BaseButton v-if="data.can_original" variant="ghost" size="sm" @click="downloadOrig(f.id)">Bản gốc</BaseButton>
      </li>
    </ul>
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

const props = defineProps({
  kind: { type: String, required: true },
  docId: { type: [Number, String], required: true }
});

const toast = useToastStore();
const loading = ref(false);
const data = ref(null);

async function load() {
  if (!props.docId) return;
  loading.value = true;
  try { data.value = await docsApi.secureFiles(props.kind, props.docId); } catch { data.value = null; }
  finally { loading.value = false; }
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
.sfc-card { background: var(--danger-soft); border: 1px solid var(--danger-border); border-radius: var(--r-lg); padding: 14px 16px; }
.sfc-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 10px; flex-wrap: wrap; }
.sfc-head h4 { margin: 0; font-size: 13.5px; display: inline-flex; align-items: center; gap: 6px; color: var(--danger); }
.sfc-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 8px; }
.sfc-item { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; padding: 8px 10px; border-radius: var(--r-sm); background: var(--surface); font-size: 12.5px; }
</style>
