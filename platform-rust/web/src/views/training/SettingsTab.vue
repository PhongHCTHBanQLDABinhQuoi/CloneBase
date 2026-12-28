<template>
  <StateView :state="state" :message="message" @retry="load">
    <template v-if="data">
      <div class="tr-item tr-col">
        <h3 class="tr-h">Quy định chung</h3>
        <div class="tr-row">
          <div class="field-group"><label>Nhắc trước hạn (ngày)</label><NInputNumber v-model:value="cfg.remind_days" :min="0" :max="60" :precision="0" /></div>
          <div class="field-group"><label>Hạn hoàn thành mặc định (ngày)</label><NInputNumber v-model:value="cfg.default_due_days" :min="1" :max="730" :precision="0" /></div>
          <div class="field-group"><label>Điểm đạt mặc định (%)</label><NInputNumber v-model:value="cfg.default_pass_percent" :min="0" :max="100" /></div>
          <div class="field-group">
            <label>Tiền tố số chứng nhận</label>
            <NInput v-model:value="cfg.cert_prefix" maxlength="10" />
            <span class="faint" style="font-size: 11.5px">Dạng: {{ cfg.cert_prefix || 'CN' }}-{{ new Date().getFullYear() }}-0001</span>
          </div>
        </div>
        <div class="tr-checks">
          <NCheckbox v-model:checked="cfg.notify_manager_overdue">Báo trưởng phòng khi quá hạn</NCheckbox>
          <NCheckbox v-model:checked="cfg.hrm_sync">Ghi kết quả vào hồ sơ nhân sự <span v-if="!data.has_hrm" class="faint">(module Hồ sơ chưa sẵn sàng)</span></NCheckbox>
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
        <h4 class="tr-h" style="margin-top: 16px">Xem trước mẫu chứng nhận</h4>
        <div class="tr-cert">
          <div style="font-weight: 700; text-transform: uppercase">CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM</div>
          <div style="margin-bottom: 10px"><u>Độc lập - Tự do - Hạnh phúc</u></div>
          <h2 style="margin: 8px 0 4px">{{ cert.title || '(Chưa nhập tiêu đề)' }}</h2>
          <div v-if="cert.subtitle" style="margin-bottom: 10px">{{ cert.subtitle }}</div>
          <p class="tr-pre">{{ previewBody }}</p>
          <div class="tr-cert-foot">
            <span>Số: {{ cfg.cert_prefix || 'CN' }}-{{ new Date().getFullYear() }}-0001</span>
            <span>
              {{ cert.place || '…' }}, ngày 01 tháng 01 năm {{ new Date().getFullYear() }}<br />
              <strong>{{ cert.signer_title || 'Giám đốc' }}</strong><br /><br />
              {{ cert.signer_name || '(Giám đốc cơ quan)' }}
            </span>
          </div>
        </div>
      </div>
      <LearningPaths />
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
import { computed, onMounted, reactive } from 'vue';
import { NCheckbox, NInput, NInputNumber } from 'naive-ui';
import BaseButton from '@/components/ui/BaseButton.vue';
import StateView from '@/components/shared/StateView.vue';
import { trainingApi } from '@/api/training';
import LearningPaths from './LearningPaths.vue';
import { useAction, useLoader } from './trainingShared';

const emit = defineEmits(['changed']);
const { busy, run } = useAction();
const cfg = reactive({});
const cert = reactive({});
const SAMPLE = {
  ho_ten: 'Nguyễn Văn A (mẫu)',
  chuc_danh: 'Chuyên viên',
  phong: 'Phòng Hành chính – Tổng hợp',
  khoa_hoc: 'Khóa bồi dưỡng mẫu',
  so_gio: '8',
  ket_qua: 'Đạt (90%)',
  ngay_hoan_thanh: `01/01/${new Date().getFullYear()}`,
  so_chung_nhan: `CN-${new Date().getFullYear()}-0001`,
  co_quan: 'Cơ quan mẫu'
};
const previewBody = computed(() => String(cert.body || '').replace(/\{\{\s*(\w+)\s*\}\}/g, (_, k) => SAMPLE[k] ?? `[${k}]`));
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
