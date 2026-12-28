<template>
  <FieldsModal
    :open="open && ready"
    :title="asset ? `Sửa tài sản ${asset.code}` : 'Ghi tăng tài sản'"
    :fields="fields"
    :initial="initial"
    :loading="busy || uploading"
    :server-error="lastError"
    :ok-text="asset ? 'Lưu' : 'Ghi tăng'"
    width="760px"
    @change="onChange"
    @close="$emit('close')"
    @submit="save"
  />
</template>

<script setup>
import { computed, ref, watch } from 'vue';
import FieldsModal from './FieldsModal.vue';
import { assetsApi } from '@/api/assets';
import { requestsApi } from '@/api/requests';
import { moneyToWords, todayIso } from '@/utils/format';
import { compact, fmtMoney, opts, rowOpts, uploadPending, useAction } from './assetsShared';

const props = defineProps({
  open: { type: Boolean, default: false },
  asset: { type: Object, default: null },
  meta: { type: Object, required: true }
});
const emit = defineEmits(['close', 'saved']);
const { busy, run, toast, lastError } = useAction();
const uploading = ref(false);

// Trường tùy biến: tải xong mới mở hộp thoại, vì FieldsModal chỉ khởi tạo ô nhập lúc mở.
const custom = ref([]);
const ready = ref(false);
const cfName = (c) => `cf_${c.id}`;
const cfValue = (c) => (c.value === null || c.value === undefined || c.value === '' ? null : String(c.value));
let ticket = 0;
watch(() => props.open, async (open) => {
  lastError.value = '';
  ready.value = false;
  custom.value = [];
  const mine = ++ticket;
  if (!open) return;
  approved.value = [];
  if (!props.asset) loadApproved(mine);
  try {
    const r = props.asset ? (await assetsApi.customValues(props.asset.id))?.fields : await assetsApi.customFields();
    if (mine !== ticket) return;
    custom.value = Array.isArray(r) ? r : [];
  } catch {
    if (mine !== ticket) return;
    toast.push('Chưa tải được trường bổ sung; phần còn lại vẫn nhập được', 'warn');
  }
  ready.value = true;
}, { immediate: true });

// Đề xuất đã duyệt (chỉ những phiếu người dùng được xem): chọn để điền sẵn số chứng từ khi ghi tăng.
const approved = ref([]);
async function loadApproved(mine) {
  try {
    const res = await requestsApi.list({ status: 'approved' });
    const rows = Array.isArray(res) ? res : res?.items || [];
    if (mine === ticket) approved.value = rows;
  } catch {
    // Không xem được đề xuất thì bỏ ô này.
  }
}

function customInput(c) {
  // Khi sửa: chỉ chặn để trống nếu trước đó đã có giá trị, để tài sản cũ vẫn sửa được.
  const base = { name: cfName(c), label: c.label, required: c.required && (!props.asset || cfValue(c) !== null) };
  if (c.type === 'date') return { ...base, type: 'date' };
  if (c.type === 'select') return { ...base, type: 'select', options: (c.options || []).map((o) => ({ value: o, label: o })) };
  if (c.type === 'bool') return { ...base, type: 'select', options: [{ value: '1', label: 'Có' }, { value: '0', label: 'Không' }] };
  return { ...base, type: 'text', max: c.type === 'number' ? 30 : 1000, hint: c.type === 'number' ? 'Nhập số, phần thập phân dùng dấu chấm' : '' };
}

const EDITABLE_STATUS = ['in_use', 'unused', 'broken', 'pending_disposal'];
const catOf = (form) => props.meta.categories.find((c) => c.id === form.category_id);
const words = (v) => (v ? `= ${fmtMoney(v)} (${moneyToWords(v)})` : '');

