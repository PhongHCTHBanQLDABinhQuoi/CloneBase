<template>
  <BaseModal :open="open" :title="results ? `Kết quả: ${results.signed}/${results.total} hồ sơ` : `Ký hàng loạt ${items.length} hồ sơ`" width="620px" @close="close">
    <ul v-if="results" class="bt-list">
      <li v-for="x in results.results" :key="x.id">
        <div>
          <b>{{ x.code || `#${x.id}` }}</b> {{ x.title || '' }}
          <div v-if="x.error" class="bt-err">{{ x.error }}</div>
          <div v-else-if="x.warning" class="faint">{{ x.warning }}</div>
        </div>
        <StatusChip :tone="x.ok ? 'done' : 'danger'">{{ x.ok ? 'Đã ký' : 'Chưa ký' }}</StatusChip>
      </li>
    </ul>
    <template v-else>
      <ul class="bt-list">
        <li v-for="d in items" :key="d.id"><span>{{ d.code }} · {{ d.title }}</span><StatusChip v-if="d.my_role === 'initial'" tone="info">Ký nháy</StatusChip></li>
      </ul>
      <div class="field-group">
        <label>Mẫu chữ ký</label>
        <NSelect v-model:value="signatureId" :options="sigOpts" :loading="loading" clearable placeholder="Để trống: tự chọn theo vai trò" />
      </div>
      <div class="field-group">
        <label for="bt-pw">Mật khẩu đăng nhập (xác thực một lần) *</label>
        <NInput v-model:value="password" type="password" :input-props="{ id: 'bt-pw', autocomplete: 'current-password' }" @keydown.enter.prevent="submit" />
      </div>
      <div class="field-group"><label>Ý kiến (ghi cho mọi hồ sơ)</label><NInput v-model:value="note" :maxlength="1000" /></div>
      <p class="faint">{{ DISCLAIMER_SHORT }}</p>
      <div v-if="error" class="bt-err" role="alert">{{ error }}</div>
    </template>
    <template #footer>
      <BaseButton variant="ghost" :disabled="busy" @click="close">{{ results ? 'Đóng' : 'Hủy' }}</BaseButton>
      <BaseButton v-if="!results" variant="ok" :loading="busy" @click="submit">Ký tất cả</BaseButton>
    </template>
  </BaseModal>
</template>

<script setup>
import { computed, ref, watch } from 'vue';
import { NInput, NSelect } from 'naive-ui';
import { esignApi } from '@/api/esign';
import { useToastStore } from '@/stores/toast';
import BaseModal from '@/components/ui/BaseModal.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import { DISCLAIMER_SHORT } from './constants';

const props = defineProps({
  open: { type: Boolean, default: false },
  items: { type: Array, default: () => [] }
});
const emit = defineEmits(['close', 'done']);
const toast = useToastStore();

const sigs = ref([]);
const loading = ref(false);
const signatureId = ref(null);
const password = ref('');
const note = ref('');
const error = ref('');
const busy = ref(false);
const results = ref(null);
const sigOpts = computed(() => sigs.value.map((s) => ({ value: s.id, label: `${s.name} (${s.kind === 'initial' ? 'ký nháy' : 'chữ ký'})${s.is_default ? ', mặc định' : ''}` })));

watch(() => props.open, async (v) => {
  password.value = '';
  if (!v) return;
  results.value = null;
  signatureId.value = null;
  note.value = '';
  error.value = '';
  loading.value = true;
  try { sigs.value = await esignApi.signatures(); } catch (e) { error.value = e.message; } finally { loading.value = false; }
});

function close() {
  if (busy.value) return;
  if (results.value) emit('done');
  else emit('close');
}
async function submit() {
  if (busy.value) return;
  if (!password.value) { error.value = 'Vui lòng nhập mật khẩu đăng nhập.'; return; }
  busy.value = true;
  error.value = '';
  try {
    results.value = await esignApi.batchSign({ ids: props.items.map((d) => d.id), password: password.value, signature_id: signatureId.value, note: note.value.trim() || null });
    toast.push(`Đã ký ${results.value.signed}/${results.value.total} hồ sơ`, results.value.signed ? 'ok' : 'warn');
  } catch (e) {
    error.value = e.message;
  } finally {
    password.value = '';
    busy.value = false;
  }
}
</script>

<style scoped>
.bt-list { list-style: none; margin: 0 0 12px; padding: 0; max-height: 260px; overflow: auto; }
.bt-list li { display: flex; justify-content: space-between; gap: 10px; padding: 7px 0; border-bottom: 1px solid var(--border); font-size: 13.5px; }
.bt-err { color: var(--danger); font-size: 12.5px; }
</style>
