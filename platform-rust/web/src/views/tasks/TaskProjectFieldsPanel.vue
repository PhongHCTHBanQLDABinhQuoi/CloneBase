<template>
  <section class="pf-card">
    <div class="pf-head">
      <div>
        <h3>Trường tùy chỉnh của dự án</h3>
        <div class="faint">Các trường này hiện thêm trong biểu mẫu Giao việc / Sửa việc và bộ lọc dự án.</div>
      </div>
      <BaseButton variant="primary" size="sm" @click="openForm(null)">
        <AppIcon name="plus" :size="14" />
        <span>Thêm trường</span>
      </BaseButton>
    </div>

    <StateView :state="viewState" :message="errorMsg" icon="sliders" title="Chưa có trường tùy chỉnh nào" @retry="load">
      <div class="pf-list">
        <div v-for="(f, idx) in fields" :key="f.id" class="pf-row">
          <div class="pf-info">
            <div class="pf-name">
              <b>{{ f.name }}</b>
              <StatusChip tone="info">{{ typeLabel(f.type) }}</StatusChip>
              <StatusChip v-if="f.required" tone="danger">Bắt buộc</StatusChip>
              <StatusChip v-if="f.show_in_list" tone="done">Hiện cột</StatusChip>
              <StatusChip v-if="f.cond_field_id" tone="review">Có điều kiện</StatusChip>
            </div>
            <div v-if="f.help" class="faint">{{ f.help }}</div>
            <div v-if="condSummary(f)" class="faint">Điều kiện: {{ condSummary(f) }}</div>
          </div>
          <div class="pf-acts">
            <BaseButton variant="ghost" size="sm" aria-label="Di chuyển lên" :disabled="idx === 0" @click="move(idx, -1)">
              <AppIcon name="arrowUp" :size="14" />
            </BaseButton>
            <BaseButton variant="ghost" size="sm" aria-label="Di chuyển xuống" :disabled="idx === fields.length - 1" @click="move(idx, 1)">
              <AppIcon name="arrowDown" :size="14" />
            </BaseButton>
            <BaseButton variant="secondary" size="sm" @click="openForm(f)">Sửa</BaseButton>
            <BaseButton variant="ghost" size="sm" @click="delField = f">Xóa</BaseButton>
          </div>
        </div>
      </div>
    </StateView>

    <BaseModal :open="formOpen" :title="editing ? 'Sửa trường tùy chỉnh' : 'Thêm trường tùy chỉnh'" width="540px" @close="formOpen = false">
      <div class="field-group">
        <label for="pf-name">Tên trường *</label>
        <NInput id="pf-name" v-model:value="form.name" placeholder="VD: Gói thầu, Số hợp đồng..." />
      </div>
      <div class="field-row">
        <div class="field-group">
          <label for="pf-type">Kiểu dữ liệu</label>
          <NSelect id="pf-type" v-model:value="form.type" :options="FIELD_TYPES" />
        </div>
        <div class="field-group">
          <label for="pf-help">Gợi ý nhập</label>
          <NInput id="pf-help" v-model:value="form.help" placeholder="Không bắt buộc" />
        </div>
      </div>
      <div v-if="['select', 'multiselect'].includes(form.type)" class="field-group">
        <label for="pf-opts">Danh sách lựa chọn (mỗi dòng một mục) *</label>
        <NInput id="pf-opts" v-model:value="form.options_text" type="textarea" :rows="4" placeholder="Lựa chọn 1&#10;Lựa chọn 2" />
      </div>
      <div v-if="form.type !== 'heading'" class="pf-checks">
        <NCheckbox v-if="form.type !== 'checkbox'" v-model:checked="form.required">Bắt buộc nhập</NCheckbox>
        <NCheckbox v-model:checked="form.show_in_list">Hiện thành cột trên danh sách công việc dự án</NCheckbox>
      </div>
      <div class="field-group" style="margin-top: 12px">
        <label for="pf-cond">Chỉ hiện khi trường</label>
        <NSelect
          id="pf-cond"
          v-model:value="form.cond_field_id"
          :options="condFieldOpts"
          clearable
          placeholder="— Luôn hiển thị —"
          @update:value="onCondFieldChange"
        />
      </div>
      <div v-if="form.cond_field_id" class="field-group" style="margin-bottom: 0">
        <label>Khi trường nguồn mang một trong các giá trị</label>
        <NCheckboxGroup v-model:value="form.cond_values">
          <div class="pf-cond-vals">
            <NCheckbox v-for="o in condValueOpts" :key="o.value" :value="o.value" :label="o.label" />
          </div>
        </NCheckboxGroup>
      </div>
      <template #footer>
        <BaseButton variant="ghost" :disabled="saving" @click="formOpen = false">Hủy</BaseButton>
        <BaseButton variant="primary" :loading="saving" @click="save">{{ editing ? 'Lưu' : 'Thêm trường' }}</BaseButton>
      </template>
    </BaseModal>

    <ConfirmModal
      :open="!!delField"
      title="Xóa trường tùy chỉnh"
      :message="delField ? `Xóa trường “${delField.name}”? Giá trị đã nhập sẽ không còn hiển thị.` : ''"
      ok-text="Xóa"
      danger
      @close="delField = null"
      @confirm="confirmDelete"
    />
  </section>
