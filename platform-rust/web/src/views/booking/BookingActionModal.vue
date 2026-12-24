<template>
  <!-- Nhận tài nguyên / trả / sửa nhật ký / đổi tài nguyên -->
  <BaseModal :open="!!mode" :title="title" width="520px" @close="onClose">
    <form id="bk-act-form" @submit.prevent="submit">
      <template v-if="mode === 'change'">
        <p class="faint bk-intro">Chỉ đổi sang tài nguyên cùng loại; hệ thống kiểm tra trùng lịch và quy định. Tài nguyên mới cần duyệt thì lượt đặt chờ duyệt lại.</p>
        <div class="field-group">
          <label>Tài nguyên mới *</label>
          <NSelect v-model:value="f.resource_id" filterable :loading="loadingList" :options="options" placeholder="Chọn tài nguyên cùng loại..." />
        </div>
        <div class="field-group">
          <label>Lý do đổi *</label>
          <NInput v-model:value="f.reason" type="textarea" :maxlength="2000" :rows="3" />
        </div>
      </template>

      <template v-else>
        <p v-if="isCar && mode !== 'editlog' && odometer !== null" class="faint bk-intro">Số km hiện tại của xe trên hệ thống: <b>{{ fmtNumber(odometer) }}</b></p>
        <div v-if="isCar" class="field-row">
          <div class="field-group">
            <label>{{ mode === 'pickup' ? 'Số km đồng hồ khi nhận *' : 'Số km đầu *' }}</label>
            <NInputNumber v-model:value="f.km_start" :min="0" :precision="0" style="width: 100%" />
          </div>
          <div v-if="mode !== 'pickup'" class="field-group">
            <label>Số km cuối *</label>
            <NInputNumber v-model:value="f.km_end" :min="0" :precision="0" style="width: 100%" />
          </div>
          <div v-else class="field-group">
            <label>Mức nhiên liệu khi nhận (%)</label>
            <NInputNumber v-model:value="f.fuel_start_pct" :min="0" :max="100" :precision="0" style="width: 100%" />
          </div>
        </div>
        <template v-if="isCar && mode !== 'pickup'">
          <div class="field-row">
            <div class="field-group">
              <label>Mức nhiên liệu khi trả (%)</label>
              <NInputNumber v-model:value="f.fuel_end_pct" :min="0" :max="100" :precision="0" style="width: 100%" />
            </div>
            <div class="field-group">
              <label>Số lít đổ thêm</label>
              <NInputNumber v-model:value="f.fuel_liters" :min="0" :max="10000" style="width: 100%" />
            </div>
          </div>
          <div class="field-group">
            <label>Chi phí nhiên liệu (đồng)</label>
            <NInputNumber v-model:value="f.fuel_cost" :min="0" :max="1000000000" :precision="0" style="width: 100%" />
          </div>
        </template>
        <div class="field-group">
          <label>{{ mode === 'pickup' ? 'Thời gian nhận' : 'Thời gian trả' }}</label>
          <NDatePicker v-model:formatted-value="f.at" type="datetime" clearable value-format="yyyy-MM-dd HH:mm:ss" format="dd/MM/yyyy HH:mm" style="width: 100%" />
        </div>
        <div class="field-group">
          <label>{{ mode === 'pickup' ? 'Ghi chú tình trạng khi nhận' : 'Ghi chú tình trạng khi trả' }}</label>
          <NInput v-model:value="f.note" type="textarea" :maxlength="2000" :rows="3" />
        </div>
      </template>
    </form>
    <template #footer>
      <BaseButton variant="ghost" :disabled="saving" @click="onClose">Đóng</BaseButton>
      <BaseButton type="submit" form="bk-act-form" :loading="saving">Xác nhận</BaseButton>
    </template>
  </BaseModal>
</template>

<script setup>
import { computed, reactive, ref, watch } from 'vue';
import { NDatePicker, NInput, NInputNumber, NSelect } from 'naive-ui';
import { bookingApi } from '@/api/booking';
import { useToastStore } from '@/stores/toast';
import { fmtNumber } from '@/utils/format';
import BaseModal from '@/components/ui/BaseModal.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import { localStamp, toPickerValue } from './bookingShared';

const props = defineProps({
  mode: { type: String, default: '' }, // '' | pickup | return | editlog | change
  booking: { type: Object, default: null }
});
const emit = defineEmits(['close', 'done']);
const toast = useToastStore();

