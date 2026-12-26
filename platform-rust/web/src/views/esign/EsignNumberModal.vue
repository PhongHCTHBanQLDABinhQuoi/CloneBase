<template>
  <BaseModal :open="open" title="Điền số, ngày ban hành" width="620px" @close="close">
    <p class="faint" style="margin-top: 0">
      <template v-if="fromOut">Hồ sơ từ văn bản đi: hệ thống cấp số theo dãy văn bản đi rồi điền vào ô “Số” và ô “Ngày”.</template>
      <template v-else>Chọn số đã giữ hoặc cấp số mới theo sổ; hệ thống kiểm trùng và điền vào ô đã đặt.</template>
    </p>
    <div v-if="loadError" class="nm-err" role="alert">{{ loadError }}</div>
    <template v-if="!fromOut && hasDocs">
      <div class="field-group">
        <label>Nguồn số</label>
        <NRadioGroup v-model:value="f.mode">
          <NRadio value="res">Dùng số đã giữ</NRadio>
          <NRadio value="new">Cấp số mới theo sổ</NRadio>
        </NRadioGroup>
      </div>
      <div v-if="f.mode === 'res'" class="field-group">
        <label>Số đã giữ</label>
        <NSelect v-model:value="f.reservation_id" :options="resOpts" filterable placeholder="Chọn số đã giữ" />
      </div>
      <template v-else>
        <div class="field-row">
          <div class="field-group"><label>Sổ</label><NSelect v-model:value="f.kind" :options="kindOpts" /></div>
          <div v-if="f.kind === 'internal'" class="field-group"><label>Sổ văn bản nội bộ</label><NSelect v-model:value="f.book_id" :options="bookOpts" /></div>
        </div>
        <div class="field-row">
          <div class="field-group"><label>Loại văn bản</label><NSelect v-model:value="f.type_code" :options="typeOpts" filterable /></div>
          <div class="field-group"><label>Đơn vị soạn thảo</label><DeptSelect v-model="f.dept_id" /></div>
        </div>
      </template>
    </template>
    <div v-if="!hasDocs" class="field-group"><label>Số, ký hiệu *</label><NInput v-model:value="f.manual_number" /></div>
    <div class="field-group"><label>Ngày ban hành *</label><NDatePicker v-model:formatted-value="f.issued_date" type="date" value-format="yyyy-MM-dd" format="dd/MM/yyyy" style="width: 100%" /></div>
    <div><NCheckbox v-model:checked="f.number_label">In kèm chữ “Số:”</NCheckbox> <NCheckbox v-model:checked="f.date_place">In kèm địa danh trước ngày</NCheckbox></div>
    <div class="field-group" style="margin-top: 12px">
      <label for="nm-pw">Mật khẩu đăng nhập *</label>
      <NInput v-model:value="password" type="password" :input-props="{ id: 'nm-pw', autocomplete: 'current-password' }" />
    </div>
    <div v-if="error" class="nm-err" role="alert">{{ error }}</div>
    <template #footer>
      <BaseButton variant="ghost" :disabled="busy" @click="close">Hủy</BaseButton>
      <BaseButton :loading="busy" @click="submit">Điền vào tài liệu</BaseButton>
    </template>
  </BaseModal>
</template>

<script setup>
import { computed, reactive, ref, watch } from 'vue';
import { NCheckbox, NDatePicker, NInput, NRadio, NRadioGroup, NSelect } from 'naive-ui';
import { api } from '@/api/client';
import { esignApi } from '@/api/esign';
import { useAuthStore } from '@/stores/auth';
import { useDirectoryStore } from '@/stores/directory';
import { useToastStore } from '@/stores/toast';
import { todayIso } from '@/utils/format';
import BaseModal from '@/components/ui/BaseModal.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import DeptSelect from '@/components/shared/DeptSelect.vue';

const props = defineProps({
  open: { type: Boolean, default: false },
  doc: { type: Object, default: null },
  hasDocs: { type: Boolean, default: false }
});
const emit = defineEmits(['close', 'done']);
const auth = useAuthStore();
const dir = useDirectoryStore();
const toast = useToastStore();

const f = reactive({});
const password = ref('');
const error = ref('');
const loadError = ref('');
const busy = ref(false);
const reservations = ref([]);
const docsMeta = ref(null);
const fromOut = computed(() => props.doc?.source_type === 'doc_outgoing');
const kindOpts = [{ value: 'out', label: 'Văn bản đi' }, { value: 'internal', label: 'Văn bản nội bộ' }];
const resOpts = computed(() => reservations.value.map((x) => ({ value: x.id, label: `${x.symbol} – ${x.summary}` })));
const bookOpts = computed(() => (docsMeta.value?.books || []).map((b) => ({ value: b.id, label: b.name })));
const typeOpts = computed(() => (docsMeta.value?.types || []).filter((t) => t.scope === 'all').map((t) => ({ value: t.code, label: t.name })));

watch(() => props.open, async (v) => {
  password.value = '';
  if (!v) return;
  error.value = '';
  loadError.value = '';
  await dir.load();
  Object.assign(f, { mode: 'new', reservation_id: null, kind: 'out', book_id: null, type_code: null, dept_id: auth.user?.department_id || dir.user(auth.user?.id)?.department_id || null, manual_number: '', issued_date: todayIso(), number_label: true, date_place: true });
  if (fromOut.value || !props.hasDocs) return;
  try {
    const [nums, meta] = await Promise.all([api.get('/api/docs/numbers', { query: { scope: 'all', status: 'approved' } }), api.get('/api/docs/meta')]);
    reservations.value = (Array.isArray(nums) ? nums : nums?.items || []).filter((x) => !x.used_id);
    docsMeta.value = meta;
    if (reservations.value.length) f.mode = 'res';
  } catch (e) {
    loadError.value = `Không tải được sổ văn bản: ${e.message}`;
  }
});

function close() {
  if (!busy.value) emit('close');
}
async function submit() {
  error.value = '';
  if (!password.value) { error.value = 'Vui lòng nhập mật khẩu đăng nhập.'; return; }
  if (!f.issued_date) { error.value = 'Vui lòng chọn ngày ban hành.'; return; }
  const body = { issued_date: f.issued_date, number_label: f.number_label, date_place: f.date_place, password: password.value };
  if (!props.hasDocs) {
    if (!f.manual_number.trim()) { error.value = 'Vui lòng nhập số, ký hiệu.'; return; }
    body.manual_number = f.manual_number.trim();
  } else if (!fromOut.value) {
    if (f.mode === 'res') {
      if (!f.reservation_id) { error.value = 'Chọn số đã giữ.'; return; }
      body.reservation_id = f.reservation_id;
    } else {
      if (!f.type_code || !f.dept_id) { error.value = 'Chọn loại văn bản và đơn vị soạn thảo.'; return; }
      Object.assign(body, { kind: f.kind, type_code: f.type_code, dept_id: f.dept_id, book_id: f.kind === 'internal' ? f.book_id : null });
    }
  }
  busy.value = true;
  try {
    const r = await esignApi.number(props.doc.id, body);
    toast.push(r?.symbol ? `Đã điền số ${r.symbol}` : 'Đã điền số, ngày ban hành', 'ok');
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
.nm-err { color: var(--danger); font-size: 12.5px; }
</style>
