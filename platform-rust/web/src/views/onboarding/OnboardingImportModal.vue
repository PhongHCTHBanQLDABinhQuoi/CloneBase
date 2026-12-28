<template>
  <BaseModal :open="open" title="Nhập hội nhập hàng loạt từ Excel" @close="close">
    <p class="faint">Tải tệp mẫu, điền mỗi người một dòng rồi chọn tệp để xem trước. Chỉ các dòng hợp lệ được khởi tạo.</p>
    <div class="obi-row">
      <BaseButton variant="secondary" size="sm" @click="template">Tải tệp mẫu</BaseButton>
      <input type="file" accept=".xlsx" aria-label="Tệp Excel cần nhập" :disabled="busy" @change="pick" />
    </div>
    <template v-if="result">
      <p><b>{{ result.created || result.ready }}</b> {{ result.created ? 'quy trình đã khởi tạo' : 'dòng hợp lệ' }} / {{ result.rows.length }} dòng</p>
      <ul class="obi-list">
        <li v-for="r in result.rows" :key="r.row">
          <span class="faint">Dòng {{ r.row }}</span> {{ r.employee }} · {{ r.template }}
          <span v-if="r.error" class="obi-err">— {{ r.error }}</span>
          <span v-else-if="r.process_id" class="obi-ok">— đã khởi tạo</span>
        </li>
      </ul>
    </template>
    <template #footer>
      <BaseButton variant="ghost" :disabled="busy" @click="close">Đóng</BaseButton>
      <BaseButton :loading="busy" :disabled="!result?.ready || !!result?.created" @click="send(true)">Khởi tạo dòng hợp lệ</BaseButton>
    </template>
  </BaseModal>
</template>

<script setup>
import { ref, watch } from 'vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import { onboardingApi } from '@/api/onboarding';
import { useToastStore } from '@/stores/toast';

const props = defineProps({ open: { type: Boolean, default: false } });
const emit = defineEmits(['close', 'done']);
const toast = useToastStore();
const busy = ref(false);
const result = ref(null);
let data = '';

watch(() => props.open, (v) => { if (v) { result.value = null; data = ''; } });

function close() { if (!busy.value) emit('close'); }
async function template() {
  try { await onboardingApi.importTemplate(); } catch (e) { toast.push(e.message, 'danger'); }
}
function pick(ev) {
  const f = ev.target.files?.[0];
  result.value = null;
  if (!f) return;
  if (f.size > 1024 * 1024) { toast.push('Tệp quá lớn (tối đa 1 MB)', 'warn'); return; }
  const rd = new FileReader();
  rd.onload = () => { data = String(rd.result).split(',')[1] || ''; send(false); };
  rd.readAsDataURL(f);
}
async function send(commit) {
  busy.value = true;
  try {
    result.value = await onboardingApi.importRun({ data_base64: data, commit });
    if (commit) emit('done');
  } catch (e) {
    toast.push(e.message, 'danger');
  } finally {
    busy.value = false;
  }
}
</script>

<style scoped>
.obi-row { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin: 8px 0; }
.obi-list { max-height: 320px; overflow: auto; padding-left: 0; list-style: none; }
.obi-list li { padding: 4px 0; border-bottom: 1px solid var(--line, var(--surface-3)); font-size: 13px; }
.obi-err { color: var(--danger); }
.obi-ok { color: var(--ok); }
</style>
