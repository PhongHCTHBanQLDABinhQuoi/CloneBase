<template>
  <StateView :state="state" :message="error" @retry="load()">
    <dl v-if="data" class="kv">
      <template v-for="f in fields" :key="f.name"><dt>{{ f.label }}</dt><dd>{{ show(f) }}<div v-if="f.hint" class="faint">{{ f.hint }}</div></dd></template>
    </dl>
    <BaseButton v-if="meta.perm?.manage" size="sm" @click="open = true">Sửa cấu hình</BaseButton>
  </StateView>
  <section class="cf-sec">
    <div class="cf-head">
      <h3>Trường tùy biến tài sản ({{ customFields.length }})</h3>
      <BaseButton v-if="meta.perm?.manage" variant="secondary" size="sm" @click="openFieldModal(null)">
        Thêm trường
      </BaseButton>
    </div>
    <p class="faint" style="margin: 0 0 10px">Thêm các trường dữ liệu riêng ngoài 27 trường cố định của tài sản (hiển thị trong chi tiết tài sản).</p>
    <div v-if="!customFields.length" class="faint">Chưa có trường tùy biến nào.</div>
    <ul v-else class="cf-list">
      <li v-for="f in customFields" :key="f.id" class="cf-row">
        <div>
          <b>{{ f.label }}</b>
          <span class="faint"> · {{ CF_TYPES[f.type] || f.type }}<template v-if="f.required"> · Bắt buộc</template><template v-if="f.sort_order"> · TT {{ f.sort_order }}</template></span>
          <div v-if="f.type === 'select' && f.options?.length" class="faint" style="font-size: 12px">Lựa chọn: {{ f.options.join(', ') }}</div>
        </div>
        <div v-if="meta.perm?.manage" class="cf-acts">
          <BaseButton variant="ghost" size="sm" @click="openFieldModal(f)">Sửa</BaseButton>
          <BaseButton variant="ghost" size="sm" @click="confirmDeleteField = f">Xóa</BaseButton>
        </div>
      </li>
    </ul>
  </section>

  <section class="info-banner perms">
    <div>
      <b>Ai được làm gì</b>
      <ul>
        <li>Quản lý tài sản (ghi tăng, cấp phát, thu hồi, thanh lý, kiểm kê): gán vai trò <b>Quản lý tài sản công</b> tại Quản trị hệ thống → Tài khoản.</li>
        <li>Lãnh đạo có quyền xem toàn bộ sẽ thấy tất cả tài sản; trưởng, phó phòng thấy tài sản của phòng mình.</li>
        <li>Phòng Kế hoạch - Tài chính tham gia qua tổ kiểm kê.</li>
      </ul>
    </div>
  </section>
  <FieldsModal :open="open" title="Cấu hình tài sản" :fields="fields" :initial="initial" :loading="busy" @close="open = false" @submit="save" />
  <BaseModal :open="cfModal.open" :title="cfModal.id ? 'Sửa trường tùy biến' : 'Thêm trường tùy biến'" width="500px" @close="cfModal.open = false">
    <div class="field-group">
      <label>Tên trường *</label>
      <NInput v-model:value="cfModal.label" maxlength="100" placeholder="VD: Số hợp đồng bảo hiểm" />
    </div>
    <div class="field-row">
      <div class="field-group">
        <label>Kiểu dữ liệu</label>
        <NSelect v-model:value="cfModal.type" :options="CF_TYPE_OPTS" />
      </div>
      <div class="field-group">
        <label>Thứ tự hiển thị</label>
        <NInputNumber v-model:value="cfModal.sort_order" :min="0" :max="9999" :precision="0" style="width: 100%" />
      </div>
    </div>
    <div v-if="cfModal.type === 'select'" class="field-group">
      <label>Danh sách lựa chọn (mỗi mục cách nhau bằng dấu phẩy) *</label>
      <NInput v-model:value="cfModal.optionsText" type="textarea" :rows="2" placeholder="Tốt, Trung bình, Kém" />
    </div>
    <NCheckbox v-model:checked="cfModal.required">Bắt buộc nhập</NCheckbox>
    <template #footer>
      <BaseButton variant="ghost" @click="cfModal.open = false">Hủy</BaseButton>
      <BaseButton :loading="busy" @click="saveField">Lưu trường</BaseButton>
    </template>
  </BaseModal>
  <ConfirmModal
    :open="!!confirmDeleteField"
    title="Xóa trường tùy biến"
    :message="confirmDeleteField ? `Xóa trường “${confirmDeleteField.label}”?` : ''"
    ok-text="Xóa"
    danger
    :loading="busy"
    @close="confirmDeleteField = null"
    @confirm="doDeleteField"
  />
</template>

<script setup>
import { computed, reactive, ref } from 'vue';
import { NCheckbox, NInput, NInputNumber, NSelect } from 'naive-ui';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import ConfirmModal from '@/components/shared/ConfirmModal.vue';
import StateView from '@/components/shared/StateView.vue';
import FieldsModal from './FieldsModal.vue';
import { assetsApi } from '@/api/assets';
import { dash, fmtMoney, opts, rowOpts, useAction, useLoader } from './assetsShared';

const CF_TYPES = { text: 'Văn bản', number: 'Số', date: 'Ngày', select: 'Chọn một', bool: 'Có / Không' };
const CF_TYPE_OPTS = Object.entries(CF_TYPES).map(([value, label]) => ({ value, label }));

