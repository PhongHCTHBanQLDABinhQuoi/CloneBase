<template>
  <div>
    <template v-for="f in fields" :key="f.key">
      <div v-if="f.type === 'title'" class="wdf-title">{{ f.label }}</div>
      <div v-else class="field-group">
        <label>{{ f.label }}<span v-if="f.required" class="req"> *</span></label>

        <template v-if="f.type === 'formula'">
          <div class="wdf-formula">
            <b v-if="!isEmptyValue(formulas[f.key])" class="tabular">{{ valueText(f, formulas[f.key], dir) }}</b>
            <span v-else class="faint">Tự tính khi nhập đủ dữ liệu</span>
          </div>
          <div v-if="isMoney(f) && Number(formulas[f.key])" class="faint wdf-help">{{ moneyToWords(formulas[f.key]) }}</div>
        </template>
        <NInput v-else-if="f.type === 'textarea'" :value="modelValue[f.key] ?? ''" type="textarea" :autosize="{ minRows: 2, maxRows: 6 }" @update:value="set(f, $event)" />
        <RichTextEditor v-else-if="f.type === 'richtext'" :model-value="modelValue[f.key] || ''" @update:model-value="set(f, $event)" />
        <template v-else-if="isMoney(f)">
          <NInputNumber :value="modelValue[f.key] ?? null" :show-button="false" :min="0" :precision="0" :format="formatMoneyInput" :parse="parseMoneyInput" style="width: 100%" @update:value="set(f, $event)">
            <template #suffix>đ</template>
          </NInputNumber>
          <div v-if="Number(modelValue[f.key]) > 0" class="faint wdf-help">{{ moneyToWords(modelValue[f.key]) }}</div>
        </template>
        <NInputNumber v-else-if="['int', 'float', 'number'].includes(f.type)" :value="modelValue[f.key] ?? null" :show-button="false" :precision="f.type === 'int' ? 0 : undefined" style="width: 100%" @update:value="set(f, $event)" />
        <NDatePicker v-else-if="f.type === 'date'" :formatted-value="modelValue[f.key] || null" type="date" value-format="yyyy-MM-dd" format="dd/MM/yyyy" clearable style="width: 100%" @update:formatted-value="set(f, $event)" />
        <NDatePicker v-else-if="f.type === 'datetime'" :formatted-value="toFull(modelValue[f.key])" type="datetime" value-format="yyyy-MM-dd HH:mm:ss" format="dd/MM/yyyy HH:mm" clearable style="width: 100%" @update:formatted-value="set(f, $event)" />
        <NSelect v-else-if="f.type === 'select' || f.type === 'select_multi'" :value="modelValue[f.key] ?? (f.type === 'select' ? null : [])" :multiple="f.type === 'select_multi'" :options="(f.options || []).map((o) => ({ label: o, value: o }))" clearable filterable @update:value="set(f, $event)" />
        <NCheckbox v-else-if="f.type === 'checkbox'" :checked="!!modelValue[f.key]" @update:checked="set(f, $event)">Có</NCheckbox>
        <UserSelect v-else-if="f.type === 'user'" :model-value="modelValue[f.key]" @update:model-value="set(f, $event)" />
        <UserSelect v-else-if="f.type === 'users'" multiple :model-value="modelValue[f.key] || []" @update:model-value="set(f, $event)" />
        <WfTableInput v-else-if="f.type === 'table'" :field="f" :model-value="modelValue[f.key] || []" @update:model-value="set(f, $event)" />
        <NSelect v-else-if="f.type === 'table_ref'" :value="modelValue[f.key]?.id ?? null" :options="refOptions(f)" filterable remote clearable placeholder="Gõ để tìm trong bảng dữ liệu" @focus="searchRef(f, '')" @search="searchRef(f, $event)" @update:value="pickRef(f, $event)" />
        <div v-else-if="f.type === 'file'" class="wdf-files">
          <span v-for="id in modelValue[f.key] || []" :key="id" class="wdf-file">
            <a :href="`/api/files/${id}`">{{ names[id] || filesMeta[id]?.original_name || `Tệp #${id}` }}</a>
            <button type="button" aria-label="Bỏ tệp" @click="set(f, (modelValue[f.key] || []).filter((x) => x !== id))"><AppIcon name="x" :size="11" /></button>
          </span>
          <label class="wdf-up">
            <AppIcon name="upload" :size="13" />
            <span>{{ uploading === f.key ? 'Đang tải...' : 'Chọn tệp' }}</span>
            <input type="file" multiple hidden :disabled="!!uploading" @change="upload(f, $event)" />
          </label>
        </div>
        <NInput v-else :value="modelValue[f.key] ?? ''" :maxlength="1000" @update:value="set(f, $event)" />

        <div v-if="f.help" class="faint wdf-help">{{ f.help }}</div>
      </div>
    </template>
  </div>
