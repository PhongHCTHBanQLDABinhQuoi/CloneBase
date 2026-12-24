<template>
  <StateView :state="state" :message="message" @retry="load">
    <template v-if="data">
      <div class="tr-item tr-col">
        <h3 class="tr-h">Quy định chung</h3>
        <div class="tr-row">
          <div class="field-group"><label>Nhắc trước hạn (ngày)</label><NInputNumber v-model:value="cfg.remind_days" :min="0" :max="60" :precision="0" /></div>
          <div class="field-group"><label>Hạn hoàn thành mặc định (ngày)</label><NInputNumber v-model:value="cfg.default_due_days" :min="1" :max="730" :precision="0" /></div>
          <div class="field-group"><label>Điểm đạt mặc định (%)</label><NInputNumber v-model:value="cfg.default_pass_percent" :min="0" :max="100" /></div>
          <div class="field-group"><label>Tiền tố số chứng nhận</label><NInput v-model:value="cfg.cert_prefix" maxlength="10" /></div>
        </div>
        <div class="tr-checks">
          <NCheckbox v-model:checked="cfg.notify_manager_overdue">Báo trưởng phòng khi quá hạn</NCheckbox>
          <NCheckbox v-model:checked="cfg.hrm_sync">Ghi kết quả vào hồ sơ nhân sự</NCheckbox>
        </div>
      </div>
      <div class="tr-item tr-col">
        <h3 class="tr-h">Mẫu chứng nhận</h3>
        <div class="tr-row">
          <div class="field-group"><label>Tiêu đề *</label><NInput v-model:value="cert.title" maxlength="120" /></div>
          <div class="field-group"><label>Tiêu đề phụ</label><NInput v-model:value="cert.subtitle" maxlength="300" /></div>
        </div>
        <div class="field-group"><label>Nội dung *</label><NInput v-model:value="cert.body" type="textarea" :autosize="{ minRows: 5, maxRows: 12 }" maxlength="3000" /></div>
        <div class="faint">Biến dùng được: <span v-for="(label, key) in data.vars" :key="key" class="tr-var" v-text="`{{${key}}} ${label}`" /></div>
        <div class="tr-row">
          <div class="field-group"><label>Chức danh người ký</label><NInput v-model:value="cert.signer_title" maxlength="120" /></div>
          <div class="field-group"><label>Người ký (trống = Giám đốc)</label><NInput v-model:value="cert.signer_name" maxlength="120" /></div>
          <div class="field-group"><label>Địa danh</label><NInput v-model:value="cert.place" maxlength="120" /></div>
        </div>
      </div>
      <p class="faint">Căn cứ: {{ data.legal_basis }}</p>
      <div class="tr-toolbar">
        <BaseButton variant="ghost" @click="reset">Điền giá trị mặc định</BaseButton>
        <span class="tr-grow" />
        <BaseButton :loading="!!busy" :disabled="!cert.title?.trim() || !cert.body?.trim()" @click="save">Lưu cấu hình</BaseButton>
      </div>
    </template>
  </StateView>
</template>

<script setup>
import { onMounted, reactive } from 'vue';
import { NCheckbox, NInput, NInputNumber } from 'naive-ui';
import BaseButton from '@/components/ui/BaseButton.vue';
import StateView from '@/components/shared/StateView.vue';
import { trainingApi } from '@/api/training';
import { useAction, useLoader } from './trainingShared';

const emit = defineEmits(['changed']);
const { busy, run } = useAction();
const cfg = reactive({});
const cert = reactive({});
const { data, state, message, load } = useLoader(async () => {
  const res = await trainingApi.settings();
  Object.assign(cfg, res.cfg);
  Object.assign(cert, res.certificate);
  return res;
});
function reset() {
  Object.assign(cfg, data.value.defaults.cfg);
  Object.assign(cert, data.value.defaults.certificate);
}
async function save() {
  // Trường số bỏ trống thì không gửi, máy chủ giữ giá trị cũ.
  const clean = Object.fromEntries(Object.entries(cfg).filter(([, v]) => v !== null));
  if (await run('save', () => trainingApi.saveSettings({ cfg: clean, certificate: { ...cert } }), 'Đã lưu cấu hình')) emit('changed');
}
onMounted(() => load());
</script>
