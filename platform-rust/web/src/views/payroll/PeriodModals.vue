<template>
  <!-- Đổi tên/ghi chú, chọn kỳ nguồn, lập tệp chuyển khoản -->
  <BaseModal :open="true" :title="TITLE[mode]" width="520px" @close="$emit('close')">
    <template v-if="mode === 'meta'">
      <div class="field-group">
        <label for="pm-name">Tên kỳ lương *</label>
        <NInput v-model:value="name" maxlength="200" :input-props="{ id: 'pm-name' }" />
      </div>
      <div class="field-group">
        <label for="pm-note">Ghi chú</label>
        <NInput v-model:value="note" type="textarea" maxlength="2000" :autosize="{ minRows: 2, maxRows: 5 }" :input-props="{ id: 'pm-note' }" />
      </div>
    </template>

    <template v-else-if="mode === 'sources'">
      <div class="field-group">
        <label>Kỳ nguồn (đã duyệt hoặc đã gửi phiếu) *</label>
        <NSelect v-model:value="sourceIds" multiple filterable :options="sourceOptions" />
      </div>
      <NCheckbox v-model:checked="addPeople">Thêm người có trong kỳ nguồn vào bảng</NCheckbox>
    </template>

    <template v-else>
      <div class="field-group">
        <label for="pm-content">Nội dung chuyển khoản</label>
        <NInput v-model:value="content" maxlength="200" placeholder="Để trống dùng mẫu mặc định. Dùng được {ho_ten}, {thang}, {ten_dang_nhap}" :input-props="{ id: 'pm-content' }" />
      </div>
      <NCheckbox v-model:checked="plain">Bỏ dấu tiếng Việt</NCheckbox>
      <NCheckbox v-model:checked="includeZero">Gồm cả người thực lĩnh bằng 0</NCheckbox>
      <div v-if="check" class="info-banner" style="margin-top: 12px">
        <div>
          <div>{{ check.count }} người · tổng {{ fmtMoney(check.total) }} đồng<template v-if="check.skipped"> · bỏ qua {{ check.skipped }} người</template></div>
          <div v-if="check.sample_content">Mẫu nội dung: {{ check.sample_content }}</div>
          <div v-if="check.missing?.length">Chưa có số tài khoản: {{ check.missing.map((m) => m.full_name).join(', ') }}</div>
        </div>
      </div>
    </template>

    <div v-if="error" class="error-banner" role="alert" style="margin-top: 10px"><span>{{ error }}</span></div>
    <template #footer>
      <BaseButton variant="ghost" @click="$emit('close')">Đóng</BaseButton>
      <template v-if="mode === 'bank'">
        <BaseButton variant="secondary" :loading="busy" @click="runCheck">Kiểm tra</BaseButton>
        <BaseButton :disabled="!check || !check.count" @click="download">Tải tệp .xlsx</BaseButton>
      </template>
      <BaseButton v-else :loading="busy" @click="save">Lưu</BaseButton>
    </template>
  </BaseModal>
</template>

<script setup>
import { computed, ref, watch } from 'vue';
import { NCheckbox, NInput, NSelect } from 'naive-ui';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import { usePayroll } from './payrollApi';
import { fmtMoney, monthLabel, openDownload } from './payrollUtil';

const props = defineProps({
  mode: { type: String, required: true }, // meta | sources | bank
  detail: { type: Object, required: true },
  periods: { type: Array, default: () => [] }
});
const emit = defineEmits(['close', 'saved']);
const pr = usePayroll();

const TITLE = { meta: 'Sửa thông tin kỳ lương', sources: 'Chọn kỳ nguồn', bank: 'Tệp chuyển khoản ngân hàng' };
const p = props.detail.period;
const name = ref(p.name || '');
const note = ref(p.note || '');
const sourceIds = ref((props.detail.sources || []).map((s) => s.id));
const addPeople = ref(true);
const content = ref('');
const plain = ref(true);
const includeZero = ref(false);
const check = ref(null);
const busy = ref(false);
const error = ref('');

const sourceOptions = computed(() =>
  props.periods
    .filter((x) => x.id !== p.id && (x.status === 'approved' || x.status === 'sent'))
    .map((x) => ({ value: x.id, label: `${x.name} (${monthLabel(x)})` }))
);
const bankQuery = () => {
  const q = new URLSearchParams({ plain: plain.value ? '1' : '0', include_zero: includeZero.value ? '1' : '0' });
  if (content.value.trim()) q.set('content', content.value.trim());
  return q.toString();
};
watch([content, plain, includeZero], () => { check.value = null; });

async function run(fn) {
  busy.value = true;
  error.value = '';
  try {
    await fn();
  } catch (e) {
    error.value = e?.message || 'Thao tác không thành công';
  } finally {
    busy.value = false;
  }
}
const runCheck = () => run(async () => { check.value = await pr.get(`/periods/${p.id}/bank-check?${bankQuery()}`); });
const download = () => openDownload(`/periods/${p.id}/bank-file?${bankQuery()}`);
const save = () => run(async () => {
  if (props.mode === 'meta') {
    await pr.put(`/periods/${p.id}`, { name: name.value.trim(), note: note.value.trim() });
  } else {
    await pr.put(`/periods/${p.id}/sources`, { source_ids: sourceIds.value, add_people: addPeople.value });
  }
  pr.toast.push('Đã lưu', 'ok');
  emit('saved');
});
</script>
