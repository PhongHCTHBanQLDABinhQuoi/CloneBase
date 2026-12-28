<template>
  <DetailDrawer :open="open" :title="title" :width="600" @close="emit('close')">
    <StateView :state="state" :message="error" @retry="load">
      <div v-if="record?.deleted_at" class="note">Bản ghi đang ở thùng rác.</div>
      <p v-if="record" class="faint meta">
        Tạo {{ fmtDateTime(record.created_at) }}<template v-if="record.created_by"> bởi {{ dir.userName(record.created_by) }}</template>
        <template v-if="record.form_name"> · từ biểu mẫu “{{ record.form_name }}”</template>
        <template v-else-if="record.source === 'import'"> · nhập từ tệp</template>
        <br />Sửa {{ fmtDateTime(record.updated_at) }}<template v-if="record.updated_by"> bởi {{ dir.userName(record.updated_by) }}</template>
      </p>

      <form id="tbl-record-form" @submit.prevent="save">
        <div v-for="c in table.columns" :key="c.id" :ref="(el) => setFieldEl(c.key, el)" class="field-group" :class="{ invalid: missing.has(c.key) }">
          <label>{{ c.name }}<span v-if="c.required && canEdit" class="req"> *</span></label>
          <div v-if="isComputed(c) || c.readonly || !canEdit" class="ro">
            <CellValue v-if="record" :column="c" :record="record" />
            <span v-else class="faint">Tự tính sau khi lưu</span>
          </div>
          <CellInput
            v-else
            v-model="form[c.key]"
            :column="c"
            :links="record?.links?.[c.key] || []"
            :files="record?.files?.[c.key] || []"
            @uploading="(v) => (uploading = v)"
          />
          <small v-if="missing.has(c.key)" class="err" role="alert">“{{ c.name }}” là bắt buộc</small>
          <small v-if="c.description" class="faint">{{ c.description }}</small>
        </div>
      </form>

      <template v-if="record">
        <CommentsPanel entity="tables_record" :entity-id="record.id" />
        <section class="hist">
          <h4>Lịch sử</h4>
          <div v-for="h in record.history || []" :key="h.id" class="h-item">
            <div><b>{{ h.user_name || 'Biểu mẫu công khai' }}</b> {{ ACTIONS[h.action] || h.action }} <span class="faint">· {{ fmtDateTime(h.created_at) }}</span></div>
            <div v-if="h.note" class="faint">{{ h.note }}</div>
            <div v-for="(ch, i) in h.changes || []" :key="i" class="h-change">{{ ch.n }}: {{ ch.f || '(trống)' }} → {{ ch.t || '(trống)' }}</div>
          </div>
          <div v-if="!record.history?.length" class="faint">Chưa có lịch sử.</div>
        </section>
      </template>
    </StateView>

    <template #footer>
      <BaseButton v-if="record && canEdit" variant="danger" :loading="deleting" @click="confirmOpen = true">Xóa</BaseButton>
      <BaseButton variant="ghost" @click="emit('close')">Đóng</BaseButton>
      <BaseButton v-if="canEdit && state === 'ready'" type="submit" form="tbl-record-form" :loading="saving" :disabled="uploading">{{ record ? 'Lưu thay đổi' : 'Thêm bản ghi' }}</BaseButton>
    </template>
  </DetailDrawer>

  <ConfirmModal :open="confirmOpen" title="Xóa bản ghi" message="Chuyển bản ghi này vào thùng rác?" ok-text="Xóa" danger :loading="deleting" @close="confirmOpen = false" @confirm="remove" />
</template>

<script setup>
import { isComputed } from './helpers';
import { computed, reactive, ref, watch } from 'vue';
import { tablesApi } from '@/api/tables';
import { useDirectoryStore } from '@/stores/directory';
import { useToastStore } from '@/stores/toast';
import { fmtDateTime } from '@/utils/format';
import BaseButton from '@/components/ui/BaseButton.vue';
import DetailDrawer from '@/components/ui/DetailDrawer.vue';
import CommentsPanel from '@/components/shared/CommentsPanel.vue';
import ConfirmModal from '@/components/shared/ConfirmModal.vue';
import StateView from '@/components/shared/StateView.vue';
import CellInput from './CellInput.vue';
import CellValue from './CellValue.vue';
import { isEmptyValue } from './helpers';

const ACTIONS = { create: 'tạo bản ghi', update: 'sửa', delete: 'chuyển vào thùng rác', restore: 'khôi phục' };

const props = defineProps({
  open: { type: Boolean, default: false },
  table: { type: Object, required: true },
  recordId: { type: Number, default: null },
  preset: { type: Object, default: null }
});
const emit = defineEmits(['close', 'changed']);
const dir = useDirectoryStore();
const toast = useToastStore();

