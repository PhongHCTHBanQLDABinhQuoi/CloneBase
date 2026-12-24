<template>
  <div class="hc">
    <div class="hc-head">
      <h4 v-if="title">{{ title }} <span class="faint">({{ rows.length }})</span></h4>
      <div class="hc-tools">
        <slot name="tools" />
        <BaseButton v-if="canAdd" size="sm" variant="secondary" @click="edit(null)">
          <AppIcon name="plus" :size="14" /><span>Thêm</span>
        </BaseButton>
      </div>
    </div>

    <p v-if="!rows.length" class="faint">Chưa có dữ liệu.</p>
    <DataTable v-else :columns="columns" :rows="rows" :clickable="false" :scroll-x="scrollX">
      <template v-for="c in cols" :key="c.key" #[`cell-${c.key}`]="{ row }">
        {{ c.format ? c.format(row) : show(row[c.key], c.type) }}
      </template>
      <template #cell-_actions="{ row }">
        <div class="hc-acts">
          <slot name="row-actions" :row="row" />
          <BaseButton v-if="canEdit" size="sm" variant="ghost" title="Sửa" @click="edit(row)"><AppIcon name="edit" :size="14" /></BaseButton>
          <BaseButton v-if="canDelete" size="sm" variant="ghost" title="Xóa" @click="removing = row"><AppIcon name="trash" :size="14" /></BaseButton>
        </div>
      </template>
    </DataTable>

    <HrmFormModal
      :open="formOpen"
      :title="(current ? 'Sửa' : 'Thêm') + ' ' + itemLabel"
      :fields="formFields"
      :initial="current || {}"
      :saving="busy"
      @close="formOpen = false"
      @submit="save"
    />
    <ConfirmModal
      :open="!!removing"
      :title="'Xóa ' + itemLabel"
      message="Bạn chắc chắn muốn xóa mục này?"
      ok-text="Xóa"
      danger
      :loading="busy"
      @close="removing = null"
      @confirm="remove"
    />
  </div>
</template>

<script setup>
import { computed, ref } from 'vue';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import DataTable from '@/components/ui/DataTable.vue';
import ConfirmModal from '@/components/shared/ConfirmModal.vue';
import HrmFormModal from './HrmFormModal.vue';
import { createBody, diffBody, show, useAction } from './hrmShared';

const props = defineProps({
  title: { type: String, default: '' },
  itemLabel: { type: String, default: 'mục' },
  rows: { type: Array, default: () => [] },
  cols: { type: Array, required: true }, // [{ key, label, type?, format?, width? }]
  fields: { type: Array, default: () => [] },
  createFields: { type: Array, default: null },
  canAdd: { type: Boolean, default: false },
  canEdit: { type: Boolean, default: false },
  canDelete: { type: Boolean, default: false },
  create: { type: Function, default: null },
  update: { type: Function, default: null },
  destroy: { type: Function, default: null },
  okMessage: { type: [String, Function], default: 'Đã lưu.' },
  scrollX: { type: Number, default: 560 },
  hasRowActions: { type: Boolean, default: false }
});
const emit = defineEmits(['changed']);
const { busy, run } = useAction();

const formOpen = ref(false);
const current = ref(null);
const removing = ref(null);

const formFields = computed(() => (!current.value && props.createFields ? props.createFields : props.fields));
const columns = computed(() => {
  const list = props.cols.map((c) => ({ key: c.key, label: c.label, width: c.width, sortable: false }));
  if (props.canEdit || props.canDelete || props.hasRowActions) list.push({ key: '_actions', label: '', width: props.hasRowActions ? 190 : 100 });
  return list;
});

function edit(row) {
  current.value = row;
  formOpen.value = true;
}

async function save(model) {
  const row = current.value;
  const ok = await run(
    () => (row ? props.update(row, diffBody(initialOf(row), model)) : props.create(createBody(model))),
    props.okMessage
  );
  if (ok) {
    formOpen.value = false;
    emit('changed');
  }
}

/** Giá trị ban đầu chuẩn hóa giống form để so khác biệt. */
function initialOf(row) {
  return Object.fromEntries(formFields.value.map((fd) => {
    let v = row[fd.key] ?? fd.default ?? null;
    if (fd.type === 'number' && v !== null && v !== '') v = Number(v);
    if (fd.type === 'bool') v = Number(v) ? 1 : 0;
    if (fd.type === 'date' && v) v = String(v).slice(0, 10);
    if (['multiselect', 'files', 'users'].includes(fd.type) && v === null) v = [];
    return [fd.key, v];
  }));
}

async function remove() {
  const ok = await run(() => props.destroy(removing.value), props.okMessage);
  if (ok) {
    removing.value = null;
    emit('changed');
  }
}

defineExpose({ edit });
</script>

<style scoped>
.hc { display: flex; flex-direction: column; gap: 8px; min-width: 0; }
.hc-head { display: flex; justify-content: space-between; align-items: center; gap: 8px; flex-wrap: wrap; }
.hc-head h4 { font-size: 14px; }
.hc-tools, .hc-acts { display: flex; gap: 6px; align-items: center; flex-wrap: wrap; }
.hc-tools { margin-left: auto; }
.hc-acts { justify-content: flex-end; }
</style>
