<template>
  <BaseModal :open="true" title="Sửa tham số lương, bảo hiểm, thuế TNCN" width="980px" @close="$emit('close')">
    <p class="faint" style="margin: 0 0 10px">Ngày áp dụng dạng NNNN-TT-NN. Tỷ lệ nhập dạng thập phân (8% = 0,08).</p>
    <div v-for="it in items" :key="it.key" class="pe-block">
      <div class="pe-head">
        <strong>{{ it.name }}</strong>
        <BaseButton size="sm" variant="ghost" @click="it.versions.push({ from: '', value: '', basis: '', note: '' })">Thêm mốc</BaseButton>
      </div>
      <div v-for="(v, i) in it.versions" :key="i" class="pe-row">
        <NInput v-model:value="v.from" size="small" placeholder="Áp dụng từ" :input-props="{ type: 'date' }" style="width: 150px" />
        <NInput v-model:value="v.value" size="small" placeholder="Giá trị" style="width: 140px" />
        <NInput v-model:value="v.basis" size="small" placeholder="Căn cứ" style="flex: 1; min-width: 180px" />
        <BaseButton size="sm" variant="ghost" :disabled="it.versions.length === 1" @click="it.versions.splice(i, 1)">Xóa</BaseButton>
      </div>
    </div>

    <div class="pe-block">
      <div class="pe-head">
        <strong>Biểu thuế TNCN</strong>
        <BaseButton size="sm" variant="ghost" @click="tax.push({ from: '', basis: '', note: '', brackets: [{ to: '', rate: '' }] })">Thêm phiên bản</BaseButton>
      </div>
      <div v-for="(t, ti) in tax" :key="ti" class="pe-tax">
        <div class="pe-row">
          <NInput v-model:value="t.from" size="small" :input-props="{ type: 'date' }" style="width: 150px" />
          <NInput v-model:value="t.basis" size="small" placeholder="Căn cứ" style="flex: 1" />
          <BaseButton size="sm" variant="ghost" :disabled="tax.length === 1" @click="tax.splice(ti, 1)">Xóa phiên bản</BaseButton>
        </div>
        <div v-for="(b, i) in t.brackets" :key="i" class="pe-row">
          <span class="faint" style="width: 54px">Bậc {{ i + 1 }}</span>
          <NInput v-model:value="b.to" size="small" :disabled="i === t.brackets.length - 1" :placeholder="i === t.brackets.length - 1 ? 'Phần còn lại' : 'Đến mức'" style="width: 170px" />
          <NInput v-model:value="b.rate" size="small" placeholder="Thuế suất (0,05)" style="width: 140px" />
          <BaseButton size="sm" variant="ghost" :disabled="t.brackets.length === 1" @click="t.brackets.splice(i, 1)">Xóa bậc</BaseButton>
        </div>
        <BaseButton size="sm" variant="ghost" @click="t.brackets.push({ to: '', rate: '' })">Thêm bậc</BaseButton>
      </div>
    </div>

    <div class="pe-block">
      <strong>Chữ ký trên bảng lương in</strong>
      <div class="field-row">
        <div v-for="[k, label] in SIGNERS" :key="k" class="field-group">
          <label>{{ label }}</label>
          <NInput v-model:value="signers[k]" size="small" maxlength="120" />
        </div>
      </div>
    </div>

    <div v-if="error" class="error-banner" role="alert"><span>{{ error }}</span></div>
    <template #footer>
      <BaseButton variant="ghost" @click="$emit('close')">Đóng</BaseButton>
      <BaseButton variant="warn" :loading="busy" @click="confirmReset = true">Khôi phục mặc định</BaseButton>
      <BaseButton :loading="busy" @click="save">Lưu tham số</BaseButton>
    </template>
  </BaseModal>

  <ConfirmModal :open="confirmReset" title="Khôi phục tham số mặc định" message="Toàn bộ tham số đã tùy chỉnh sẽ trở về giá trị mặc định." :loading="busy" @close="confirmReset = false" @confirm="reset" />
</template>

<script setup>
import { reactive, ref } from 'vue';
import { NInput } from 'naive-ui';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import ConfirmModal from '@/components/shared/ConfirmModal.vue';
import { usePayroll } from './payrollApi';

const props = defineProps({ config: { type: Object, required: true } }); // GET /config
const emit = defineEmits(['close', 'saved']);
const pr = usePayroll();

const SIGNERS = [
  ['preparer_title', 'Chức danh người lập'],
  ['accountant_title', 'Chức danh kế toán'],
  ['accountant_name', 'Tên kế toán'],
  ['head_title', 'Chức danh thủ trưởng'],
  ['head_name', 'Tên thủ trưởng']
];
const s = (v) => (v === null || v === undefined ? '' : String(v).replace('.', ','));
const n = (v) => String(v ?? '').trim().replace(',', '.');

const items = reactive((props.config.items || []).map((it) => ({ key: it.key, name: it.name, versions: (it.versions || []).map((v) => ({ from: v.from || '', value: s(v.value), basis: v.basis || '', note: v.note || '' })) })));
const tax = reactive((props.config.tax || []).map((t) => ({ from: t.from || '', basis: t.basis || '', note: t.note || '', brackets: (t.brackets || []).map((b) => ({ to: s(b.to), rate: s(b.rate) })) })));
const signers = reactive({ ...(props.config.signers || {}) });
const busy = ref(false);
const error = ref('');
const confirmReset = ref(false);

async function run(fn, message) {
  busy.value = true;
  error.value = '';
  try {
    await fn();
    pr.toast.push(message, 'ok');
    emit('saved');
  } catch (e) {
    error.value = e?.message || 'Không lưu được tham số';
    confirmReset.value = false;
  } finally {
    busy.value = false;
  }
}
function save() {
  const body = {
    items: Object.fromEntries(items.map((it) => [it.key, it.versions.map((v) => ({ ...v, value: n(v.value) }))])),
    tax: tax.map((t) => ({ ...t, brackets: t.brackets.map((b) => ({ to: n(b.to), rate: n(b.rate) })) })),
    signers: { ...signers }
  };
  run(() => pr.put('/config', body), 'Đã lưu tham số');
}
const reset = () => run(() => pr.post('/config/reset'), 'Đã khôi phục tham số mặc định');
</script>

<style scoped>
.pe-block { margin-bottom: 16px; padding-bottom: 12px; border-bottom: 1px solid var(--border); }
.pe-head { display: flex; justify-content: space-between; align-items: center; gap: 8px; }
.pe-row { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin-top: 6px; }
.pe-tax { margin-top: 10px; }
</style>
