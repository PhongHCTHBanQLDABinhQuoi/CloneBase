<template>
  <div v-if="doc.secrecy && doc.secrecy !== 'normal'" class="sn" role="note">
    <AppIcon name="lock" :size="14" />
    <span>
      <b>{{ meta?.secrecy?.[doc.secrecy] || 'Văn bản mật' }}.</b>
      Bảo vệ bí mật đến ngày {{ doc.secret_until ? fmtDate(doc.secret_until) : '(chưa ghi)' }}.
      <template v-if="(doc.secret_marks || []).length">{{ markLabels(meta, doc.secret_marks).join(' · ') }}.</template>
    </span>
  </div>
</template>

<script setup>
import { fmtDate } from '@/utils/format';
import AppIcon from '@/components/ui/AppIcon.vue';
import { markLabels } from './docsFields';

defineProps({
  doc: { type: Object, required: true },
  meta: { type: Object, default: null }
});
</script>

<style scoped>
.sn { display: flex; gap: 8px; align-items: flex-start; padding: 9px 12px; border: 1px solid var(--danger, #dc2626); border-radius: var(--r-sm); color: var(--danger, #dc2626); font-size: 13px; }
</style>
