<template>
  <div>
    <div class="att-bar">
      <input v-model="month" type="month" class="att-inp" aria-label="Tháng" @change="reload" />
      <UserSelect v-if="meta.perms.timesheet" v-model="userId" class="sel" placeholder="Bảng công của tôi" @update:model-value="reload" />
    </div>
    <StateView :state="my.s.state" :message="my.s.message" @retry="my.load">
      <template v-if="my.s.data">
        <div class="att-tiles">
          <StatTile label="Công chuẩn" :value="num(sum.units_standard)" />
          <StatTile label="Công thực tế" :value="num(sum.units_actual)" tone="ok" />
          <StatTile label="Nghỉ phép (công)" :value="num(sum.units_leave || 0)" tone="info" />
          <StatTile label="Vắng không lý do" :value="num(sum.absent_days || 0)" tone="danger" />
          <StatTile label="Giờ làm thêm" :value="num(sum.ot_hours || 0)" tone="warn" />
        </div>
        <p v-if="my.s.data.locked" class="faint">Bảng công tháng đã {{ my.s.data.sheet?.status === 'approved' ? 'được duyệt' : 'chốt' }}.</p>

        <div v-if="conf && isSelf" class="att-card">
          <h3>Xác nhận bảng công tháng</h3>
          <p v-if="conf.mine" class="faint">
            Bạn đã {{ conf.mine.status === 'agree' ? 'đồng ý' : 'gửi ý kiến' }}<template v-if="conf.mine.comment">: {{ conf.mine.comment }}</template>
            <template v-if="conf.mine.response"><br />Phản hồi của Phòng HCTH: {{ conf.mine.response }}</template>
          </p>
          <p v-if="conf.deadline" class="faint">Hạn xác nhận: {{ fmtDate(conf.deadline) }}</p>
          <div v-if="conf.can_confirm" class="att-acts">
            <BaseButton size="sm" variant="ok" :loading="r.state.busy" @click="send('agree')">Đồng ý</BaseButton>
            <BaseButton size="sm" variant="secondary" @click="commentOpen = true">Có ý kiến</BaseButton>
          </div>
        </div>

        <div class="att-card">
          <DataTable :columns="cols" :rows="my.s.data.days" row-key="date" :clickable="false" :page-size="31">
            <template #cell-date="{ row }">{{ DOW[new Date(row.date).getDay()] }} {{ fmtDate(row.date) }}</template>
            <template #cell-shift="{ row }">{{ row.shift?.code || '—' }}</template>
            <template #cell-check_in="{ value }">{{ hm(value) }}</template>
            <template #cell-check_out="{ value }">{{ hm(value) }}</template>
            <template #cell-status="{ row }">
              <StatusChip :tone="DAY_TONE[row.status] || 'todo'">{{ meta.day_status[row.status] || row.status }}</StatusChip>
              <span v-if="row.pending_correction_id" class="faint"> (chờ duyệt đề xuất)</span>
            </template>
            <template #cell-late="{ row }">{{ row.late_minutes || row.early_minutes ? `${row.late_minutes || 0} / ${row.early_minutes || 0}` : '—' }}</template>
          </DataTable>
        </div>

        <div v-if="viol.length" class="att-card">
          <h3>Đi muộn / về sớm</h3>
          <div v-for="(v, i) in viol" :key="i" class="att-row">
            <span>{{ fmtDate(v.date) }} — {{ v.kind === 'late' ? 'Đi muộn' : 'Về sớm' }} {{ v.minutes }} phút</span>
            <StatusChip :tone="v.excused ? 'done' : v.over30 ? 'danger' : 'review'">{{ v.excused ? 'Đã giải trình' : v.over30 ? 'Từ 30 phút' : 'Dưới 30 phút' }}</StatusChip>
          </div>
        </div>
      </template>
    </StateView>
    <ConfirmModal :open="commentOpen" title="Ý kiến về bảng công" reason-mode="required" reason-label="Nội dung ý kiến" :loading="r.state.busy" @close="commentOpen = false" @confirm="(c) => send('comment', c)" />
  </div>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import StatTile from '@/components/ui/StatTile.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import DataTable from '@/components/ui/DataTable.vue';
import StateView from '@/components/shared/StateView.vue';
import UserSelect from '@/components/shared/UserSelect.vue';
import ConfirmModal from '@/components/shared/ConfirmModal.vue';
import { att } from '@/api/attendance';
import { fmtDate } from '@/utils/format';
import { useAuthStore } from '@/stores/auth';
import { useUrlQuery } from '@/composables/useUrlQuery';
import { DAY_TONE, DOW, hm, num, thisMonth, useLoader, useRunner } from './shared';

defineProps({ meta: { type: Object, required: true } });
const auth = useAuthStore();
const { getParam } = useUrlQuery();
const r = useRunner();
const month = ref(getParam('month') || thisMonth());
const userId = ref(null);
const isSelf = computed(() => !userId.value || userId.value === Number(auth.user?.id));
const my = useLoader(() => att.my({ month: month.value, user_id: userId.value }));
const sum = computed(() => my.s.data?.summary || {});
const viol = ref([]);
const conf = ref(null);
const commentOpen = ref(false);
const cols = [
  { key: 'date', label: 'Ngày' }, { key: 'shift', label: 'Ca', sortable: false }, { key: 'check_in', label: 'Vào' }, { key: 'check_out', label: 'Ra' },
  { key: 'status', label: 'Trạng thái', minWidth: 170 }, { key: 'late', label: 'Muộn / sớm (phút)', sortable: false }, { key: 'code', label: 'Ký hiệu' }
];

async function reload() {
  my.s.data = null;
  conf.value = null;
  viol.value = [];
  my.load();
  const [v, c] = await Promise.allSettled([att.violations({ month: month.value, user_id: userId.value }), att.confirmation({ month: month.value })]);
  if (v.status === 'fulfilled') viol.value = v.value.items || [];
  if (c.status === 'fulfilled') conf.value = c.value;
}
async function send(status, comment) {
  const ok = await r.run(() => att.confirm({ month: month.value, status, comment }), 'Đã gửi xác nhận');
  if (!ok) return;
  commentOpen.value = false;
  reload();
}
onMounted(reload);
</script>
