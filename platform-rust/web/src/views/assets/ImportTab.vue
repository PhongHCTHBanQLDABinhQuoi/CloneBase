<template>
  <div class="info-banner help">
    <div>
      <b>Cột bắt buộc:</b> Tên tài sản, Loại tài sản.<br />
      <b>Cột tùy chọn:</b> Mã tài sản, Quy cách, Số seri, Nước sản xuất, Năm sản xuất, Ngày mua, Ngày đưa vào sử dụng, Nguyên giá, Nguồn hình thành, Số lượng, Đơn vị tính, Phòng sử dụng, Người sử dụng, Địa điểm, Tình trạng, Tỷ lệ hao mòn, Hao mòn lũy kế, Năm số dư hao mòn, Số chứng từ, Nhà cung cấp, Chu kỳ bảo dưỡng, Ghi chú.<br />
      Ngày ghi dạng <b>dd/mm/yyyy</b>. Trong Excel chọn <b>Lưu dạng → CSV UTF-8</b>.
    </div>
  </div>
  <div class="bar">
    <BaseButton variant="secondary" size="sm" :loading="busy" @click="run(() => assetsApi.importTemplate(false))">Tải tệp mẫu CSV</BaseButton>
    <BaseButton variant="ghost" size="sm" :loading="busy" @click="run(() => assetsApi.importTemplate(true))">Mẫu Excel</BaseButton>
    <label class="pick">Chọn tệp CSV (UTF-8)
      <input type="file" accept=".csv,.txt,text/csv" @change="pick" />
    </label>
  </div>
  <div class="bar">
    <NCheckbox v-model:checked="createLocations" @update:checked="result = null">Tự tạo địa điểm chưa có</NCheckbox>
    <NCheckbox v-model:checked="skipErrors">Bỏ qua dòng lỗi</NCheckbox>
    <BaseButton size="sm" variant="secondary" :disabled="!csv" :loading="busy" @click="check">Kiểm tra</BaseButton>
    <BaseButton size="sm" :disabled="!canImport" :loading="busy" @click="confirming = true">Nhập {{ result?.valid || 0 }} tài sản</BaseButton>
  </div>

  <template v-if="result">
    <p class="muted">
      {{ result.imported !== undefined ? `Đã nhập ${result.imported} tài sản. ` : '' }}Tổng {{ result.total }} dòng · hợp lệ {{ result.valid }} · lỗi {{ result.invalid }}
      <template v-if="result.unknown_columns?.length"> · cột không nhận diện: {{ result.unknown_columns.join(', ') }}</template>
      <template v-if="result.new_locations?.length"> · địa điểm sẽ tạo: {{ result.new_locations.join(', ') }}</template>
    </p>
    <template v-if="result.errors?.length">
      <h4>Dòng lỗi</h4>
      <AstTable :columns="errCols" :rows="result.errors" />
    </template>
    <h4>Xem trước (tối đa 30 dòng)</h4>
    <AstTable :columns="cols" :rows="result.preview || []" />
  </template>
  <ConfirmModal :open="confirming" title="Nhập tài sản" :message="`Nhập ${result?.valid || 0} tài sản?${result?.invalid ? ` (bỏ qua ${result.invalid} dòng lỗi)` : ''}`" ok-text="Nhập" :loading="busy" @close="confirming = false" @confirm="doImport" />
</template>

<script setup>
import { computed, ref } from 'vue';
import { NCheckbox } from 'naive-ui';
import BaseButton from '@/components/ui/BaseButton.vue';
import ConfirmModal from '@/components/shared/ConfirmModal.vue';
import AstTable from './AstTable.vue';
import { assetsApi } from '@/api/assets';
import { useAction } from './assetsShared';

const emit = defineEmits(['changed']);
const { busy, run, toast } = useAction();
const csv = ref('');
const result = ref(null);
const confirming = ref(false);
const createLocations = ref(false);
const skipErrors = ref(false);
const canImport = computed(() => result.value?.dry_run && result.value.valid > 0 && (!result.value.invalid || skipErrors.value));

const errCols = [{ key: 'line', label: 'Dòng' }, { key: 'name', label: 'Tên' }, { key: 'message', label: 'Lỗi' }];
const cols = [
  { key: 'line', label: 'Dòng' }, { key: 'code', label: 'Mã' }, { key: 'name', label: 'Tên' }, { key: 'category_name', label: 'Loại' },
  { key: 'original_cost', label: 'Nguyên giá', type: 'money', align: 'right' }, { key: 'department_name', label: 'Phòng' },
  { key: 'holder_name', label: 'Người sử dụng' }, { key: 'location_name', label: 'Địa điểm' }
];

async function pick(e) {
  const file = e.target.files?.[0];
  result.value = null;
  csv.value = '';
  if (!file) return;
  try {
    csv.value = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer());
  } catch {
    toast.push('Tệp không phải UTF-8 — trong Excel chọn "CSV UTF-8".', 'danger');
  }
}
const body = (dry) => ({ csv: csv.value, dry_run: dry, create_locations: createLocations.value, skip_errors: skipErrors.value });
async function check() {
  const res = await run(() => assetsApi.importCsv(body(true)));
  if (res) result.value = res;
}
async function doImport() {
  confirming.value = false;
  const res = await run(() => assetsApi.importCsv(body(false)), 'Đã nhập tài sản');
  if (!res) return;
  result.value = res;
  csv.value = '';
  emit('changed');
}
</script>

<style scoped>
.bar { display: flex; gap: 12px; align-items: center; flex-wrap: wrap; margin-bottom: 12px; }
.help { margin-bottom: 12px; line-height: 1.7; }
.pick { display: flex; gap: 8px; align-items: center; margin: 0; }
</style>
