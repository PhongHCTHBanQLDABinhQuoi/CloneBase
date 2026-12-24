<template>
  <div class="vf">
    <section class="vf-card">
      <h3>Tra cứu theo mã xác minh</h3>
      <div class="vf-row">
        <NInput v-model:value="input" placeholder="Mã trên trang xác nhận hoặc mã QR" :input-props="{ 'aria-label': 'Mã xác minh' }" @keydown.enter="apply" />
        <BaseButton @click="apply">Tra cứu</BaseButton>
      </div>
    </section>

    <StateView v-if="code" :state="state" :message="errorMsg" @retry="lookup">
      <EsignBrief v-if="info" :brief="info" @open="(id) => $emit('open', id)" />
    </StateView>

    <section class="vf-card">
      <h3>Đối chiếu tệp PDF{{ code ? ' với hồ sơ của mã trên' : '' }}</h3>
      <label class="vf-drop" @dragover.prevent @drop.prevent="(e) => check(e.dataTransfer.files[0])">
        <input type="file" accept="application/pdf,.pdf" @change="(e) => { check(e.target.files[0]); e.target.value = ''; }" />
        <span>Kéo thả hoặc bấm để chọn tệp PDF cần xác minh</span>
      </label>
      <p class="faint">Tệp chỉ dùng để tính mã băm, không được lưu lại. Chỉ cần sửa một ký tự, mã băm sẽ khác.</p>
      <div v-if="checking" class="faint" aria-busy="true">Đang tính mã băm và đối chiếu…</div>
      <div v-if="fileError" class="vf-result error" role="alert">{{ fileError }}</div>
      <div v-if="result" :class="['vf-result', result.level]" role="status">
        <b>{{ result.message }}</b>
        <div>Tệp: {{ fileName }}</div>
        <div class="mono vf-break">SHA-256: {{ result.sha256 }}</div>
      </div>
    </section>
    <EsignBrief v-if="result?.doc && !code" :brief="result.doc" @open="(id) => $emit('open', id)" />
  </div>
</template>

<script setup>
import { computed, ref, watch } from 'vue';
import { NInput } from 'naive-ui';
import { esignApi } from '@/api/esign';
import BaseButton from '@/components/ui/BaseButton.vue';
import StateView from '@/components/shared/StateView.vue';
import EsignBrief from './EsignBrief.vue';

const props = defineProps({ code: { type: String, default: '' } });
const emit = defineEmits(['code', 'open']);

const input = ref('');
const info = ref(null);
const loading = ref(false);
const errorMsg = ref('');
const errorStatus = ref(0);
const result = ref(null);
const fileName = ref('');
const fileError = ref('');
const checking = ref(false);
const state = computed(() => (loading.value ? 'loading' : errorMsg.value ? (errorStatus.value === 404 ? 'not-found' : 'error') : 'ready'));

async function lookup() {
  info.value = null;
  errorMsg.value = '';
  result.value = null;
  if (!props.code) return;
  loading.value = true;
  try {
    info.value = await esignApi.verifyCode(props.code);
  } catch (e) {
    errorMsg.value = e.message;
    errorStatus.value = e.status;
  } finally {
    loading.value = false;
  }
}
function apply() {
  const v = input.value.trim();
  if (v === props.code) lookup();
  else emit('code', v);
}
async function check(file) {
  if (!file || checking.value) return;
  result.value = null;
  fileError.value = '';
  fileName.value = file.name;
  checking.value = true;
  try {
    result.value = await esignApi.verifyFile(file, props.code);
  } catch (e) {
    fileError.value = e.message;
  } finally {
    checking.value = false;
  }
}
watch(() => props.code, (c) => { input.value = c; lookup(); }, { immediate: true });
</script>

<style scoped>
.vf { display: flex; flex-direction: column; gap: 14px; }
.vf-card { background: var(--surface); border: 1px solid var(--border); border-radius: var(--r-lg); padding: 14px; }
.vf-card h3 { margin: 0 0 10px; font-size: 14.5px; }
.vf-row { display: flex; gap: 8px; }
.vf-drop { display: block; position: relative; border: 2px dashed var(--border-strong); border-radius: var(--r); padding: 28px 12px; text-align: center; cursor: pointer; }
.vf-drop input { position: absolute; inset: 0; opacity: 0; cursor: pointer; width: 100%; }
.vf-drop:focus-within { border-color: var(--accent); }
.vf-result { border: 1px solid var(--border); border-left-width: 6px; border-radius: var(--r-sm); padding: 10px 12px; font-size: 13.5px; }
.vf-result.success { border-left-color: var(--ok); }
.vf-result.warning { border-left-color: var(--warn); }
.vf-result.error { border-left-color: var(--danger); }
.vf-break { overflow-wrap: anywhere; }
</style>
