<template>
  <SubNav v-model="kind" :tabs="KINDS" aria-label="Danh mục" />
  <div class="bar"><BaseButton size="sm" @click="edit({})"><AppIcon name="plus" :size="14" /><span>Thêm</span></BaseButton></div>
  <p v-if="kind === 'categories'" class="faint">Thời gian sử dụng, tỷ lệ hao mòn khởi tạo sẵn chỉ để tham khảo — cần rà theo Thông tư 23/2023/TT-BTC. Chỉ nhập số năm thì tỷ lệ tự tính = 100 / số năm.</p>
  <StateView :state="state" :message="error" @retry="load()">
    <AstTable :columns="def.cols" :rows="data || []">
      <template #cell-kind="{ row }">{{ meta.kind?.[row.kind] || row.kind }}</template>
      <template #cell-is_store="{ row }">{{ row.id === Number(meta.settings?.store_location_id) ? 'Kho mặc định' : row.is_store ? 'Kho' : '' }}</template>
      <template #cell-active="{ row }"><StatusChip :tone="row.active ? 'done' : 'cancelled'">{{ row.active ? 'Đang dùng' : 'Ngừng' }}</StatusChip></template>
      <template #cell-_actions="{ row }">
        <div class="acts">
          <BaseButton variant="ghost" size="sm" @click="edit(row)">Sửa</BaseButton>
          <BaseButton variant="danger" size="sm" @click="removing = row">Xóa</BaseButton>
        </div>
      </template>
    </AstTable>
  </StateView>

  <FieldsModal :open="!!editing" :title="`${editing?.id ? 'Sửa' : 'Thêm'} ${def.one}`" :fields="def.fields" :initial="editing" :loading="busy" @close="editing = null" @submit="save" />
  <ConfirmModal :open="!!removing" :title="`Xóa ${def.one}`" :message="removing ? `Xóa “${removing.name}”? Mục đang có tài sản chỉ có thể ngừng sử dụng.` : ''" ok-text="Xóa" danger :loading="busy" @close="removing = null" @confirm="remove" />
</template>

<script setup>
import { computed, ref, watch } from 'vue';
import SubNav from '@/components/ui/SubNav.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import AppIcon from '@/components/ui/AppIcon.vue';
import StateView from '@/components/shared/StateView.vue';
import ConfirmModal from '@/components/shared/ConfirmModal.vue';
import AstTable from './AstTable.vue';
import FieldsModal from './FieldsModal.vue';
import { assetsApi } from '@/api/assets';
import { opts, useAction, useLoader } from './assetsShared';

const props = defineProps({ meta: { type: Object, required: true } });
const emit = defineEmits(['changed']);
const { busy, run } = useAction();
const kind = ref('categories');
const editing = ref(null);
const removing = ref(null);
const { data, state, error, load } = useLoader(() => assetsApi.catalog(kind.value));
watch(kind, () => load(), { immediate: true });

const KINDS = [{ key: 'categories', label: 'Loại tài sản' }, { key: 'locations', label: 'Địa điểm' }, { key: 'sources', label: 'Nguồn hình thành' }];
const tail = [{ key: 'asset_count', label: 'Số TS', align: 'right' }, { key: 'active', label: 'Trạng thái' }, { key: '_actions', label: '' }];
const common = [{ name: 'sort_order', label: 'Thứ tự', type: 'number' }, { name: 'active', label: 'Đang dùng', type: 'bool' }];

const def = computed(() => ({
  categories: {
    one: 'loại tài sản',
    cols: [{ key: 'code', label: 'Mã' }, { key: 'name', label: 'Tên' }, { key: 'kind', label: 'Phân loại' }, { key: 'depreciation_rate', label: '%/năm', align: 'right' }, { key: 'useful_life_years', label: 'Số năm SD', align: 'right' }, { key: 'maintenance_months', label: 'Bảo dưỡng (tháng)', align: 'right' }, { key: 'code_prefix', label: 'Tiền tố mã' }, ...tail],
    fields: [
      { name: 'code', label: 'Mã loại', required: true, max: 20 }, { name: 'name', label: 'Tên loại', required: true, max: 200 },
      { name: 'kind', label: 'Phân loại', type: 'select', options: opts(props.meta.kind), required: true }, { name: 'code_prefix', label: 'Tiền tố mã', max: 20 },
      { name: 'useful_life_years', label: 'Thời gian sử dụng (năm)', type: 'number', maxValue: 200 }, { name: 'depreciation_rate', label: 'Tỷ lệ hao mòn (%)', type: 'number', maxValue: 100 },
      { name: 'maintenance_months', label: 'Chu kỳ bảo dưỡng (tháng)', type: 'number', maxValue: 120 }, { name: 'unit', label: 'Đơn vị tính', max: 30 },
      ...common, { name: 'description', label: 'Mô tả', type: 'textarea', max: 2000 }
    ]
  },
  locations: {
    one: 'địa điểm',
    cols: [{ key: 'code', label: 'Mã' }, { key: 'name', label: 'Tên' }, { key: 'department_name', label: 'Phòng' }, { key: 'is_store', label: 'Kho' }, ...tail],
    fields: [
      { name: 'name', label: 'Tên địa điểm', required: true, max: 200 }, { name: 'code', label: 'Mã', max: 30 },
      { name: 'department_id', label: 'Phòng', type: 'dept' }, { name: 'is_store', label: 'Là kho', type: 'bool' },
      ...common, { name: 'description', label: 'Mô tả', type: 'textarea', max: 1000 }
    ]
  },
  sources: {
    one: 'nguồn hình thành',
    cols: [{ key: 'code', label: 'Mã' }, { key: 'name', label: 'Tên' }, ...tail],
    fields: [
      { name: 'code', label: 'Mã nguồn', required: true, max: 20 }, { name: 'name', label: 'Tên nguồn', required: true, max: 200 },
      ...common, { name: 'description', label: 'Mô tả', type: 'textarea', max: 1000 }
    ]
  }
})[kind.value]);

function edit(row) {
  editing.value = row.id ? row : { active: 1, kind: 'fixed' };
}
async function save(body) {
  const id = editing.value.id;
  const payload = Object.fromEntries(Object.entries(body).filter(([k, v]) => v !== null || (id && k !== 'sort_order')));
  if (await run(() => (id ? assetsApi.catalogUpdate(kind.value, id, payload) : assetsApi.catalogCreate(kind.value, payload)), 'Đã lưu')) {
    editing.value = null;
    load(true);
    emit('changed');
  }
}
async function remove() {
  if (await run(() => assetsApi.catalogRemove(kind.value, removing.value.id), 'Đã xóa')) {
    removing.value = null;
    load(true);
    emit('changed');
  }
}
</script>

<style scoped>
.bar { display: flex; justify-content: flex-end; margin-bottom: 10px; }
.acts { display: flex; gap: 6px; justify-content: flex-end; }
</style>
