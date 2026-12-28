<template>
  <section v-if="data" class="dac">
    <h3>Hồ sơ lưu trữ</h3>
    <template v-if="data.file">
      <p>
        <RouterLink v-if="data.file.can_view" :to="`/docs/archive/${data.file.id}`"><b class="mono">{{ data.file.code }}</b> — {{ data.file.title }}</RouterLink>
        <span v-else><b class="mono">{{ data.file.code }}</b> — {{ data.file.title }}</span>
        <span class="faint"> · năm {{ data.file.year }} · {{ statusMeta(ARCHIVE_STATUS, data.file.status).label }}</span>
      </p>
    </template>
    <template v-else>
      <p class="faint">Văn bản chưa được đưa vào hồ sơ.</p>
      <p v-if="!canAdd" class="faint">Chỉ đưa vào hồ sơ sau khi văn bản đã phát hành.</p>
      <BaseButton v-else variant="secondary" size="sm" @click="start">Đưa vào hồ sơ</BaseButton>
    </template>

    <BaseModal :open="open" title="Đưa văn bản vào hồ sơ" width="480px" @close="open = false">
      <div class="dac-mode" role="group" aria-label="Chọn cách đưa vào hồ sơ">
        <BaseButton :variant="creating ? 'ghost' : 'secondary'" size="sm" :aria-pressed="!creating" @click="creating = false">Hồ sơ đang lập</BaseButton>
        <BaseButton :variant="creating ? 'secondary' : 'ghost'" size="sm" :aria-pressed="creating" @click="creating = true">Lập hồ sơ mới</BaseButton>
      </div>
      <div v-if="creating" class="field-group">
        <label>Tiêu đề hồ sơ mới *</label>
        <NInput v-model:value="title" :maxlength="300" />
        <small class="faint">Hồ sơ mới tự cấp mã, năm hiện tại, bảo quản vĩnh viễn; sửa lại được trong Kho lưu trữ.</small>
      </div>
      <div v-else class="field-group">
        <label>Hồ sơ *</label>
        <NSelect v-model:value="fileId" filterable :options="data.open_files.map((f) => ({ value: f.id, label: `${f.code} — ${f.title} (${f.year})` }))" />
      </div>
      <div class="field-group"><label>Số tờ</label><NInputNumber v-model:value="pages" :min="1" :max="100000" style="width: 100%" /></div>
      <div class="field-group"><label>Ghi chú</label><NInput v-model:value="note" :maxlength="1000" /></div>
      <template #footer>
        <BaseButton variant="ghost" @click="open = false">Hủy</BaseButton>
        <BaseButton variant="primary" :disabled="creating ? !title.trim() : !fileId" :loading="saving" @click="add">Đưa vào hồ sơ</BaseButton>
      </template>
    </BaseModal>
  </section>
</template>

<script setup>
import { onMounted, ref, watch } from 'vue';
import { NInput, NInputNumber, NSelect } from 'naive-ui';
import { docsApi } from '@/api/docs';
import { useToastStore } from '@/stores/toast';
import { ARCHIVE_STATUS, statusMeta } from '@/utils/status';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';

const props = defineProps({
  kind: { type: String, required: true },
  docId: { type: [Number, String], required: true },
  canAdd: { type: Boolean, default: true }
});
const toast = useToastStore();
const data = ref(null);
const open = ref(false);
const fileId = ref(null);
const pages = ref(null);
const note = ref('');
const saving = ref(false);
const creating = ref(false);
const title = ref('');

function start() {
  creating.value = !data.value.open_files.length;
  open.value = true;
}

async function load() {
  try {
    const d = await docsApi.arcByDoc(props.kind, props.docId);
    data.value = { file: d.file || null, open_files: d.open_files || [] };
  } catch { data.value = null; }
}
async function add() {
  saving.value = true;
  try {
    if (creating.value) {
      const made = await docsApi.arcCreate({ title: title.value.trim(), year: new Date().getFullYear(), retention_permanent: true });
      // Giữ hồ sơ vừa lập làm lựa chọn: nếu bước đưa văn bản vào bị từ chối thì không lập trùng.
      data.value.open_files.unshift({ id: made.id, code: made.code, title: title.value.trim(), year: new Date().getFullYear() });
      fileId.value = made.id;
      creating.value = false;
    }
    await docsApi.arcAddItem(fileId.value, { doc_kind: props.kind, doc_id: Number(props.docId), pages: pages.value, note: note.value });
    open.value = false;
    toast.push('Đã đưa văn bản vào hồ sơ.', 'success');
    await load();
  } catch (e) { toast.push(e.message, 'error'); }
  finally { saving.value = false; }
}
watch(() => props.docId, load);
onMounted(load);
</script>

<style scoped>
.dac { background: var(--surface); border: 1px solid var(--border); border-radius: var(--r-lg); padding: 14px; overflow-wrap: anywhere; }
.dac h3 { margin: 0 0 8px; font-size: 14px; }
.dac p { margin: 0 0 8px; font-size: 13px; }
.dac-mode { display: flex; gap: 6px; flex-wrap: wrap; margin-bottom: 10px; }
</style>
