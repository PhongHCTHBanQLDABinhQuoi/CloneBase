<template>
  <div class="panel">
    <header>
      <b>{{ TITLES[mode] }}</b>
      <button type="button" aria-label="Đóng khung phụ" @click="$emit('close')"><AppIcon name="x" :size="16" /></button>
    </header>
    <div class="content">
      <InfoPanel v-if="mode === 'info'" :conversation-id="conversationId" :online="online" :me-id="meId" @changed="$emit('changed')" @gone="$emit('gone')" @open="(id) => $emit('open', id)" />

      <template v-else-if="mode === 'search'">
        <NInput v-model:value="q" clearable placeholder="Nhập ít nhất 2 ký tự (có dấu hoặc không)" @update:value="searchSoon">
          <template #prefix><AppIcon name="search" :size="14" /></template>
        </NInput>
        <div v-if="q.trim().length >= 2" style="margin-top: 10px">
          <StateView :state="state" :message="error" icon="search" title="Không tìm thấy tin nhắn phù hợp" @retry="load">
            <HitList :items="items" @pick="(r) => $emit('jump', r)" />
          </StateView>
        </div>
      </template>

      <StateView v-else-if="mode === 'pins'" :state="state" :message="error" icon="pin" title="Chưa có tin nhắn được ghim" @retry="load">
        <div v-for="p in items" :key="p.id" class="pinrow">
          <HitList :items="[p]" @pick="(r) => $emit('jump', r)" />
          <button v-if="canUnpin" type="button" title="Bỏ ghim" aria-label="Bỏ ghim" @click="unpin(p)"><AppIcon name="x" :size="14" /></button>
        </div>
      </StateView>

      <StateView v-else :state="state" :message="error" icon="file" title="Chưa có tệp nào được chia sẻ" @retry="load">
        <div v-for="f in items" :key="f.id" class="filerow">
          <MessageFiles :files="[f]" />
          <button type="button" class="faint" @click="$emit('jump', { id: f.message_id })">{{ f.uploaded_by_name }} · {{ fmtDateTime(f.created_at) }}</button>
        </div>
      </StateView>
    </div>
  </div>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { NInput } from 'naive-ui';
import { chatApi } from '@/api/chat';
import { useToastStore } from '@/stores/toast';
import { fmtDateTime } from '@/utils/format';
import AppIcon from '@/components/ui/AppIcon.vue';
import StateView from '@/components/shared/StateView.vue';
import InfoPanel from './InfoPanel.vue';
import HitList from './HitList.vue';
import MessageFiles from './MessageFiles.vue';

const props = defineProps({
  mode: { type: String, required: true }, // info | search | pins | files
  conversationId: { type: Number, required: true },
  online: { type: Set, required: true },
  meId: { type: Number, default: 0 },
  canUnpin: { type: Boolean, default: false }
});
const emit = defineEmits(['close', 'changed', 'gone', 'open', 'jump', 'unpinned']);
const TITLES = { info: 'Thông tin hội thoại', search: 'Tìm trong hội thoại', pins: 'Tin nhắn đã ghim', files: 'Tệp, ảnh đã chia sẻ' };

const toast = useToastStore();
const items = ref([]);
const q = ref('');
const loading = ref(false);
const error = ref('');
let timer = null;
let seq = 0;

const state = computed(() => (loading.value ? 'loading' : error.value ? 'error' : items.value.length ? 'ready' : 'empty'));

async function load() {
  if (props.mode === 'info') return;
  const mine = ++seq;
  error.value = '';
  if (props.mode === 'search' && q.value.trim().length < 2) { items.value = []; return; }
  loading.value = true;
  try {
    const r = props.mode === 'pins' ? await chatApi.pins(props.conversationId)
      : props.mode === 'files' ? await chatApi.files(props.conversationId)
        : await chatApi.searchIn(props.conversationId, q.value.trim());
    if (mine === seq) items.value = r;
  } catch (e) {
    if (mine === seq) error.value = e.message;
  } finally {
    if (mine === seq) loading.value = false;
  }
}
function searchSoon() { clearTimeout(timer); timer = setTimeout(load, 300); }
async function unpin(p) {
  try {
    await chatApi.pinMessage(p.id, false);
    emit('unpinned', p.id);
    await load();
  } catch (e) { toast.push(e.message, 'danger'); }
}
onMounted(load);
onBeforeUnmount(() => clearTimeout(timer));
</script>

<style scoped>
.panel { display: flex; flex-direction: column; min-height: 0; height: 100%; background: var(--surface); }
header { display: flex; align-items: center; justify-content: space-between; padding: 9px 12px; border-bottom: 1px solid var(--border); background: var(--surface-2); min-height: 57px; }
header button, .pinrow > button { border: 0; background: transparent; width: 32px; height: 32px; display: grid; place-items: center; flex-shrink: 0; }
.content { flex: 1; min-height: 0; overflow-y: auto; padding: 12px; }
.pinrow { display: flex; align-items: flex-start; }
.pinrow > :first-child { flex: 1; min-width: 0; }
.filerow { padding: 6px 0; border-bottom: 1px solid var(--border); display: flex; flex-direction: column; gap: 3px; align-items: flex-start; }
.filerow button { border: 0; background: transparent; padding: 0; font-size: 12px; }
</style>