const record = ref(null);
const form = reactive({});
let original = {};
const state = ref('ready');
const error = ref('');
const saving = ref(false);
const deleting = ref(false);
const uploading = ref(false);
const confirmOpen = ref(false);
const missing = ref(new Set());
const fieldEls = {};
const setFieldEl = (key, el) => { if (el) fieldEls[key] = el; };

const canEdit = computed(() => (record.value ? !!record.value.can_edit : !props.recordId && !!props.table.perm?.edit));
const title = computed(() => (props.recordId ? record.value?.label || (record.value ? `Bản ghi ${record.value.seq}` : 'Bản ghi') : 'Thêm bản ghi'));
const clone = (v) => (Array.isArray(v) ? [...v] : v);

function fill(data) {
  for (const k of Object.keys(form)) delete form[k];
  original = {};
  for (const c of props.table.columns) {
    if (isComputed(c) || c.readonly) continue;
    let v = data?.[c.key] ?? null;
    if (c.type === 'checkbox') v = !!v;
    form[c.key] = clone(v);
    original[c.key] = JSON.stringify(v);
  }
}

// Cùng luật với máy chủ: công thức và ô đánh dấu không tính; khi sửa chỉ xét ô đã đổi.
function missingRequired() {
  const changed = record.value ? changes() : null;
  return props.table.columns
    .filter((c) => c.required && !isComputed(c) && !c.readonly && c.type !== 'checkbox')
    .filter((c) => !changed || c.key in changed)
    .filter((c) => { const v = form[c.key]; return isEmptyValue(typeof v === 'string' ? v.trim() : v); })
    .map((c) => c.key);
}
// Ô vừa được điền thì bỏ báo lỗi ngay.
watch(form, () => {
  if (!missing.value.size) return;
  const still = new Set(missingRequired());
  missing.value = new Set([...missing.value].filter((k) => still.has(k)));
});

async function load() {
  missing.value = new Set();
  record.value = null;
  error.value = '';
  uploading.value = false;
  if (!props.recordId) {
    fill({});
    Object.assign(form, props.preset || {});
    state.value = 'ready';
    return;
  }
  state.value = 'loading';
  const rid = props.recordId;
  try {
    const res = await tablesApi.record(props.table.id, rid);
    if (rid !== props.recordId) return;
    record.value = res;
    fill(res.data);
    state.value = 'ready';
  } catch (e) {
    if (rid !== props.recordId) return;
    error.value = e.message;
    state.value = e.status === 404 ? 'not-found' : e.status === 403 ? 'forbidden' : 'error';
  }
}

// Chỉ gửi ô đã đổi: ô bị che (liên kết không được xem) không bị ghi đè.
function changes() {
  const out = {};
  for (const [k, v] of Object.entries(form)) {
    if (JSON.stringify(v) !== original[k] || (!record.value && props.preset && k in props.preset)) out[k] = v === '' ? null : v;
  }
  return out;
}

async function save() {
  if (!canEdit.value || saving.value) return;
  const lack = missingRequired();
  missing.value = new Set(lack);
  if (lack.length) {
    const el = fieldEls[lack[0]];
    el?.scrollIntoView({ block: 'center' });
    el?.querySelector('input, textarea, [tabindex]')?.focus();
    return;
  }
  saving.value = true;
  try {
    if (record.value) {
      const data = changes();
      if (!Object.keys(data).length) return emit('close');
      await tablesApi.updateRecord(props.table.id, record.value.id, data);
      toast.push('Đã lưu bản ghi', 'ok');
      await load();
      emit('changed');
    } else {
      await tablesApi.createRecord(props.table.id, changes());
      toast.push('Đã thêm bản ghi', 'ok');
      emit('changed');
      emit('close');
    }
  } catch (e) {
    toast.push(e.message, 'danger');
  } finally {
    saving.value = false;
  }
}

async function remove() {
  deleting.value = true;
  try {
    await tablesApi.deleteRecord(props.table.id, record.value.id);
    toast.push('Đã chuyển bản ghi vào thùng rác', 'ok');
    confirmOpen.value = false;
    emit('changed');
    emit('close');
  } catch (e) {
    toast.push(e.message, 'danger');
  } finally {
    deleting.value = false;
  }
}

watch(() => [props.open, props.recordId], () => { if (props.open) load(); }, { immediate: true });
</script>

<style scoped>
.meta { font-size: 12.5px; margin: 0 0 14px; }
.req { color: #dc2626; }
.ro { padding: 4px 0; }
.err { display: block; color: var(--danger, #dc2626); }
.invalid > label { color: var(--danger, #dc2626); }
.invalid :deep(.n-input), .invalid :deep(.n-base-selection) { outline: 1px solid var(--danger, #dc2626); border-radius: 6px; }
.note { padding: 8px 12px; border: 1px solid var(--border); border-radius: 8px; margin-bottom: 10px; }
.hist { margin-top: 18px; font-size: 13px; }
.h-item { padding: 8px 0; border-bottom: 1px solid var(--border); }
.h-change { color: var(--ink-soft); overflow-wrap: anywhere; }
</style>
