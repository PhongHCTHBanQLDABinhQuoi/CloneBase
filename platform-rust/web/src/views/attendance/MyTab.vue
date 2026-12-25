<template>
  <div>
    <div class="att-bar">
      <input v-model="month" type="month" class="att-inp" aria-label="Tháng" @change="reload" />
      <UserSelect v-if="meta.perms.timesheet" v-model="userId" class="sel" placeholder="Bảng công của tôi" @update:model-value="reload" />
      <div class="att-view-sw">
        <BaseButton size="sm" :variant="viewMode === 'grid' ? 'primary' : 'secondary'" @click="viewMode = 'grid'">Lưới tuần</BaseButton>
        <BaseButton size="sm" :variant="viewMode === 'table' ? 'primary' : 'secondary'" @click="viewMode = 'table'">Bảng</BaseButton>
      </div>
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
          <div v-if="viewMode === 'grid'" class="am-cal">
            <div v-for="w in WEEK_HDR" :key="w" class="am-dow">{{ w }}</div>
            <template v-for="(cell, i) in calCells" :key="i">
              <div v-if="!cell" class="am-day am-blank" />
              <button
                v-else
                type="button"
                :class="['am-day', `am-${DAY_TONE[cell.status] || 'todo'}`, { today: cell.date === todayIso() }]"
                @click="selectedDay = cell"
              >
                <div class="am-dn">
                  <b>{{ Number(cell.date.slice(8, 10)) }}</b>
                  <span v-if="cell.code" class="am-code">{{ cell.code }}</span>
                </div>
                <div class="am-st">{{ meta.day_status[cell.status] || cell.status }}</div>
                <div v-if="cell.check_in || cell.check_out" class="am-tm tabular">
                  {{ hm(cell.check_in) }}–{{ hm(cell.check_out) }}
                </div>
                <div v-if="cell.late_minutes || cell.early_minutes" class="am-warn tabular">
                  M{{ cell.late_minutes || 0 }}/S{{ cell.early_minutes || 0 }}
                </div>
              </button>
            </template>
          </div>
          <DataTable v-else :columns="cols" :rows="my.s.data.days" row-key="date" :page-size="31" @row-click="(row) => (selectedDay = row)">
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
    <BaseModal :open="!!selectedDay" :title="selectedDay ? `Chi tiết công ngày ${fmtDate(selectedDay.date)}` : ''" width="440px" @close="selectedDay = null">
      <dl v-if="selectedDay" class="am-kv">
        <dt>Thứ / Ngày</dt><dd>{{ DOW[new Date(selectedDay.date).getDay()] }} {{ fmtDate(selectedDay.date) }}</dd>
        <dt>Ca làm việc</dt><dd>{{ selectedDay.shift?.name || selectedDay.shift?.code || '—' }}</dd>
        <dt>Giờ vào</dt><dd class="tabular">{{ hm(selectedDay.check_in) }}</dd>
        <dt>Giờ ra</dt><dd class="tabular">{{ hm(selectedDay.check_out) }}</dd>
        <dt>Trạng thái</dt><dd><StatusChip :tone="DAY_TONE[selectedDay.status] || 'todo'">{{ meta.day_status[selectedDay.status] || selectedDay.status }}</StatusChip></dd>
        <dt>Ký hiệu</dt><dd>{{ selectedDay.code || '—' }}</dd>
        <dt>Đi muộn / Về sớm</dt><dd class="tabular">{{ selectedDay.late_minutes || 0 }} / {{ selectedDay.early_minutes || 0 }} phút</dd>
        <dt v-if="selectedDay.pending_correction_id">Đề xuất</dt>
        <dd v-if="selectedDay.pending_correction_id">Đang chờ duyệt đề xuất bổ sung (#{{ selectedDay.pending_correction_id }})</dd>
        <dt v-if="selectedDay.note">Ghi chú</dt>
        <dd v-if="selectedDay.note">{{ selectedDay.note }}</dd>
      </dl>
      <template #footer>
        <BaseButton variant="secondary" @click="selectedDay = null">Đóng</BaseButton>
      </template>
    </BaseModal>
  </div>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import StatTile from '@/components/ui/StatTile.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import DataTable from '@/components/ui/DataTable.vue';
import StateView from '@/components/shared/StateView.vue';
import UserSelect from '@/components/shared/UserSelect.vue';
import ConfirmModal from '@/components/shared/ConfirmModal.vue';
import { att } from '@/api/attendance';
import { fmtDate, todayIso } from '@/utils/format';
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
const viewMode = ref('grid');
const selectedDay = ref(null);
const WEEK_HDR = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];
const calCells = computed(() => {
  const days = my.s.data?.days || [];
  if (!days.length) return [];
  const first = new Date(`${days[0].date}T00:00:00`);
  const lead = (first.getDay() + 6) % 7;
  return [...Array(lead).fill(null), ...days];
});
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

<style scoped>
.att-view-sw { display: flex; gap: 6px; margin-left: auto; }
.am-cal { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); gap: 6px; }
.am-dow { text-align: center; font-size: 12px; font-weight: 700; color: var(--ink-soft); padding: 4px 0; }
.am-day { border: 1px solid var(--border); border-radius: 8px; padding: 7px 6px; min-height: 76px; background: var(--surface); text-align: left; display: flex; flex-direction: column; gap: 3px; cursor: pointer; font-size: 11.5px; color: var(--ink); }
.am-day:hover { border-color: var(--accent); }
.am-day.today { border: 2px solid var(--accent); }
.am-blank { background: transparent; border: 0; cursor: default; }
.am-done { background: var(--ok-soft); }
.am-danger { background: var(--danger-soft); }
.am-review { background: var(--warn-soft); }
.am-info { background: var(--info-soft); }
.am-dn { display: flex; justify-content: space-between; align-items: center; gap: 4px; }
.am-code { font-weight: 700; font-size: 10.5px; padding: 1px 4px; border-radius: 4px; background: rgba(15, 23, 42, 0.08); }
.am-st { font-size: 10.5px; color: var(--ink-soft); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.am-tm { font-size: 10.5px; color: var(--ink); }
.am-warn { font-size: 10.5px; font-weight: 700; color: var(--danger); }
.am-kv { display: grid; grid-template-columns: 130px 1fr; gap: 7px 12px; margin: 0; font-size: 13.5px; }
.am-kv dt { color: var(--ink-faint); }
.am-kv dd { margin: 0; }
@media (max-width: 760px) { .am-cal { gap: 3px; } .am-day { min-height: 58px; padding: 4px; } .am-st, .am-tm { display: none; } }
</style>
