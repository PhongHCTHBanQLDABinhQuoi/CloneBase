<template>
  <BaseModal :open="st.open" :title="st.title || 'Xác nhận'" width="460px" @close="rc.answerConfirm(false)">
    <p v-if="st.message" class="rc-confirm-msg">{{ st.message }}</p>
    <div v-if="st.reason" class="field-group" style="margin-bottom: 0">
      <label for="rc-confirm-reason">{{ st.reason.label || 'Lý do' }}{{ st.reason.required ? ' *' : '' }}</label>
      <NInput
        v-model:value="st.reasonText"
        type="textarea"
        :autosize="{ minRows: 3, maxRows: 5 }"
        :maxlength="st.reason.maxlength || 1000"
        :placeholder="st.reason.placeholder || ''"
        :input-props="{ id: 'rc-confirm-reason' }"
      />
    </div>
    <template #footer>
      <BaseButton variant="ghost" @click="rc.answerConfirm(false)">Đóng</BaseButton>
      <BaseButton :variant="st.variant || 'accent'" @click="rc.answerConfirm(true)">{{ st.label || 'Xác nhận' }}</BaseButton>
    </template>
  </BaseModal>
</template>

<script setup>
import { NInput } from 'naive-ui';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import { useRecruit } from './useRecruit';

const rc = useRecruit();
const st = rc.confirmState;
</script>

<style scoped>
.rc-confirm-msg {
  margin: 0 0 14px;
  font-size: 13.5px;
  color: var(--ink-soft);
  white-space: pre-line;
}
</style>
