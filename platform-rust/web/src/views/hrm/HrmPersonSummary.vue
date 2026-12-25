<template>
  <section class="hs">
    <span class="hs-ava" :style="user.avatar_color ? { background: user.avatar_color } : null">{{ initials }}</span>
    <dl class="hs-grid">
      <div><dt>Ngày sinh, giới tính</dt><dd>{{ fmtDate(user.birth_date) }}<template v-if="user.gender">, {{ user.gender }}</template></dd></div>
      <div><dt>Loại nhân sự</dt><dd>{{ STAFF_TYPES[p.staff_type] || '—' }}</dd></div>
      <div>
        <dt>Tình trạng</dt>
        <dd>
          <StatusChip :tone="WORK_TONE[status]">{{ WORK_STATUS[status] || status }}</StatusChip>
          <span v-if="leave" class="faint"> {{ leave.status === 'scheduled' ? `tạm nghỉ từ ${fmtDate(leave.start_date)}` : `tạm nghỉ đến ${fmtDate(leave.expected_end)}` }}</span>
          <span v-if="p.left_at" class="faint"> nghỉ việc từ {{ fmtDate(p.left_at) }}<template v-if="detail.leave_reason">, {{ detail.leave_reason }}</template></span>
        </dd>
      </div>
      <div><dt>Ngày vào làm</dt><dd>{{ fmtDate(user.joined_at) }}</dd></div>
      <div>
        <dt>Vị trí việc làm</dt>
        <dd>
          <a v-if="detail.job_position" href="#" @click.prevent="$emit('position', detail.job_position.id)">{{ detail.job_position.code }} – {{ detail.job_position.name }}</a>
          <template v-else>{{ p.job_position || '—' }}</template>
        </dd>
      </div>
      <div>
        <dt>Ngạch – bậc – hệ số</dt>
        <dd>{{ p.rank_title || '—' }}<template v-if="p.salary_step">, bậc {{ p.salary_step }}</template><template v-if="p.salary_coef">, hệ số {{ p.salary_coef }}</template></dd>
      </div>
      <div><dt>Nâng bậc dự kiến</dt><dd><span :class="raiseClass(detail.next_raise?.date)">{{ fmtDate(detail.next_raise?.date) }}</span></dd></div>
      <div>
        <dt>Hợp đồng hiện hành</dt>
        <dd v-if="contract">
          {{ contract.contract_type || contract.contract_no || 'Hợp đồng' }},
          <template v-if="contract.end_date">đến <span :class="contractClass(contract.end_date)">{{ fmtDate(contract.end_date) }}</span></template>
          <template v-else>không xác định thời hạn</template>
        </dd>
        <dd v-else>—</dd>
      </div>
    </dl>
  </section>
</template>

<script setup>
import { computed } from 'vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import { fmtDate } from '@/utils/format';
import { STAFF_TYPES, WORK_STATUS, WORK_TONE, contractClass, raiseClass } from './hrmShared';

const props = defineProps({ detail: { type: Object, required: true } });
defineEmits(['position']);

const user = computed(() => props.detail.user || {});
const p = computed(() => props.detail.profile || {});
const status = computed(() => p.value.work_status || 'working');
const leave = computed(() => props.detail.active_leave);
const contract = computed(() => props.detail.current_contract);
const initials = computed(() => String(user.value.full_name || '?').trim().split(/\s+/).slice(-2).map((w) => w[0]).join('').toUpperCase());
</script>

<style scoped>
.hs { display: flex; gap: 14px; border: 1px solid var(--border); border-radius: var(--r-lg); background: var(--surface); padding: 14px; margin-bottom: 12px; }
.hs-ava { flex: none; width: 56px; height: 56px; border-radius: 50%; display: grid; place-items: center; font-weight: 700; background: var(--accent); color: #fff; }
.hs-grid { flex: 1; display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px 16px; margin: 0; min-width: 0; }
.hs-grid dt { font-size: 12px; color: var(--ink-faint); }
.hs-grid dd { margin: 0; overflow-wrap: anywhere; }
@media (max-width: 640px) { .hs { flex-direction: column; } .hs-grid { grid-template-columns: 1fr; } }
</style>
