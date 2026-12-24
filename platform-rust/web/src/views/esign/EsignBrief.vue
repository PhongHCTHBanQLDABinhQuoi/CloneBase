<template>
  <section class="br">
    <div class="br-head">
      <b>{{ brief.code }}</b>
      <StatusChip :tone="docStatus(brief.status).tone">{{ brief.status_label || docStatus(brief.status).label }}</StatusChip>
      <BaseButton v-if="brief.can_view && brief.id" variant="secondary" size="sm" @click="$emit('open', brief.id)">Mở hồ sơ</BaseButton>
    </div>
    <p v-if="!brief.can_view" class="faint">Bạn không có quyền xem nội dung hồ sơ này nên chỉ hiển thị mã và trạng thái.</p>
    <template v-else>
      <div>{{ brief.title }}</div>
      <div class="faint">Người trình: {{ brief.creator_name || '—' }} · Trình lúc {{ fmtDateTime(brief.created_at) }}<template v-if="brief.completed_at"> · Hoàn thành {{ fmtDateTime(brief.completed_at) }}</template></div>
      <ul>
        <li v-for="(s, i) in brief.signers || []" :key="i">{{ s.name }}{{ s.title ? ` – ${s.title}` : '' }} · {{ s.role }} · <b>{{ s.status }}</b><template v-if="s.acted_at"> · {{ fmtDateTime(s.acted_at) }}</template></li>
      </ul>
      <div v-if="brief.final_sha256" class="mono br-break">SHA-256 bản cuối: {{ brief.final_sha256 }}</div>
    </template>
  </section>
</template>

<script setup>
import { fmtDateTime } from '@/utils/format';
import BaseButton from '@/components/ui/BaseButton.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import { docStatus } from './constants';

defineProps({ brief: { type: Object, required: true } });
defineEmits(['open']);
</script>

<style scoped>
.br { background: var(--surface); border: 1px solid var(--border); border-radius: var(--r-lg); padding: 14px; font-size: 13.5px; }
.br-head { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; margin-bottom: 6px; }
.br-break { overflow-wrap: anywhere; }
</style>