</template>

<script setup>
import { computed, reactive, ref } from 'vue';
import { NCheckbox, NDatePicker, NInput, NInputNumber, NSelect } from 'naive-ui';
import { api } from '@/api/client';
import { workflowApi } from '@/api/workflow';
import { useDirectoryStore } from '@/stores/directory';
import { useToastStore } from '@/stores/toast';
import AppIcon from '@/components/ui/AppIcon.vue';
import UserSelect from '@/components/shared/UserSelect.vue';
import RichTextEditor from '@/components/shared/RichTextEditor.vue';
import WfTableInput from './WfTableInput.vue';
import { moneyToWords } from '@/utils/format';
import { computeFormulas } from './wfFormula';
import { formatMoneyInput, isEmptyValue, isMoney, parseMoneyInput, valueText } from './wfUtils';

const props = defineProps({
  fields: { type: Array, default: () => [] },
  modelValue: { type: Object, required: true },
  filesMeta: { type: Object, default: () => ({}) },
  /** Toàn bộ trường của quy trình (công thức có thể tham chiếu trường ngoài danh sách đang hiện). */
  allFields: { type: Array, default: null },
  /** Trường người dùng không được xem. */
  hidden: { type: Array, default: () => [] }
});
const formulas = computed(() => computeFormulas(props.allFields || props.fields, props.modelValue, props.hidden));
const emit = defineEmits(['update:modelValue']);
const dir = useDirectoryStore();
const toast = useToastStore();
const uploading = ref('');
const names = reactive({});
const refs = reactive({});

const set = (f, v) => emit('update:modelValue', { ...props.modelValue, [f.key]: v });
const toFull = (v) => (!v ? null : v.length === 10 ? `${v} 00:00:00` : v);

function refOptions(f) {
  const list = (refs[f.key] || []).map((x) => ({ label: x.label, value: x.id }));
  const cur = props.modelValue[f.key];
  if (cur?.id && !list.some((x) => x.value === cur.id)) list.unshift({ label: cur.label || `#${cur.id}`, value: cur.id });
  return list;
}
async function searchRef(f, q) {
  try {
    refs[f.key] = await workflowApi.tableOptions(f.table_id, q);
  } catch (e) {
    toast.push(e.message, 'danger');
  }
}
function pickRef(f, id) {
  const hit = (refs[f.key] || []).find((x) => x.id === id);
  set(f, id ? { id, label: hit?.label || props.modelValue[f.key]?.label || '' } : null);
}

async function upload(f, e) {
  const list = Array.from(e.target.files || []);
  e.target.value = '';
  if (!list.length) return;
  uploading.value = f.key;
  try {
    const res = await api.upload(list);
    const added = Array.isArray(res) ? res : [];
    for (const x of added) names[x.id] = x.original_name;
    set(f, [...(props.modelValue[f.key] || []), ...added.map((x) => x.id)]);
  } catch (err) {
    toast.push(err.message, 'danger');
  } finally {
    uploading.value = '';
  }
}
</script>

<style scoped>
.wdf-title { font-weight: 700; margin: 14px 0 8px; border-bottom: 1px solid var(--border); padding-bottom: 4px; }
.req { color: #be123c; }
.wdf-formula { padding: 4px 0; }
.wdf-help { font-size: 12px; margin-top: 3px; }
.wdf-files { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
.wdf-file { display: inline-flex; gap: 4px; align-items: center; border: 1px solid var(--border); border-radius: var(--r-sm); padding: 2px 8px; font-size: 12.5px; }
.wdf-file button { border: 0; background: none; cursor: pointer; color: var(--ink-faint); }
.wdf-up { display: inline-flex; gap: 5px; align-items: center; cursor: pointer; font-size: 12.5px; color: var(--accent); }
</style>
