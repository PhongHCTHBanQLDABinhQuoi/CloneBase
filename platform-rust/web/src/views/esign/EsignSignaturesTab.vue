<template>
  <div>
    <div class="st-head">
      <p class="faint">{{ DISCLAIMER_SHORT }}</p>
      <BaseButton @click="creating = true"><AppIcon name="plus" :size="15" /><span>Thêm chữ ký</span></BaseButton>
    </div>
    <StateView :state="state" :message="errorMsg" title="Chưa có mẫu chữ ký" icon="pen" @retry="load">
      <div v-if="mainSigs.length" class="st-group">
        <h3 class="st-group-title">Chữ ký ({{ mainSigs.length }})</h3>
        <div class="st-grid">
          <article v-for="s in mainSigs" :key="s.id" class="st-card">
            <div class="st-row">
              <b>{{ s.name }}</b>
              <StatusChip v-if="s.is_default" tone="done">Mặc định</StatusChip>
            </div>
            <div class="st-img"><img :src="esignApi.fileUrl(s.file_id)" :alt="s.name" /></div>
            <div class="st-row">
              <span class="faint">{{ relTime(s.created_at) }}</span>
              <span class="st-spacer" />
              <BaseButton v-if="!s.is_default" variant="ghost" size="sm" @click="setDefault(s)">Đặt mặc định</BaseButton>
              <BaseButton variant="ghost" size="sm" @click="renaming = s">Đổi tên</BaseButton>
              <BaseButton variant="ghost" size="sm" @click="deleting = s">Xóa</BaseButton>
            </div>
          </article>
        </div>
      </div>

      <div v-if="initialSigs.length" class="st-group">
        <h3 class="st-group-title">Ký nháy ({{ initialSigs.length }})</h3>
        <div class="st-grid">
          <article v-for="s in initialSigs" :key="s.id" class="st-card">
            <div class="st-row">
              <b>{{ s.name }}</b>
              <StatusChip v-if="s.is_default" tone="done">Mặc định</StatusChip>
            </div>
            <div class="st-img"><img :src="esignApi.fileUrl(s.file_id)" :alt="s.name" /></div>
            <div class="st-row">
              <span class="faint">{{ relTime(s.created_at) }}</span>
              <span class="st-spacer" />
              <BaseButton v-if="!s.is_default" variant="ghost" size="sm" @click="setDefault(s)">Đặt mặc định</BaseButton>
              <BaseButton variant="ghost" size="sm" @click="renaming = s">Đổi tên</BaseButton>
              <BaseButton variant="ghost" size="sm" @click="deleting = s">Xóa</BaseButton>
            </div>
          </article>
        </div>
      </div>
    </StateView>

    <section v-if="ap" class="st-card st-ap">
      <div class="st-row"><h3>Mẫu hiển thị chữ ký</h3><StatusChip :tone="ap.mine ? 'info' : 'todo'">{{ ap.mine ? 'Mẫu cá nhân' : 'Mẫu chung' }}</StatusChip></div>
      <p v-if="!editable" class="faint">Quản trị hệ thống đang áp dụng một mẫu chung cho mọi người.</p>
      <div class="st-row">
        <NCheckbox v-for="[k, label] in flags" :key="k" v-model:checked="form[k]" :disabled="!editable">{{ label }}</NCheckbox>
      </div>
      <div class="field-row">
        <div class="field-group"><label>Định dạng thời gian</label><NSelect v-model:value="form.date_format" :disabled="!editable" :options="Object.entries(ap.formats || {}).map(([value, label]) => ({ value, label }))" /></div>
        <div class="field-group"><label>Màu chữ</label><NSelect v-model:value="form.color" :disabled="!editable" :options="[{ value: 'blue', label: 'Xanh đậm' }, { value: 'black', label: 'Đen' }]" /></div>
      </div>
      <div class="faint">Xem trước trực tiếp theo lựa chọn hiện tại:</div>
      <div :class="['st-sample', { black: form.color === 'black' }]">
        <div v-if="form.show_image" style="font-style: italic; opacity: 0.75">[Ảnh chữ ký]</div>
        <div v-if="liveSample">{{ liveSample }}</div>
        <div v-if="!form.show_image && !form.show_name" class="faint">(Cần bật ít nhất ảnh chữ ký hoặc họ tên)</div>
      </div>
      <div v-if="editable" class="st-row">
        <BaseButton size="sm" :loading="saving" @click="saveAp">Lưu mẫu của tôi</BaseButton>
        <BaseButton v-if="ap.mine" variant="ghost" size="sm" @click="resetAp">Dùng mẫu chung</BaseButton>
      </div>
    </section>
    <div v-else-if="apError" class="st-card st-ap" role="alert">{{ apError }} <BaseButton variant="secondary" size="sm" @click="loadAp">Thử lại</BaseButton></div>

    <EsignSignatureModal :open="creating" @close="creating = false" @saved="onSaved" />
    <ConfirmModal :open="!!renaming" title="Đổi tên mẫu chữ ký" reason-mode="required" reason-label="Tên mẫu" :initial-reason="renaming?.name || ''" :loading="saving" @close="renaming = null" @confirm="rename" />
    <ConfirmModal :open="!!deleting" title="Xóa mẫu chữ ký" message="Các tài liệu đã ký trước đây không bị ảnh hưởng." ok-text="Xóa" danger :loading="saving" @close="deleting = null" @confirm="remove" />
  </div>
</template>

