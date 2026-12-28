<template>
  <BaseModal :open="open" title="Nhập quỹ phép từ Excel" width="760px" @close="$emit('close')">
    <div class="field-row">
      <div class="field-group"><label>Năm</label><NInputNumber v-model:value="form.year" style="width: 100%" @update:value="preview = null" /></div>
      <div class="field-group"><label>Cột đích</label><NSelect v-model:value="form.target" :options="TARGETS" @update:value="preview = null" /></div>
      <div class="field-group"><label>Cách ghi</label><NSelect v-model:value="form.mode" :options="MODES" @update:value="preview = null" /></div>
    </div>
    <div class="field-group">
      <label>Dán bảng từ Excel (cột tên đăng nhập và số ngày)</label>
      <NInput v-model:value="form.text" type="textarea" :rows="7" placeholder="tendangnhap&#9;so_ngay" @update:value="preview = null" />
    </div>
    <template v-if="preview">
      <p><b>{{ preview.valid }}</b> dòng hợp lệ · <b :class="{ bad: preview.invalid }">{{ preview.invalid }}</b> dòng lỗi</p>
      <div class="scroll">
        <table class="tbl tabular">
          <thead><tr><th>Dòng</th><th>Tài khoản</th><th>Họ tên</th><th>Trước</th><th>Sau</th><th>Tổng sau</th><th>Ghi chú</th></tr></thead>
          <tbody>
            <tr v-for="r in preview.rows" :key="r.line" :class="{ bad: !r.ok }">
              <td>{{ r.line }}</td><td>{{ r.username }}</td><td>{{ r.full_name }}</td><td>{{ quota(r.before) }}</td><td>{{ quota(r.after) }}</td><td>{{ r.after_total }}</td><td>{{ r.error || r.warning }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </template>
    <template #footer>
      <BaseButton variant="ghost" @click="$emit('close')">Đóng</BaseButton>
      <BaseButton variant="secondary" :loading="busy" :disabled="!form.text.trim()" @click="run(false)">Xem trước</BaseButton>
      <BaseButton variant="primary" :loading="busy" :disabled="!preview?.valid" @click="run(true)">Áp dụng {{ preview?.valid || 0 }} dòng</BaseButton>
    </template>
  </BaseModal>
</template>

<script setup>
import { reactive, ref, watch } from 'vue';
import { NInput, NInputNumber, NSelect } from 'naive-ui';
import { timeoffApi } from '@/api/timeoff';
import { useToastStore } from '@/stores/toast';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';

const props = defineProps({ open: { type: Boolean, default: false }, year: { type: Number, required: true } });
const emit = defineEmits(['close', 'applied']);
const toast = useToastStore();
const TARGETS = [
  { value: 'carried_over', label: 'Phép năm trước chuyển sang' },
  { value: 'adjustment', label: 'Điều chỉnh ±' },
  { value: 'base_override', label: 'Ấn định phép năm' }
];
const MODES = [{ value: 'set', label: 'Ghi đè' }, { value: 'add', label: 'Cộng thêm' }];
const form = reactive({ year: props.year, target: 'carried_over', mode: 'set', text: '' });
const preview = ref(null);
const busy = ref(false);

watch(() => props.open, (o) => {
  if (!o) return;
  Object.assign(form, { year: props.year, target: 'carried_over', mode: 'set', text: '' });
  preview.value = null;
});

async function run(apply) {
  busy.value = true;
  try {
    const r = await timeoffApi.importBalances({ ...form, apply });
    if (apply) {
      toast.push(`Đã áp dụng ${r.valid} dòng.`, 'success');
      emit('applied');
    } else preview.value = r;
  } catch (e) {
    toast.push(e.message, 'error');
  } finally {
    busy.value = false;
  }
}
// before/after là đối tượng {base_override, carried_over, adjustment, total?}.
function quota(v) {
  if (!v || typeof v !== 'object') return v ?? '—';
  return `cơ bản ${v.base_override ?? 'theo quy định'} · chuyển sang ${v.carried_over ?? 0} · điều chỉnh ${v.adjustment ?? 0}${v.total !== undefined ? ` · tổng ${v.total}` : ''}`;
}
</script>

<style scoped>
.scroll { overflow: auto; max-height: 40vh; }
.tbl { width: 100%; border-collapse: collapse; font-size: 12px; }
.tbl th, .tbl td { padding: 4px 7px; border-bottom: 1px solid var(--border); text-align: left; white-space: nowrap; }
.bad, tr.bad td { color: var(--danger); }
</style>