const f = reactive({});
const saving = ref(false);
const loadingList = ref(false);
const options = ref([]);

const isCar = computed(() => props.booking?.resource_kind === 'vehicle');
const odometer = computed(() => props.booking?.resource?.odometer ?? null);
const title = computed(() => ({
  pickup: isCar.value ? 'Nhận xe' : 'Ghi nhận nhận tài nguyên',
  return: isCar.value ? 'Trả xe, ghi nhật ký xe' : 'Xác nhận đã trả',
  editlog: 'Sửa nhật ký',
  change: 'Đổi tài nguyên đã đặt'
})[props.mode] || '');

watch(() => props.mode, async (mode) => {
  const b = props.booking;
  if (!mode || !b) return;
  const edit = mode === 'editlog';
  Object.assign(f, {
    km_start: b.km_start ?? (edit ? null : odometer.value),
    km_end: edit ? b.km_end : null,
    fuel_start_pct: b.fuel_start_pct ?? null,
    fuel_end_pct: edit ? b.fuel_end_pct : null,
    fuel_liters: edit ? b.fuel_liters : null,
    fuel_cost: edit ? b.fuel_cost : null,
    at: edit ? toPickerValue(b.returned_at) : localStamp(),
    note: edit ? b.return_note || '' : '',
    resource_id: null,
    reason: ''
  });
  if (mode !== 'change') return;
  options.value = [];
  loadingList.value = true;
  try {
    const list = await bookingApi.resources({ kind: b.resource_kind });
    options.value = (list || []).filter((x) => x.id !== b.resource_id).map((x) => ({
      value: x.id,
      label: `${x.label || x.name}${x.seats ? `, ${x.seats} ${b.resource_kind === 'room' ? 'người' : 'chỗ'}` : ''}`
    }));
  } catch (e) {
    toast.push(e.message, 'danger');
  } finally {
    loadingList.value = false;
  }
});

function onClose() {
  if (!saving.value) emit('close');
}

async function submit() {
  const b = props.booking;
  const mode = props.mode;
  const fail = (m) => toast.push(m, 'danger');
  if (mode === 'change') {
    if (!f.resource_id) return fail('Chọn tài nguyên mới');
    if (!f.reason.trim()) return fail('Lý do đổi là bắt buộc');
  } else if (isCar.value) {
    if (f.km_start === null) return fail('Cần nhập số km đồng hồ');
    if (mode !== 'pickup') {
      if (f.km_end === null) return fail('Cần nhập số km cuối');
      if (f.km_end < f.km_start) return fail('Số km cuối phải lớn hơn hoặc bằng số km đầu');
    }
  }
  saving.value = true;
  try {
    if (mode === 'change') {
      const r = await bookingApi.changeResource(b.id, { resource_id: f.resource_id, reason: f.reason.trim() });
      toast.push(r.status === 'pending' ? 'Đã đổi tài nguyên, chờ duyệt lại' : 'Đã đổi tài nguyên', 'ok');
    } else if (mode === 'pickup') {
      const r = await bookingApi.pickup(b.id, {
        km_start: isCar.value ? f.km_start : null,
        fuel_start_pct: isCar.value ? f.fuel_start_pct : null,
        at: f.at,
        note: f.note.trim() || null
      });
      if (r.warning) toast.push(r.warning, 'warn', 6000);
      else toast.push('Đã ghi nhận', 'ok');
    } else {
      const body = { returned_at: f.at, note: f.note.trim() || null };
      if (isCar.value) {
        Object.assign(body, {
          km_start: f.km_start,
          km_end: f.km_end,
          fuel_end_pct: f.fuel_end_pct,
          fuel_liters: f.fuel_liters,
          fuel_cost: f.fuel_cost
        });
      }
      if (mode === 'editlog') await bookingApi.editLog(b.id, body);
      else await bookingApi.giveBack(b.id, body);
      toast.push(mode === 'editlog' ? 'Đã lưu nhật ký' : 'Đã ghi nhận trả', 'ok');
    }
    emit('done');
  } catch (e) {
    toast.push(e.message, 'danger', 6000);
  } finally {
    saving.value = false;
  }
}
</script>

<style scoped>
.bk-intro { margin: 0 0 12px; font-size: 12.5px; }
</style>
