<template>
  <BaseModal :open="open" :title="column ? `Sửa cột “${column.name}”` : 'Thêm cột'" width="620px" @close="emit('close')">
    <div class="field-group">
      <label>Tên cột *</label>
      <NInput v-model:value="form.name" :maxlength="100" />
    </div>
    <div class="field-group">
      <label>Kiểu cột</label>
      <NSelect :value="form.type" :options="typeOptions" :disabled="column?.is_primary" @update:value="setType" />
    </div>

    <div v-if="['number', 'currency', 'formula'].includes(form.type)" class="field-group">
      <label>Số chữ số thập phân (0–6)</label>
      <NInputNumber v-model:value="form.decimals" :min="0" :max="6" :precision="0" />
    </div>
    <div v-if="form.type === 'currency'" class="field-group">
      <label>Đơn vị tiền</label>
      <NInput v-model:value="form.unit" :maxlength="20" />
    </div>
    <div v-if="form.type === 'date'" class="field-group"><NCheckbox v-model:checked="form.with_time">Có giờ phút</NCheckbox></div>
    <div v-if="form.type === 'user' || form.type === 'link'" class="field-group"><NCheckbox v-model:checked="form.multi">Chọn được nhiều</NCheckbox></div>
    <div v-if="form.type === 'file'" class="field-group">
      <label>Số tệp tối đa mỗi ô</label>
      <NInputNumber v-model:value="form.max_files" :min="1" :max="limits.files || 10" :precision="0" />
    </div>

    <div v-if="form.type === 'select' || form.type === 'multiselect'" class="field-group">
      <label>Lựa chọn</label>
      <div v-for="(c, i) in form.choices" :key="i" class="choice">
        <NInput v-model:value="c.label" :maxlength="120" />
        <NSelect v-model:value="c.color" :options="colors.map((x) => ({ value: x, label: x }))" :render-label="renderColor" style="width: 130px" />
        <BaseButton variant="ghost" size="sm" aria-label="Xóa lựa chọn" @click="form.choices.splice(i, 1)"><AppIcon name="x" :size="13" /></BaseButton>
      </div>
      <BaseButton variant="secondary" size="sm" :disabled="form.choices.length >= (limits.choices || 100)" @click="addChoice">Thêm lựa chọn</BaseButton>
      <small v-if="column && column.type !== 'select' && column.type !== 'multiselect'" class="faint block">Để trống để lấy lựa chọn từ dữ liệu hiện có.</small>
    </div>

    <template v-if="form.type === 'formula'">
      <div class="field-group">
        <label>Công thức (tham chiếu cột bằng {Tên cột}; hàm SUM, AVG, MIN, MAX, ROUND, ABS, CEIL, FLOOR, IF, AND, OR, NOT)</label>
        <NInput v-model:value="form.formula" type="textarea" :autosize="{ minRows: 2, maxRows: 5 }" @update:value="check = null" />
        <div class="chips">
          <button v-for="c in formulaCols" :key="c.id" type="button" @click="form.formula += `{${c.name}}`; check = null">{{ c.name }}</button>
        </div>
        <BaseButton variant="secondary" size="sm" :loading="checking" @click="checkFormula">Kiểm tra công thức</BaseButton>
        <div v-if="check" :class="check.ok ? 'ok' : 'err'">{{ check.ok ? `Hợp lệ. Thử trên bản ghi mới nhất: ${check.sample ?? '(trống)'}` : check.error }}</div>
      </div>
    </template>

    <template v-if="form.type === 'link'">
      <div class="field-group">
        <label>Bảng liên kết *</label>
        <NSelect :value="form.table_id" :options="linkTables" :disabled="column?.type === 'link'" filterable @update:value="setLinkTable" />
      </div>
      <div class="field-group">
        <label>Cột tra cứu kèm theo (tối đa 5)</label>
        <NSelect :value="form.lookup_cols" :options="lookupOptions" multiple @update:value="(v) => (form.lookup_cols = v.slice(0, 5))" />
      </div>
    </template>

    <div class="field-group">
      <label>Mô tả</label>
      <NInput v-model:value="form.description" :maxlength="500" />
    </div>
    <div class="field-group">
      <label>Độ rộng cột trên lưới (60–800, để trống = mặc định)</label>
      <NInputNumber v-model:value="form.width" :min="60" :max="800" :precision="0" clearable />
    </div>
    <div class="checks">
      <NCheckbox v-if="!column?.is_primary && form.type !== 'formula' && form.type !== 'checkbox'" v-model:checked="form.required">Bắt buộc nhập</NCheckbox>
      <NCheckbox v-if="!column?.is_primary" v-model:checked="form.hidden">Ẩn mặc định</NCheckbox>
    </div>

    <template #footer>
      <BaseButton variant="ghost" @click="emit('close')">Hủy</BaseButton>
      <BaseButton :loading="saving" :disabled="!form.name.trim()" @click="save">Lưu</BaseButton>
    </template>
  </BaseModal>
</template>

<script setup>
import { computed, h, reactive, ref, watch } from 'vue';
import { NCheckbox, NInput, NInputNumber, NSelect } from 'naive-ui';
import { tablesApi } from '@/api/tables';
import { useToastStore } from '@/stores/toast';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import { COLOR_HEX, CONVERTIBLE } from './helpers';