</template>

<script setup>
import { computed, reactive, ref, watch } from 'vue';
import { NCheckbox, NCheckboxGroup, NInput, NSelect } from 'naive-ui';
import { tasksApi } from '@/api/tasks';
import { useToastStore } from '@/stores/toast';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import StateView from '@/components/shared/StateView.vue';
import ConfirmModal from '@/components/shared/ConfirmModal.vue';

const props = defineProps({ projectId: { type: [Number, String], required: true } });
const emit = defineEmits(['changed']);
const toast = useToastStore();

const FIELD_TYPES = [
  { value: 'text', label: 'Văn bản ngắn' },
  { value: 'textarea', label: 'Đoạn văn' },
  { value: 'int', label: 'Số nguyên' },
  { value: 'decimal', label: 'Số thập phân' },
  { value: 'money', label: 'Số tiền' },
  { value: 'date', label: 'Ngày' },
  { value: 'datetime', label: 'Ngày giờ' },
  { value: 'select', label: 'Chọn một' },
  { value: 'multiselect', label: 'Chọn nhiều' },
  { value: 'checkbox', label: 'Hộp kiểm (Có/Không)' },
  { value: 'user', label: 'Người dùng' },
  { value: 'file', label: 'Tệp đính kèm' },
  { value: 'heading', label: 'Tiêu đề nhóm' }
];

const fields = ref([]);
const loading = ref(true);
const errorMsg = ref('');
const formOpen = ref(false);
const editing = ref(null);
const saving = ref(false);
const delField = ref(null);

const form = reactive({
  name: '',
  type: 'text',
  help: '',
  options_text: '',
  required: false,
  show_in_list: false,
  cond_field_id: null,
  cond_values: []
});

const typeLabel = (t) => FIELD_TYPES.find((x) => x.value === t)?.label || t;
const viewState = computed(() => (loading.value ? 'loading' : errorMsg.value ? 'error' : !fields.value.length ? 'empty' : 'ready'));

const condFieldOpts = computed(() =>
  fields.value
    .filter((f) => (!editing.value || f.id !== editing.value.id) && ['select', 'multiselect', 'checkbox'].includes(f.type))
    .map((f) => ({ value: f.id, label: f.name }))
);

const condValueOpts = computed(() => {
  const pf = fields.value.find((f) => f.id === form.cond_field_id);
  if (!pf) return [];
  if (pf.type === 'checkbox') return [{ value: '1', label: 'Có' }, { value: '0', label: 'Không' }];
  return (pf.options || []).map((o) => ({ value: String(o), label: String(o) }));
});

function condSummary(f) {
  if (!f.cond_field_id) return '';
  const pf = fields.value.find((x) => x.id === f.cond_field_id);
  const vals = (f.cond_values || []).map((v) => (pf?.type === 'checkbox' ? (String(v) === '1' ? 'Có' : 'Không') : v)).join(', ');
  return `${pf?.name || `#${f.cond_field_id}`} ∈ [${vals}]`;
}