const fields = computed(() => {
  const m = props.meta;
  const isNew = !props.asset;
  const statuses = opts(m.status).filter((o) => EDITABLE_STATUS.includes(o.value));
  const f = [
    { name: 'h_info', type: 'heading', label: 'Thông tin tài sản' },
    { name: 'name', label: 'Tên tài sản', required: true, full: true, max: 300 },
    { name: 'category_id', label: 'Loại tài sản', type: 'select', options: rowOpts(m.categories), required: true },
    { name: 'code', label: 'Mã tài sản', max: 40, hint: isNew ? `Để trống → tự sinh theo mẫu ${m.settings?.code_pattern || ''}` : 'Đổi mã phải in lại tem QR' },
    { name: 'spec', label: 'Quy cách, thông số', type: 'textarea', max: 2000 },
    { name: 'serial_no', label: 'Số seri', max: 100 },
    { name: 'origin_country', label: 'Nước sản xuất', max: 100 },
    { name: 'manufacture_year', label: 'Năm sản xuất', type: 'number', min: 1900, maxValue: 2100 },
    { name: 'quantity', label: 'Số lượng', type: 'number', min: 1, maxValue: 1000000, hint: 'Tài sản cố định: 1. Công cụ, dụng cụ: có thể nhiều' },
    { name: 'unit', label: 'Đơn vị tính', max: 30 },

    { name: 'h_cost', type: 'heading', label: 'Nguyên giá, nguồn, hao mòn' },
    { name: 'purchase_date', label: 'Ngày mua', type: 'date' },
    { name: 'in_use_date', label: 'Ngày đưa vào sử dụng', type: 'date', hint: 'Căn cứ tính hao mòn' },
    { name: 'original_cost', label: 'Nguyên giá (đồng)', type: 'money', hint: (form) => words(form.original_cost) || 'Tổng giá trị (cả số lượng)' },
    { name: 'source_id', label: 'Nguồn hình thành', type: 'select', options: rowOpts(m.sources) },
    ...(isNew && approved.value.length
      ? [{ name: 'request_ref', label: 'Từ đề xuất đã duyệt', type: 'select', full: true, options: approved.value.map((r) => ({ value: r.code, label: `${r.code} — ${r.title}` })), hint: 'Chọn để điền số chứng từ theo mã đề xuất' }]
      : []),
    { name: 'voucher_no', label: 'Số chứng từ / hóa đơn', max: 100 },
    { name: 'voucher_date', label: 'Ngày chứng từ', type: 'date' },
    { name: 'supplier', label: 'Nhà cung cấp', max: 200 },
    { name: 'warranty_until', label: 'Hạn bảo hành', type: 'date' },
    {
      name: 'depreciation_rate', label: 'Tỷ lệ hao mòn riêng (%/năm)', type: 'number', maxValue: 100,
      hint: (form) => {
        const c = catOf(form);
        if (!c) return 'Để trống = theo loại tài sản';
        return c.depreciation_rate ? `Để trống = theo loại (${c.depreciation_rate}%/năm)` : 'Loại này không tính hao mòn';
      }
    },
    { name: 'useful_life_years', label: 'Thời gian sử dụng (năm)', type: 'number', maxValue: 200 },
    { name: 'opening_depreciation', label: 'Hao mòn lũy kế đầu kỳ', type: 'money', hint: (form) => words(form.opening_depreciation) || 'Khi chuyển số liệu từ sổ sách cũ' },
    { name: 'opening_year', label: 'Số dư tính đến hết năm', type: 'number', min: 1900, maxValue: 2100 },

    { name: 'h_use', type: 'heading', label: 'Sử dụng', hint: isNew ? 'để trống = nhập kho' : 'chỉ điều chỉnh sai sót; giao/nhận thực tế dùng nghiệp vụ Cấp phát, Điều chuyển, Thu hồi' },
    { name: 'department_id', label: 'Phòng sử dụng', type: 'dept' },
    { name: 'holder_id', label: 'Người sử dụng', type: 'user' },
    { name: 'location_id', label: 'Địa điểm', type: 'select', options: rowOpts(m.locations) },
    { name: 'status', label: 'Tình trạng', type: 'select', options: statuses, placeholder: 'Tự xác định' },

    { name: 'h_maint', type: 'heading', label: 'Bảo dưỡng định kỳ' },
    {
      name: 'maintenance_months', label: 'Chu kỳ bảo dưỡng (tháng)', type: 'number', maxValue: 120,
      hint: (form) => {
        const c = catOf(form);
        if (!c) return 'Để trống = theo loại tài sản';
        return c.maintenance_months ? `Để trống = theo loại (${c.maintenance_months} tháng)` : 'Để trống = không nhắc bảo dưỡng';
      }
    },
    { name: 'last_maintenance_date', label: 'Bảo dưỡng gần nhất', type: 'date' },
    { name: 'next_maintenance_date', label: 'Hạn bảo dưỡng kế tiếp', type: 'date' },
    { name: 'note', label: 'Ghi chú', type: 'textarea', max: 2000 },

    { name: 'h_files', type: 'heading', label: 'Ảnh và chứng từ' },
    { name: 'photo', label: 'Ảnh tài sản (1 ảnh)', type: 'file', accept: 'image/*' },
    { name: 'files', label: 'Chứng từ (hóa đơn, biên bản nghiệm thu, hợp đồng…)', type: 'files' }
  ];
  // Khi sửa: ảnh đổi ở ngăn chi tiết, chứng từ ở thẻ tệp. Đang sửa chữa/đã ghi giảm: không đổi tình trạng ở đây.
  if (custom.value.length) {
    const at = f.findIndex((x) => x.name === 'h_files');
    f.splice(at, 0, { name: 'h_custom', type: 'heading', label: 'Thông tin bổ sung' }, ...custom.value.map(customInput));
  }
  return isNew ? f : f.filter((x) => !['h_files', 'photo', 'files'].includes(x.name) && !(x.name === 'status' && !EDITABLE_STATUS.includes(props.asset.status)));
});