const props = defineProps({
  open: { type: Boolean, default: false },
  table: { type: Object, required: true },
  column: { type: Object, default: null },
  meta: { type: Object, required: true }
});
const emit = defineEmits(['close', 'saved']);
const toast = useToastStore();

const form = reactive({});
const saving = ref(false);
const checking = ref(false);
const check = ref(null);
const linkTables = ref([]);
const linkCols = ref([]);

const limits = computed(() => props.meta.limits || {});
const colors = computed(() => props.meta.colors || Object.keys(COLOR_HEX));
const typeOptions = computed(() => {
  const all = Object.entries(props.meta.types || {}).map(([value, label]) => ({ value, label }));
  const cur = props.column?.type;
  if (!cur) return all;
  return all.filter((o) => o.value === cur || (CONVERTIBLE.includes(cur) && CONVERTIBLE.includes(o.value)));
});
const formulaCols = computed(() => props.table.columns.filter((c) => c.id !== props.column?.id && ['number', 'currency', 'formula', 'checkbox', 'date'].includes(c.type)));
const lookupOptions = computed(() => linkCols.value.filter((c) => !c.is_primary && c.type !== 'link' && c.type !== 'file').map((c) => ({ value: c.id, label: c.name })));
const renderColor = (o) => h('span', { style: { color: COLOR_HEX[o.value] } }, `● ${o.value}`);

function addChoice() {
  form.choices.push({ label: '', color: colors.value[form.choices.length % colors.value.length] });
}
function setType(t) {
  form.type = t;
  if (t === 'number') form.decimals = 2;
  if (t === 'currency') form.decimals = 0;
  if (t === 'link') loadLinkTables();
}
async function loadLinkTables() {
  try {
    linkTables.value = (await tablesApi.list()).map((t) => ({ value: t.id, label: t.name }));
  } catch (e) {
    toast.push(e.message, 'danger');
  }
}
async function loadLinkCols(id) {
  linkCols.value = [];
  if (!id) return;
  try {
    linkCols.value = (await tablesApi.get(id)).columns || [];
  } catch (e) {
    toast.push(e.message, 'danger');
  }
}
function setLinkTable(id) {
  form.table_id = id;
  form.lookup_cols = [];
  loadLinkCols(id);
}
async function checkFormula() {
  checking.value = true;
  try {
    check.value = await tablesApi.checkFormula(props.table.id, { formula: form.formula, col_id: props.column?.id });
  } catch (e) {
    toast.push(e.message, 'danger');
  } finally {
    checking.value = false;
  }
}

watch(() => props.open, (open) => {
  if (!open) return;
  const c = props.column;
  const o = c?.options || {};
  Object.assign(form, {
    name: c?.name || '',
    type: c?.type || 'text',
    required: !!c?.required,
    hidden: !!c?.hidden,
    description: c?.description || '',
    width: c?.width ?? null,
    decimals: o.decimals ?? (c?.type === 'currency' ? 0 : 2),
    unit: o.unit || 'đồng',
    with_time: !!o.with_time,
    multi: c ? !!o.multi : false,
    max_files: o.max_files ?? 5,
    choices: (o.choices || []).map((x) => ({ label: x.label, color: x.color, old: x.label })),
    formula: o.formula || '',
    table_id: o.table_id ?? null,
    lookup_cols: [...(o.lookup_cols || [])]
  });
  check.value = null;
  linkCols.value = [];
  if (form.type === 'link') {
    loadLinkTables();
    loadLinkCols(form.table_id);
  }
});

function options() {
  switch (form.type) {
    case 'number': return { decimals: form.decimals ?? 2 };
    case 'currency': return { decimals: form.decimals ?? 0, unit: form.unit };
    case 'date': return { with_time: form.with_time };
    case 'select':
    case 'multiselect': return { choices: form.choices.filter((c) => c.label.trim()) };
    case 'user': return { multi: form.multi };
    case 'file': return { max_files: form.max_files ?? 5 };
    case 'formula': return { formula: form.formula, decimals: form.decimals ?? 2 };
    case 'link': return { table_id: form.table_id, multi: form.multi, lookup_cols: form.lookup_cols };
    default: return {};
  }
}
async function save() {
  saving.value = true;
  try {
    const body = { name: form.name.trim(), type: form.type, required: form.required, hidden: form.hidden, description: form.description, width: form.width, options: options() };
    if (props.column) await tablesApi.updateColumn(props.table.id, props.column.id, body);
    else await tablesApi.createColumn(props.table.id, body);
    toast.push('Đã lưu cột', 'ok');
    emit('saved');
  } catch (e) {
    toast.push(e.message, 'danger');
  } finally {
    saving.value = false;
  }
}
</script>

<style scoped>
.choice { display: flex; gap: 8px; margin-bottom: 6px; }
.chips { display: flex; flex-wrap: wrap; gap: 6px; margin: 6px 0; }
.chips button { border: 1px solid var(--border); background: var(--surface); color: var(--ink-soft); border-radius: var(--r-pill); padding: 2px 10px; font-size: 12px; cursor: pointer; }
.checks { display: flex; gap: 16px; }
.block { display: block; margin-top: 4px; }
.ok { color: #16a34a; margin-top: 6px; }
.err { color: #dc2626; margin-top: 6px; }
</style>
