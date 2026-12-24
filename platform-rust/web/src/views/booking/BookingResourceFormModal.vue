<template>
  <BaseModal :open="open" :title="title" width="640px" @close="onClose">
    <form id="bk-res-form" @submit.prevent="submit">
      <div class="field-group">
        <label>{{ isCar ? 'Tên xe' : 'Tên thiết bị' }} *</label>
        <NInput v-model:value="f.name" :maxlength="200" />
      </div>
      <div class="field-row">
        <div class="field-group"><label>Mã nội bộ</label><NInput v-model:value="f.code" :maxlength="40" /></div>
        <div v-if="isCar" class="field-group"><label>Biển số</label><NInput v-model:value="f.plate_no" :maxlength="20" /></div>
        <div v-else class="field-group"><label>Loại thiết bị</label><NSelect v-model:value="f.category" clearable :options="categories.map((c) => ({ value: c, label: c }))" /></div>
      </div>
      <template v-if="isCar">
        <div class="field-row">
          <div class="field-group"><label>Số chỗ ngồi</label><NInputNumber v-model:value="f.seats" :min="1" :max="100" :precision="0" style="width: 100%" /></div>
          <div class="field-group"><label>Số km hiện tại</label><NInputNumber v-model:value="f.odometer" :min="0" :max="9999999" :precision="0" style="width: 100%" /></div>
        </div>
        <div class="field-row">
          <div class="field-group"><label>Lái xe</label><UserSelect v-model="f.driver_id" /></div>
          <div class="field-group"><label>Lái xe (ngoài danh sách tài khoản)</label><NInput v-model:value="f.driver_name" :maxlength="120" /></div>
        </div>
      </template>
      <div class="field-row">
        <div class="field-group"><label>{{ isCar ? 'Nơi đỗ xe' : 'Nơi để, người giữ' }}</label><NInput v-model:value="f.location" :maxlength="200" /></div>
        <div class="field-group"><label>Mã tài sản (sổ tài sản)</label><NInput v-model:value="f.asset_code" :maxlength="60" /></div>
      </div>
      <div class="field-group">
        <label>Người quản lý, duyệt riêng</label>
        <UserSelect v-model="f.manager_id" placeholder="Để trống: người có quyền quản lý tài nguyên duyệt" />
      </div>
      <div class="field-group"><label>Mô tả</label><NInput v-model:value="f.description" type="textarea" :maxlength="2000" :rows="2" /></div>
      <div class="bk-checks">
        <NCheckbox v-model:checked="f.require_approval">Lượt đặt cần người quản lý duyệt</NCheckbox>
        <NCheckbox v-model:checked="f.active">Đang sử dụng (bỏ chọn để tạm ngừng cho đặt)</NCheckbox>
      </div>
    </form>
    <template #footer>
      <BaseButton variant="ghost" :disabled="saving" @click="onClose">Hủy</BaseButton>
      <BaseButton type="submit" form="bk-res-form" :loading="saving">Lưu</BaseButton>
    </template>
  </BaseModal>
</template>

<script setup>
import { computed, reactive, ref, watch } from 'vue';
import { NCheckbox, NInput, NInputNumber, NSelect } from 'naive-ui';
import { bookingApi } from '@/api/booking';
import { useToastStore } from '@/stores/toast';
import BaseModal from '@/components/ui/BaseModal.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import UserSelect from '@/components/shared/UserSelect.vue';

const props = defineProps({
  open: { type: Boolean, default: false },
  kind: { type: String, default: 'vehicle' },
  resource: { type: Object, default: null },
  categories: { type: Array, default: () => [] }
});
const emit = defineEmits(['close', 'saved']);
const toast = useToastStore();

const f = reactive({});
const saving = ref(false);
const isCar = computed(() => props.kind === 'vehicle');
const title = computed(() => (props.resource ? `Sửa ${props.resource.name}` : isCar.value ? 'Thêm xe công' : 'Thêm thiết bị'));

const TEXT = ['name', 'code', 'plate_no', 'driver_name', 'category', 'location', 'description', 'asset_code'];
const NUMS = ['seats', 'odometer', 'driver_id', 'manager_id'];

watch(() => props.open, (v) => {
  if (!v) return;
  const r = props.resource || {};
  for (const k of TEXT) f[k] = r[k] || (k === 'category' ? null : '');
  for (const k of NUMS) f[k] = r[k] ?? null;
  f.require_approval = props.resource ? !!r.require_approval : true;
  f.active = props.resource ? !!r.active : true;
}, { immediate: true });

function onClose() {
  if (!saving.value) emit('close');
}

async function submit() {
  if (!f.name.trim()) return toast.push('Tên tài nguyên là bắt buộc', 'danger');
  const keys = isCar.value
    ? ['name', 'code', 'plate_no', 'driver_name', 'location', 'description', 'asset_code']
    : ['name', 'code', 'category', 'location', 'description', 'asset_code'];
  const body = { kind: props.kind, require_approval: f.require_approval ? 1 : 0, active: f.active ? 1 : 0, manager_id: f.manager_id };
  for (const k of keys) body[k] = (f[k] || '').trim() || null;
  if (isCar.value) Object.assign(body, { seats: f.seats, odometer: f.odometer, driver_id: f.driver_id });
  saving.value = true;
  try {
    if (props.resource) await bookingApi.updateResource(props.resource.id, body);
    else await bookingApi.createResource(body);
    toast.push('Đã lưu tài nguyên', 'ok');
    emit('saved');
  } catch (e) {
    toast.push(e.message, 'danger', 6000);
  } finally {
    saving.value = false;
  }
}
</script>

<style scoped>
.bk-checks { display: flex; flex-direction: column; gap: 8px; }
</style>
