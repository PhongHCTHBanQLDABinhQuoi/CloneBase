<template>
  <BaseModal :open="open" :title="title" width="620px" @close="close">
    <p style="margin-top: 0">Tài liệu: <b>{{ doc?.title }}</b> ({{ doc?.code }})</p>
    <template v-if="!approving">
      <div class="sm-head">
        <b>Chọn mẫu chữ ký</b>
        <BaseButton variant="secondary" size="sm" @click="creating = true">Tạo chữ ký mới</BaseButton>
      </div>
      <StateView :state="sigState" :message="sigError" title="Chưa có mẫu chữ ký" icon="pen" :rows="2" @retry="loadSigs">
        <div class="sm-grid">
          <button v-for="s in sigs" :key="s.id" type="button" :class="['sm-sig', { active: s.id === selected }]" :aria-pressed="s.id === selected" @click="selected = s.id">
            <span>{{ s.name }} · {{ s.kind === 'initial' ? 'Ký nháy' : 'Chữ ký' }}</span>
            <img :src="esignApi.fileUrl(s.file_id)" alt="" />
          </button>
        </div>
      </StateView>
    </template>
    <p v-else>Xác nhận bạn đã đọc và đồng ý nội dung tài liệu.</p>
    <div class="field-group" style="margin-top: 12px">
      <label for="sm-pw">Mật khẩu đăng nhập (xác thực) *</label>
      <NInput v-model:value="password" type="password" show-password-on="click" :input-props="{ id: 'sm-pw', autocomplete: 'current-password' }" @keydown.enter.prevent="submit" />
      <div v-if="error" class="sm-err" role="alert">{{ error }}</div>
    </div>
    <div class="field-group">
      <label for="sm-note">Ý kiến (không bắt buộc)</label>
      <NInput v-model:value="note" type="textarea" :rows="2" :maxlength="1000" :input-props="{ id: 'sm-note' }" />
    </div>
    <p class="faint">{{ DISCLAIMER_SHORT }}</p>
    <p v-if="fontWarning" class="sm-err">{{ fontWarning }}</p>
    <template #footer>
      <BaseButton variant="ghost" :disabled="busy" @click="close">Hủy</BaseButton>
      <BaseButton variant="ok" :loading="busy" @click="submit">{{ title }}</BaseButton>
    </template>
  </BaseModal>
  <EsignSignatureModal :open="creating" :kind="wantKind" @close="creating = false" @saved="onSigSaved" />
</template>

<script setup>
import { computed, ref, watch } from 'vue';
import { NInput } from 'naive-ui';
import { esignApi } from '@/api/esign';
import { useToastStore } from '@/stores/toast';
import BaseModal from '@/components/ui/BaseModal.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import StateView from '@/components/shared/StateView.vue';
import EsignSignatureModal from './EsignSignatureModal.vue';
import { DISCLAIMER_SHORT } from './constants';

const props = defineProps({
  open: { type: Boolean, default: false },
  doc: { type: Object, default: null },
  approving: { type: Boolean, default: false },
  fontWarning: { type: String, default: '' }
});
const emit = defineEmits(['close', 'done']);
const toast = useToastStore();

const sigs = ref([]);
const sigLoading = ref(false);
const sigError = ref('');
const selected = ref(null);
const password = ref('');
const note = ref('');
const error = ref('');
const busy = ref(false);
const creating = ref(false);

const wantKind = computed(() => (props.doc?.me?.role === 'initial' ? 'initial' : 'signature'));
const title = computed(() => (props.approving ? 'Xác nhận' : wantKind.value === 'initial' ? 'Ký nháy' : 'Ký'));
const sigState = computed(() => (sigLoading.value ? 'loading' : sigError.value ? 'error' : sigs.value.length ? 'ready' : 'empty'));

async function loadSigs() {
  sigLoading.value = true;
  sigError.value = '';
  try {
    sigs.value = await esignApi.signatures();
    const list = sigs.value;
    const pick = list.find((s) => s.kind === wantKind.value && s.is_default) || list.find((s) => s.kind === wantKind.value) || list[0];
    selected.value = pick?.id ?? null;
  } catch (e) {
    sigError.value = e.message;
  } finally {
    sigLoading.value = false;
  }
}
watch(() => props.open, (v) => {
  password.value = '';
  note.value = '';
  error.value = '';
  if (v && !props.approving) loadSigs();
});
async function onSigSaved() {
  creating.value = false;
  await loadSigs();
}
function close() {
  if (!busy.value) emit('close');
}
async function submit() {
  if (busy.value) return;
  if (!password.value) { error.value = 'Vui lòng nhập mật khẩu đăng nhập.'; return; }
  busy.value = true;
  error.value = '';
  try {
    const body = { password: password.value, note: note.value.trim() || null };
    // Không chọn mẫu vẫn gửi: máy chủ quyết định mẫu hiển thị có cần ảnh chữ ký hay không.
    if (!props.approving && selected.value) body.signature_id = selected.value;
    const r = props.approving ? await esignApi.approve(props.doc.id, body) : await esignApi.sign(props.doc.id, body);
    const what = props.approving ? 'Đã xác nhận' : 'Đã ký';
    toast.push(r?.status === 'completed' ? `${what} — hồ sơ hoàn thành` : what, 'ok');
    if (r?.warning) toast.push(r.warning, 'warn', 8000);
    emit('done');
  } catch (e) {
    error.value = e.message;
  } finally {
    password.value = '';
    busy.value = false;
  }
}
</script>

<style scoped>
.sm-head { display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px; gap: 8px; flex-wrap: wrap; }
.sm-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(170px, 1fr)); gap: 8px; }
.sm-sig { border: 1px solid var(--border); border-radius: var(--r); background: var(--surface); padding: 8px; font-size: 12.5px; display: flex; flex-direction: column; gap: 6px; align-items: center; cursor: pointer; }
.sm-sig.active { border-color: var(--accent); box-shadow: 0 0 0 2px var(--accent); }
.sm-sig img { max-width: 100%; height: 60px; object-fit: contain; background: #fff; }
.sm-err { color: var(--danger); font-size: 12.5px; }
</style>
