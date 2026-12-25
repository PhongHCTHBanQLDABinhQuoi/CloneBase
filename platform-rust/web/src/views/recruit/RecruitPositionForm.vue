<template>
  <BaseModal :open="st.open" :title="st.position ? 'Sửa vị trí tuyển dụng' : 'Thêm vị trí tuyển dụng'" width="520px" @close="close">
    <form id="rc-position-form" @submit.prevent="submit">
      <div v-if="error" class="rc-form-error" role="alert">{{ error }}</div>
      <div v-if="catalogue.length" class="field-group">
        <label for="rc-ps-ref">Vị trí việc làm theo danh mục</label>
        <NSelect
          v-model:value="form.position_ref"
          :options="catalogue"
          filterable
          clearable
          placeholder="Chọn trong danh mục vị trí việc làm"
          :input-props="{ id: 'rc-ps-ref' }"
          @update:value="onPick"
        />
      </div>
      <div class="field-group">
        <label for="rc-ps-name">Tên vị trí tuyển dụng *</label>
        <NInput v-model:value="form.position_name" maxlength="300" placeholder="VD: Chuyên viên quản lý dự án" :input-props="{ id: 'rc-ps-name' }" />
      </div>
      <div class="field-group">
        <label>Phòng ban</label>
        <DeptSelect v-model="form.department_id" />
      </div>
      <div class="field-group">
        <label for="rc-ps-quota">Chỉ tiêu *</label>
        <NInputNumber v-model:value="form.quota" :min="1" :max="500" :precision="0" :input-props="{ id: 'rc-ps-quota' }" style="width: 160px" />
      </div>
      <div class="field-group" style="margin-bottom: 0">
        <label for="rc-ps-req">Yêu cầu trình độ, chuyên ngành, điều kiện</label>
        <NInput v-model:value="form.requirements" type="textarea" :autosize="{ minRows: 2, maxRows: 5 }" maxlength="5000" placeholder="" :input-props="{ id: 'rc-ps-req' }" />
      </div>
    </form>
    <template #footer>
      <BaseButton variant="ghost" @click="close">Hủy</BaseButton>
      <BaseButton type="submit" form="rc-position-form" :loading="saving">{{ st.position ? 'Lưu thay đổi' : 'Thêm vị trí' }}</BaseButton>
    </template>
  </BaseModal>
</template>

<script setup>
import { computed, reactive, ref, watch } from 'vue';
import { NInput, NInputNumber, NSelect } from 'naive-ui';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import DeptSelect from '@/components/shared/DeptSelect.vue';
import { useRecruit } from './useRecruit';

const rc = useRecruit();
const st = rc.ui.positionForm;

const form = reactive({ position_ref: null, position_name: '', department_id: null, quota: 1, requirements: '' });
const error = ref('');
const saving = ref(false);

const catalogue = computed(() => (rc.meta?.positions || []).map((p) => ({ value: p.id, label: p.name })));

watch(() => st.open, (open) => {
  if (!open) return;
  error.value = '';
  const p = st.position;
  form.position_ref = p?.position_ref ?? null;
  form.position_name = p?.position_name || '';
  form.department_id = p?.department_id ?? null;
  form.quota = Number(p?.quota) || 1;
  form.requirements = p?.requirements || '';
});

function onPick(value) {
  const hit = catalogue.value.find((p) => p.value === value);
  if (hit) form.position_name = hit.label;
}
function close() {
  st.open = false;
}

async function submit() {
  error.value = '';
  const name = (form.position_name || '').trim();
  if (!name) { error.value = 'Vui lòng nhập tên vị trí tuyển dụng hoặc chọn trong danh mục.'; return; }
  if (!Number.isInteger(form.quota) || form.quota < 1) { error.value = 'Chỉ tiêu phải là số nguyên từ 1 trở lên.'; return; }
  const cid = rc.selectedId;
  if (!cid) return;
  const body = { position_ref: form.position_ref || null, position_name: name, department_id: form.department_id || null, quota: form.quota, requirements: (form.requirements || '').trim() };
  const p = st.position;
  saving.value = true;
  const r = await rc.mutate(p
    ? { method: 'put', url: `/api/recruit/campaigns/${cid}/positions/${p.id}`, body, ok: 'Đã lưu vị trí tuyển dụng', fail: 'Chưa lưu được vị trí' }
    : { method: 'post', url: `/api/recruit/campaigns/${cid}/positions`, body, ok: 'Đã thêm vị trí tuyển dụng', fail: 'Chưa thêm được vị trí' });
  saving.value = false;
  if (r.error) { error.value = r.message; return; }
  close();
  if (r.ok) await rc.refresh();
}
</script>