const props = defineProps({ meta: { type: Object, required: true } });
const emit = defineEmits(['changed']);
const { busy, run, toast } = useAction();
const { data, state, error, load } = useLoader(() => assetsApi.settings());
const open = ref(false);
const customFields = ref([]);
const confirmDeleteField = ref(null);
const cfModal = reactive({ open: false, id: null, label: '', type: 'text', optionsText: '', required: false, sort_order: 0 });

async function loadCustomFields() {
  try {
    const r = await assetsApi.customFields();
    customFields.value = Array.isArray(r) ? r : [];
  } catch { customFields.value = []; }
}
load();
loadCustomFields();

function openFieldModal(f) {
  Object.assign(cfModal, {
    open: true,
    id: f?.id || null,
    label: f?.label || '',
    type: f?.type || 'text',
    optionsText: Array.isArray(f?.options) ? f.options.join(', ') : '',
    required: !!f?.required,
    sort_order: Number(f?.sort_order) || 0
  });
}
async function saveField() {
  if (!cfModal.label.trim()) return toast.push('Nhập tên trường tùy biến', 'warn');
  const body = {
    label: cfModal.label.trim(),
    type: cfModal.type,
    required: !!cfModal.required,
    sort_order: Number(cfModal.sort_order) || 0,
    ...(cfModal.type === 'select' ? { options: cfModal.optionsText.split(',').map((s) => s.trim()).filter(Boolean) } : {})
  };
  if (cfModal.type === 'select' && !body.options.length) return toast.push('Nhập ít nhất một lựa chọn', 'warn');
  const ok = await run(
    () => (cfModal.id ? assetsApi.updateCustomField(cfModal.id, body) : assetsApi.createCustomField(body)),
    cfModal.id ? 'Đã cập nhật trường tùy biến' : 'Đã thêm trường tùy biến'
  );
  if (ok) {
    cfModal.open = false;
    loadCustomFields();
  }
}
async function doDeleteField() {
  if (!confirmDeleteField.value) return;
  if (await run(() => assetsApi.deleteCustomField(confirmDeleteField.value.id), 'Đã xóa trường tùy biến')) {
    confirmDeleteField.value = null;
    loadCustomFields();
  }
}

const fields = computed(() => [
  { name: 'code_pattern', label: 'Mẫu mã tài sản', hint: 'Biến: {prefix} tiền tố của loại, {yyyy}/{yy} năm sử dụng, {seq:4} số thứ tự 4 chữ số đếm riêng theo tiền tố và năm. Ví dụ {prefix}-{yyyy}-{seq:4} → MT-2026-0001', max: 60 },
  { name: 'first_year_rule', label: 'Quy tắc hao mòn năm đầu', type: 'select', options: opts(props.meta.firstYearRules), full: true, hint: 'Xác nhận quy tắc với Phòng Kế hoạch - Tài chính theo Thông tư 23/2023/TT-BTC trước khi chốt.' },
  { name: 'fixed_threshold', label: 'Ngưỡng nguyên giá TSCĐ', type: 'money' },
  { name: 'maintenance_remind_days', label: 'Nhắc bảo dưỡng trước (ngày)', type: 'number', maxValue: 90 },
  { name: 'store_location_id', label: 'Kho mặc định', type: 'select', options: rowOpts(props.meta.locations) },
  { name: 'qr_base_url', label: 'Địa chỉ hệ thống in trên mã QR', max: 200, hint: 'Đổi địa chỉ sau khi đã in tem: tem cũ vẫn tra được theo mã nhưng liên kết trên tem có thể sai — nên in lại.' },
  { name: 'place_name', label: 'Địa danh ghi trên biên bản', max: 100 }
]);
const initial = computed(() => {
  if (!data.value) return null;
  const d = data.value;
  return { ...d, fixed_threshold: Number(d.fixed_threshold) || 0, maintenance_remind_days: Number(d.maintenance_remind_days) || 0, store_location_id: Number(d.store_location_id) || null };
});
function show(f) {
  const v = data.value[f.name];
  if (f.options) return f.options.find((o) => String(o.value) === String(v))?.label || '—';
  return f.type === 'money' ? fmtMoney(v) : dash(v);
}
async function save(body) {
  // Chuỗi trống = đặt lại mặc định
  const payload = Object.fromEntries(Object.entries(body).map(([k, v]) => [k, v === null && ['code_pattern', 'qr_base_url', 'place_name'].includes(k) ? '' : v]).filter(([, v]) => v !== null));
  if (await run(() => assetsApi.saveSettings(payload), 'Đã lưu cấu hình')) {
    open.value = false;
    load(true);
    emit('changed');
  }
}
</script>

<style scoped>
.kv { display: grid; grid-template-columns: 240px 1fr; gap: 9px 14px; font-size: 13.5px; }
.perms { margin-top: 16px; }
.perms ul { margin: 6px 0 0; padding-left: 18px; }
.kv dt { color: var(--ink-faint); }
.kv dd { margin: 0; overflow-wrap: anywhere; }
.cf-sec { margin-top: 22px; padding-top: 16px; border-top: 1px solid var(--border); }
.cf-head { display: flex; justify-content: space-between; align-items: center; gap: 10px; margin-bottom: 6px; }
.cf-head h3 { margin: 0; font-size: 14.5px; }
.cf-list { list-style: none; padding: 0; margin: 0; display: flex; flex-direction: column; gap: 8px; }
.cf-row { display: flex; justify-content: space-between; align-items: center; gap: 10px; flex-wrap: wrap; padding: 9px 12px; border-radius: var(--r-sm); border: 1px solid var(--border); background: var(--surface); font-size: 13px; }
.cf-acts { display: flex; gap: 4px; }
@media (max-width: 560px) { .kv { grid-template-columns: 1fr; gap: 2px; } }
</style>