async function load() {
  loading.value = true;
  errorMsg.value = '';
  try {
    const r = await tasksApi.projectFields(props.projectId);
    fields.value = Array.isArray(r) ? r : [];
  } catch (e) {
    errorMsg.value = e.message || 'Không tải được trường tùy chỉnh.';
  } finally {
    loading.value = false;
  }
}

function openForm(f) {
  editing.value = f;
  if (f) {
    Object.assign(form, {
      name: f.name || '',
      type: f.type || 'text',
      help: f.help || '',
      options_text: (f.options || []).join('\n'),
      required: Boolean(f.required),
      show_in_list: Boolean(f.show_in_list),
      cond_field_id: f.cond_field_id || null,
      cond_values: (f.cond_values || []).map(String)
    });
  } else {
    Object.assign(form, {
      name: '',
      type: 'text',
      help: '',
      options_text: '',
      required: false,
      show_in_list: false,
      cond_field_id: null,
      cond_values: []
    });
  }
  formOpen.value = true;
}

function onCondFieldChange() {
  form.cond_values = [];
}

async function save() {
  if (!form.name.trim()) {
    toast.push('Vui lòng nhập tên trường.', 'warning');
    return;
  }
  const options = form.options_text.split('\n').map((s) => s.trim()).filter(Boolean);
  if (['select', 'multiselect'].includes(form.type) && !options.length) {
    toast.push('Vui lòng nhập ít nhất một lựa chọn.', 'warning');
    return;
  }
  const body = {
    name: form.name.trim(),
    type: form.type,
    help: form.help.trim(),
    required: !['heading', 'checkbox'].includes(form.type) && form.required ? 1 : 0,
    show_in_list: form.type !== 'heading' && form.show_in_list ? 1 : 0,
    options,
    cond_field_id: form.cond_field_id || null,
    cond_values: form.cond_field_id ? form.cond_values : []
  };
  saving.value = true;
  try {
    if (editing.value) await tasksApi.updateField(editing.value.id, body);
    else await tasksApi.addField(props.projectId, body);
    toast.push(editing.value ? 'Đã cập nhật trường.' : 'Đã thêm trường.', 'success');
    formOpen.value = false;
    await load();
    emit('changed');
  } catch (e) {
    toast.push(e.message || 'Không lưu được trường.', 'error');
  } finally {
    saving.value = false;
  }
}

async function confirmDelete() {
  if (!delField.value) return;
  const id = delField.value.id;
  delField.value = null;
  try {
    await tasksApi.deleteField(id);
    toast.push('Đã xóa trường.', 'success');
    await load();
    emit('changed');
  } catch (e) {
    toast.push(e.message || 'Không xóa được trường.', 'error');
  }
}

async function move(idx, delta) {
  const next = idx + delta;
  if (next < 0 || next >= fields.value.length) return;
  const ids = fields.value.map((f) => f.id);
  [ids[idx], ids[next]] = [ids[next], ids[idx]];
  try {
    await tasksApi.orderFields(props.projectId, ids);
    await load();
    emit('changed');
  } catch (e) {
    toast.push(e.message || 'Không đổi được thứ tự.', 'error');
  }
}

watch(() => props.projectId, load, { immediate: true });
</script>

<style scoped>
.pf-card { background: var(--surface); border: 1px solid var(--border); border-radius: var(--r-lg); padding: 16px 18px; margin-top: 16px; }
.pf-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; flex-wrap: wrap; margin-bottom: 12px; }
.pf-head h3 { margin: 0 0 2px; font-size: 15px; }
.pf-list { display: flex; flex-direction: column; gap: 8px; }
.pf-row { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; padding: 10px 12px; border-radius: var(--r-sm); background: var(--surface-2); border: 1px solid var(--border); }
.pf-info { min-width: 0; flex: 1; }
.pf-name { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; font-size: 13.5px; }
.pf-acts { display: flex; align-items: center; gap: 4px; flex-shrink: 0; }
.pf-checks { display: flex; flex-direction: column; gap: 8px; }
.pf-cond-vals { display: flex; flex-wrap: wrap; gap: 8px 14px; }
</style>
