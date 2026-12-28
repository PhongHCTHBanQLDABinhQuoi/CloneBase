<template>
  <section v-if="rows.length" class="ha">
    <h3>Quyết định chờ bạn duyệt ({{ rows.length }})</h3>
    <article v-for="d in rows" :key="d.id" class="ha-row">
      <div class="ha-grow">
        <b>{{ d.kind_label }} – {{ d.user_name }}</b>
        <div class="faint">
          {{ d.decision_no || 'Chưa có số' }} · hiệu lực {{ fmtDate(d.effective_date) }} · trình bởi {{ d.submitted_by_name || '—' }} · hạn duyệt {{ fmtDate(d.approval_due) }}
        </div>
        <div v-if="d.content" class="ha-text">{{ d.content }}</div>
        <ul v-if="changes(d).length" class="faint"><li v-for="c in changes(d)" :key="c">{{ c }}</li></ul>
      </div>
      <div class="ha-actions">
        <BaseButton size="sm" variant="ok" @click="open(d, 'approve')">Duyệt</BaseButton>
        <BaseButton size="sm" variant="ghost" @click="open(d, 'reject')">Không duyệt</BaseButton>
      </div>
    </article>
    <ConfirmModal
      :open="!!pending"
      :title="pending?.action === 'approve' ? 'Duyệt quyết định' : 'Không duyệt quyết định'"
      :message="pending?.action === 'approve' ? 'Quyết định đến ngày hiệu lực sẽ được áp dụng vào hồ sơ.' : ''"
      :reason-mode="pending?.action === 'reject' ? 'required' : 'optional'"
      :reason-label="pending?.action === 'reject' ? 'Lý do' : 'Ý kiến'"
      :loading="busy"
      @close="pending = null"
      @confirm="confirm"
    />
  </section>
</template>

<script setup>
import { onMounted, ref } from 'vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import ConfirmModal from '@/components/shared/ConfirmModal.vue';
import { hrmApi } from '@/api/hrm';
import { fmtDate } from '@/utils/format';
import { useAction } from './hrmShared';

const { busy, run } = useAction();
const rows = ref([]);
const pending = ref(null);

const changes = (d) => Object.entries(d.changes || {}).map(([k, v]) => {
  const named = d.names?.[k.replace(/_id$/, '')];
  return `${k}: ${named || v}`;
});
async function load() { rows.value = await hrmApi.approvals().catch(() => []); }
function open(d, action) { pending.value = { id: d.id, action }; }
async function confirm(note) {
  const { id, action } = pending.value;
  const ok = await run(() => (action === 'approve' ? hrmApi.approveDecision(id, note) : hrmApi.rejectDecision(id, note)), 'Đã ghi nhận.');
  if (ok) { pending.value = null; load(); }
}
onMounted(load);
</script>

<style scoped>
.ha { border: 1px solid var(--warn); border-radius: var(--r-lg, 8px); padding: 10px 14px; margin-bottom: 14px; }
.ha h3 { margin: 0 0 6px; font-size: 14px; }
.ha-row { display: flex; flex-wrap: wrap; gap: 8px; padding: 8px 0; border-top: 1px solid var(--surface-3); }
.ha-grow { flex: 1 1 260px; min-width: 0; }
.ha-text { white-space: pre-wrap; overflow-wrap: anywhere; }
.ha-actions { display: flex; gap: 6px; align-items: flex-start; }
</style>