const initial = computed(() => ({
  ...(props.asset || { quantity: 1, in_use_date: todayIso(), source_id: props.meta.sources?.[0]?.id ?? null }),
  ...Object.fromEntries(custom.value.map((c) => [cfName(c), cfValue(c)]))
}));

function onChange(name, value, form) {
  if (name === 'request_ref') {
    const r = approved.value.find((x) => x.code === value);
    if (!r) return;
    form.voucher_no = r.code;
    if (!form.name) form.name = r.title;
    return;
  }
  if (name !== 'category_id' || props.asset) return;
  const unit = catOf(form)?.unit;
  if (unit && !form.unit) form.unit = unit;
}

async function save(body) {
  const { photo, files, request_ref: _ref, ...data } = body;
  // Tách trường tùy biến: lưu bằng tuyến riêng, chỉ gửi ô đã đổi
  const values = {};
  const changedLabels = [];
  for (const c of custom.value) {
    const v = data[cfName(c)] ?? null;
    delete data[cfName(c)];
    if (v === cfValue(c)) continue;
    if (c.type === 'number' && v !== null && !/^-?\d+(\.\d+)?$/.test(v)) {
      lastError.value = `${c.label} không hợp lệ`;
      return;
    }
    values[String(c.id)] = v ?? '';
    changedLabels.push(c.label);
  }
  lastError.value = '';
  let payload;
  if (props.asset) {
    // Chỉ gửi trường đã đổi
    payload = Object.fromEntries(Object.entries(data).filter(([k, v]) => v !== (props.asset[k] === '' ? null : props.asset[k] ?? null)));
    if (!Object.keys(payload).length && !changedLabels.length) {
      toast.push('Không có thay đổi', 'info');
      return emit('close');
    }
  } else {
    payload = compact(data);
  }
  uploading.value = true;
  const res = await run(async () => {
    if (props.asset) return Object.keys(payload).length ? assetsApi.update(props.asset.id, payload) : {};
    const [photoId] = await uploadPending(photo);
    if (photoId) payload.photo_file_id = photoId;
    const ids = await uploadPending(files);
    if (ids.length) payload.file_ids = ids;
    return assetsApi.create(payload);
  });
  if (!res) {
    uploading.value = false;
    return;
  }
  const id = res.id ?? props.asset?.id;
  // Tài sản đã ghi xong: lỗi ở đây chỉ nhắc nhập lại, không để người dùng bấm Ghi tăng lần nữa
  let customSaved = true;
  if (changedLabels.length) {
    try {
      await assetsApi.saveCustomValues(id, values);
    } catch (e) {
      customSaved = false;
      toast.push(`Chưa lưu được thông tin bổ sung: ${e?.message || 'lỗi không rõ'}. Mở tài sản để nhập lại.`, 'warn', 9000);
    }
  }
  uploading.value = false;
  if (props.asset) {
    const changed = [...(res.changed || []), ...(customSaved ? changedLabels : [])];
    if (changed.length) toast.push(`Đã lưu: ${changed.join(', ')}`, 'ok', 6000);
  } else toast.push(`Đã ghi tăng tài sản ${res.code}`, 'ok');
  if (res.warning) toast.push(res.warning, 'warn', 9000);
  emit('saved', id);
}
</script>
