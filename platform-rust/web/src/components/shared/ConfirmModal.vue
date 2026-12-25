<template>
  <BaseModal :open="open" :title="title" :width="width" @close="onClose">
    <div v-if="message" class="cm-msg">{{ message }}</div>
    <slot />
    <div v-if="reasonMode !== 'none'" class="field-group" style="margin-top: 12px; margin-bottom: 0">
      <label :for="inputId">
        {{ reasonLabel }}
        <span v-if="reasonMode === 'required'" class="cm-req">*</span>
      </label>
      <NInput
        :id="inputId"
        v-model:value="reason"
        type="textarea"
        :rows="3"
        :placeholder="reasonPlaceholder"
        :status="errorMsg ? 'error' : undefined"
        :input-props="{ 'aria-invalid': errorMsg ? 'true' : undefined, 'aria-describedby': errorMsg ? inputId + '-err' : undefined }"
        @keydown.ctrl.enter.prevent="onConfirm"
      />
      <div v-if="errorMsg" :id="inputId + '-err'" class="cm-err" role="alert">{{ errorMsg }}</div>
    </div>
    <template #footer>
      <BaseButton variant="ghost" :disabled="loading" @click="onClose">{{ cancelText }}</BaseButton>
      <BaseButton :variant="danger ? 'danger' : 'primary'" :loading="loading" @click="onConfirm">
        {{ okText }}
      </BaseButton>
    </template>
  </BaseModal>
</template>

<script setup>
import { ref, watch } from 'vue';
import { NInput } from 'naive-ui';
import BaseModal from '@/components/ui/BaseModal.vue';
import BaseButton from '@/components/ui/BaseButton.vue';

const props = defineProps({
  open: { type: Boolean, default: false },
  title: { type: String, default: 'Xác nhận thao tác' },
  message: { type: String, default: '' },
  okText: { type: String, default: 'Xác nhận' },
  cancelText: { type: String, default: 'Hủy' },
  danger: { type: Boolean, default: false },
  loading: { type: Boolean, default: false },
  reasonMode: { type: String, default: 'none' }, // none | optional | required
  reasonLabel: { type: String, default: 'Lý do / ý kiến' },
  reasonPlaceholder: { type: String, default: 'Nhập nội dung...' },
  initialReason: { type: String, default: '' },
  width: { type: String, default: '460px' }
});

const emit = defineEmits(['close', 'confirm']);

const reason = ref('');
const errorMsg = ref('');
const inputId = `cm-${Math.random().toString(36).slice(2, 8)}`;

watch(() => props.open, (isOpen) => {
  if (isOpen) {
    reason.value = props.initialReason || '';
    errorMsg.value = '';
  }
});

function onClose() {
  if (props.loading) return;
  emit('close');
}

function onConfirm() {
  const txt = reason.value.trim();
  if (props.reasonMode === 'required' && !txt) {
    errorMsg.value = `Vui lòng nhập ${props.reasonLabel.toLowerCase()}.`;
    return;
  }
  errorMsg.value = '';
  emit('confirm', txt);
}
</script>

<style scoped>
.cm-msg {
  font-size: 13.5px;
  color: var(--ink-soft);
  line-height: 1.5;
}
.cm-req {
  color: var(--danger);
  margin-left: 2px;
}
.cm-err {
  color: var(--danger);
  font-size: 12.5px;
  margin-top: 2px;
}
</style>
