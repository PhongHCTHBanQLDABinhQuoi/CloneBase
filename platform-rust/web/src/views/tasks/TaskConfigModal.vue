<template>
  <BaseModal :open="open" title="Cấu hình phân hệ Công việc" width="480px" @close="$emit('close')">
    <StateView :state="viewState" :message="errorMsg" @retry="load">
      <div class="field-group">
        <label for="tc-prefix">Tiền tố mã công việc</label>
        <NInput id="tc-prefix" v-model:value="form.code_prefix" placeholder="CV" maxlength="6" />
        <div class="faint">Chỉ chữ cái không dấu, tối đa 6 ký tự.</div>
        <div class="faint">Ví dụ: CV → CV-000123</div>
      </div>
      <div class="field-row">
        <div class="field-group">
          <label for="tc-hours">Số giờ làm việc / ngày</label>
          <NInputNumber id="tc-hours" v-model:value="form.hours_per_day" :min="1" :max="24" :step="0.5" style="width: 100%" />
          <div class="faint">Mặc định 8 giờ để tính mức tải</div>
        </div>
        <div class="field-group">
          <label for="tc-spi">Ngưỡng cảnh báo SPI</label>
          <NInputNumber id="tc-spi" v-model:value="form.spi_warn" :min="0.5" :max="1" :step="0.01" style="width: 100%" />
          <div class="faint">Dưới ngưỡng là Chậm tiến độ</div>
        </div>
      </div>
      <div class="tc-checks">
        <NCheckbox v-model:checked="form.require_due">Bắt buộc nhập hạn hoàn thành khi giao việc</NCheckbox>
        <NCheckbox v-model:checked="form.require_description">Bắt buộc nhập mô tả công việc</NCheckbox>
      </div>
    </StateView>
    <template #footer>
      <BaseButton variant="ghost" :disabled="saving" @click="$emit('close')">Hủy</BaseButton>
      <BaseButton variant="primary" :loading="saving" :disabled="loading" @click="save">Lưu cấu hình</BaseButton>
    </template>
  </BaseModal>
</template>

<script setup>
import { computed, reactive, ref, watch } from 'vue';
import { NCheckbox, NInput, NInputNumber } from 'naive-ui';
import { tasksApi } from '@/api/tasks';
import { useToastStore } from '@/stores/toast';
import BaseModal from '@/components/ui/BaseModal.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import StateView from '@/components/shared/StateView.vue';

const props = defineProps({ open: { type: Boolean, default: false } });
const emit = defineEmits(['close', 'saved']);
const toast = useToastStore();

const loading = ref(false);
const saving = ref(false);
const errorMsg = ref('');
const form = reactive({
  code_prefix: 'CV',
  hours_per_day: 8,
  spi_warn: 0.85,
  require_due: false,
  require_description: false
});

const viewState = computed(() => (loading.value ? 'loading' : errorMsg.value ? 'error' : 'ready'));

async function load() {
  loading.value = true;
  errorMsg.value = '';
  try {
    const c = await tasksApi.config();
    form.code_prefix = c?.code_prefix || 'CV';
    form.hours_per_day = Number(c?.hours_per_day) || 8;
    form.spi_warn = Number(c?.spi_warn) || 0.85;
    form.require_due = Boolean(c?.require_due);
    form.require_description = Boolean(c?.require_description);
  } catch (e) {
    errorMsg.value = e.message || 'Không tải được cấu hình phân hệ.';
  } finally {
    loading.value = false;
  }
}

async function save() {
  if (!form.code_prefix.trim()) {
    toast.push('Vui lòng nhập tiền tố mã việc.', 'warning');
    return;
  }
  saving.value = true;
  try {
    await tasksApi.updateConfig({
      code_prefix: form.code_prefix.trim().toUpperCase(),
      hours_per_day: Number(form.hours_per_day) || 8,
      spi_warn: Number(form.spi_warn) || 0.85,
      require_due: form.require_due ? 1 : 0,
      require_description: form.require_description ? 1 : 0
    });
    toast.push('Đã lưu cấu hình phân hệ Công việc.', 'success');
    emit('saved');
    emit('close');
  } catch (e) {
    toast.push(e.message || 'Không lưu được cấu hình.', 'error');
  } finally {
    saving.value = false;
  }
}

watch(() => props.open, (o) => { if (o) load(); });
</script>

<style scoped>
.tc-checks { display: flex; flex-direction: column; gap: 10px; margin-top: 6px; }
</style>