<script setup>
import { computed, onMounted, reactive, ref } from 'vue';
import { NCheckbox, NSelect } from 'naive-ui';
import { esignApi } from '@/api/esign';
import { useToastStore } from '@/stores/toast';
import { useAuthStore } from '@/stores/auth';
import { pad2, relTime } from '@/utils/format';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import ConfirmModal from '@/components/shared/ConfirmModal.vue';
import StateView from '@/components/shared/StateView.vue';
import EsignSignatureModal from './EsignSignatureModal.vue';
import { DISCLAIMER_SHORT } from './constants';

const toast = useToastStore();
const auth = useAuthStore();
const sigs = ref([]);
const loading = ref(true);
const errorMsg = ref('');
const ap = ref(null);
const apError = ref('');
const form = reactive({});
const creating = ref(false);
const renaming = ref(null);
const deleting = ref(null);
const saving = ref(false);

const flags = [['show_image', 'Ảnh chữ ký'], ['show_label', 'Nhãn “Đã ký”'], ['show_name', 'Họ tên'], ['show_title', 'Chức vụ'], ['show_time', 'Thời gian ký']];
const state = computed(() => (loading.value ? 'loading' : errorMsg.value ? 'error' : sigs.value.length ? 'ready' : 'empty'));
const mainSigs = computed(() => sigs.value.filter((s) => s.kind !== 'initial'));
const initialSigs = computed(() => sigs.value.filter((s) => s.kind === 'initial'));
// Dựng đúng như máy chủ đóng lên PDF (`sign_text`), với họ tên của chính người đang xem.
const liveSample = computed(() => {
  const n = new Date();
  const [d, mo, h, mi, sec] = [n.getDate(), n.getMonth() + 1, n.getHours(), n.getMinutes(), n.getSeconds()].map(pad2);
  const day = `${d}/${mo}/${n.getFullYear()}`;
  const time = {
    'dd/MM/yyyy HH:mm': `${day} ${h}:${mi}`, 'HH:mm:ss dd/MM/yyyy': `${h}:${mi}:${sec} ${day}`, 'dd/MM/yyyy': day,
    long: `lúc ${h}:${mi} ngày ${d} tháng ${mo} năm ${n.getFullYear()}`
  }[form.date_format] || `${h}:${mi} ${day}`;
  const parts = [
    form.show_name && (auth.user?.full_name || auth.user?.username),
    form.show_title && (auth.user?.title || auth.user?.position_name),
    form.show_time && time
  ].filter(Boolean);
  if (!parts.length) return form.show_label ? 'Đã ký' : '';
  return `${form.show_label ? 'Đã ký: ' : ''}${parts.join(' – ')}`;
});
const editable = computed(() => ap.value?.global?.allow_personal === true);

async function load() {
  loading.value = true;
  errorMsg.value = '';
  try { sigs.value = await esignApi.signatures(); } catch (e) { errorMsg.value = e.message; } finally { loading.value = false; }
}
async function loadAp() {
  apError.value = '';
  try {
    const r = await esignApi.appearance();
    ap.value = r;
    Object.assign(form, r.effective);
  } catch (e) {
    apError.value = e.message;
  }
}
async function act(fn, message) {
  saving.value = true;
  try {
    await fn();
    toast.push(message, 'ok');
    return true;
  } catch (e) {
    toast.push(e.message, 'danger');
    return false;
  } finally {
    saving.value = false;
  }
}
function onSaved() { creating.value = false; load(); }
async function setDefault(s) {
  if (await act(() => esignApi.updateSignature(s.id, { is_default: true }), 'Đã đặt mặc định')) load();
}
async function rename(name) {
  if (await act(() => esignApi.updateSignature(renaming.value.id, { name }), 'Đã đổi tên')) { renaming.value = null; load(); }
}
async function remove() {
  if (await act(() => esignApi.deleteSignature(deleting.value.id), 'Đã xóa mẫu chữ ký')) { deleting.value = null; load(); }
}
async function saveAp() {
  if (!form.show_image && !form.show_name) return toast.push('Cần hiển thị ít nhất ảnh chữ ký hoặc họ tên', 'warn');
  if (await act(() => esignApi.saveAppearance({ ...form }), 'Đã lưu mẫu hiển thị')) loadAp();
}
async function resetAp() {
  if (await act(() => esignApi.resetAppearance(), 'Đã dùng lại mẫu chung')) loadAp();
}
onMounted(() => { load(); loadAp(); });
</script>

<style scoped>
.st-head { display: flex; justify-content: space-between; gap: 12px; flex-wrap: wrap; align-items: center; }
.st-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); gap: 12px; }
.st-group + .st-group { margin-top: 16px; }
.st-group-title { font-size: 13.5px; margin: 0 0 8px; color: var(--ink-soft); }
.st-card { background: var(--surface); border: 1px solid var(--border); border-radius: var(--r-lg); padding: 12px; min-width: 0; }
.st-row { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
.st-row h3 { margin: 0; font-size: 14.5px; }
.st-spacer { flex: 1; }
.st-img { height: 110px; margin: 8px 0; background: #fff; border-radius: var(--r-sm); display: flex; align-items: center; justify-content: center; }
.st-img img { max-width: 100%; max-height: 100px; }
.st-ap { margin-top: 16px; display: flex; flex-direction: column; gap: 10px; }
.st-sample { background: #fff; border: 1px dashed var(--border-strong); border-radius: var(--r-sm); padding: 12px; color: #0b2a8a; font-family: 'Times New Roman', serif; }
.st-sample.black { color: #111; }
</style>
