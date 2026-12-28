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
        <div v-if="sum.demote_flag" class="error-banner" role="alert" style="margin-bottom: 12px">
          Đi muộn/về sớm từ 30 phút {{ sum.viol_over30 }} lần trong tháng: đủ điều kiện hạ 01 bậc xếp loại (QĐ 09, HD Điều 4.1.a(i)).
        </div>
        <div class="att-tiles">
          <StatTile label="Công thực tế / chuẩn" :value="`${num(sum.units_actual)} / ${num(sum.units_standard)}`" :hint="`Công tác ${num(sum.units_business || 0)}`" tone="ok" />
          <StatTile label="Muộn–sớm <30′ / ≥30′" :value="`${sum.viol_under30 || 0} / ${sum.viol_over30 || 0}`" :hint="`Đã giải trình ${sum.excused_count || 0}`" :tone="sum.viol_over30 ? 'danger' : 'accent'" />
          <StatTile label="Nghỉ phép (công)" :value="num(sum.units_leave || 0)" :hint="`Vắng ${num(sum.absent_days || 0)} · thiếu chấm ${sum.incomplete || 0}`" tone="info" />
          <StatTile label="Làm thêm đã duyệt (giờ)" :value="num(sum.ot_hours || 0)" :hint="`Chờ duyệt ${num(sum.ot_hours_pending || 0)} · giới hạn tháng ${num(meta.limits?.ot_month)}`" tone="warn" />
        </div>
        <p class="faint">Bảng công tháng: {{ SHEET[my.s.data.sheet?.status || 'open'] }}.</p>
        <div v-if="isSelf" class="att-acts" style="margin-bottom: 12px">
          <BaseButton size="sm" @click="create('correction')">Tự đề xuất chấm công</BaseButton>
          <BaseButton size="sm" variant="secondary" @click="create('overtime')">Đăng ký làm thêm</BaseButton>
          <template v-if="inGroup">
            <BaseButton size="sm" variant="secondary" @click="create('swap')">Đề xuất đổi ca</BaseButton>
            <BaseButton size="sm" variant="ghost" @click="setQuery({ tab: 'schedule', unavail: 1 })">Không sẵn sàng</BaseButton>
          </template>
        </div>
        <div v-else class="att-acts" style="margin-bottom: 12px">
          <span>Đang xem bảng công của <b>{{ my.s.data.user?.full_name }}</b></span>
          <BaseButton size="sm" variant="secondary" @click="setQuery({ tab: 'timesheet', user_id: '', month })">Về bảng công tổng hợp</BaseButton>
        </div>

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
              <div v-else class="am-wrap">
              <button
                type="button"
                :class="['am-day', `am-${DAY_TONE[cell.status] || 'todo'}`, { today: cell.date === todayIso() }]"
                @click="selectedDay = cell"
              >
                <div class="am-dn">
                  <b>{{ Number(cell.date.slice(8, 10)) }}</b>
                  <span v-if="cell.code" class="am-code">{{ cell.code }}</span>
                </div>
                <div class="am-st">{{ meta.day_status[cell.status] || cell.status }}</div>
                <div v-if="cell.shift" class="am-tm am-sh tabular">{{ cell.shift.code }} {{ cell.shift.start_time }}–{{ cell.shift.end_time }}</div>
                <div v-if="cell.check_in || cell.check_out" class="am-tm tabular">
                  {{ hm(cell.check_in) }}–{{ hm(cell.check_out) }}
                </div>
                <div v-if="cell.late_minutes || cell.early_minutes" class="am-warn tabular">
                  M{{ cell.late_minutes || 0 }}/S{{ cell.early_minutes || 0 }}
                </div>
                <div v-for="t in cellTags(cell)" :key="t" class="am-tag">{{ t }}</div>
              </button>
              <button v-if="needsExplain(cell)" type="button" class="am-fix" :aria-label="`Giải trình ngày ${fmtDate(cell.date)}`" @click="create('correction', cell.date)">Giải trình</button>
              </div>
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
              <BaseButton v-if="needsExplain(row)" size="sm" variant="secondary" :aria-label="`Giải trình ngày ${fmtDate(row.date)}`" @click.stop="create('correction', row.date)">Giải trình</BaseButton>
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
    <BaseModal :open="!!day" :title="day ? `Chi tiết công ngày ${fmtDate(day.date)}` : ''" width="520px" @close="selectedDay = null">
      <dl v-if="day" class="am-kv">
        <dt>Thứ / Ngày</dt><dd>{{ DOW[new Date(day.date).getDay()] }} {{ fmtDate(day.date) }}<span v-if="day.holiday"> · {{ day.holiday }}</span></dd>
        <dt>Trạng thái</dt><dd><StatusChip :tone="DAY_TONE[day.status] || 'todo'">{{ meta.day_status[day.status] || day.status }}</StatusChip> <span class="faint">ký hiệu {{ day.code || '—' }}</span></dd>
        <dt>Ca làm việc</dt><dd>{{ day.shift?.name || day.shift?.code || 'Không có ca' }}<span v-if="day.shift" class="faint"> · {{ SHIFT_SRC[day.source] || day.source }}<template v-if="day.schedule_status && day.schedule_status !== 'published'"> (nháp)</template></span></dd>
        <dt>Giờ phải vào – ra</dt><dd class="tabular">{{ hm(day.expected_start) }} – {{ hm(day.expected_end) }}</dd>
        <dt>Giờ vào</dt><dd class="tabular">{{ hm(day.check_in) }} <span v-if="day.in_source" class="faint">{{ PUNCH_SRC[day.in_source] || day.in_source }}</span></dd>
        <dt>Giờ ra</dt><dd class="tabular">{{ hm(day.check_out) }} <span v-if="day.out_source" class="faint">{{ PUNCH_SRC[day.out_source] || day.out_source }}</span></dd>
        <dt>Đi muộn / Về sớm</dt><dd class="tabular">{{ day.late_minutes || 0 }} / {{ day.early_minutes || 0 }} phút<span v-if="day.excused" class="faint"> · đã giải trình</span></dd>
        <dt>Công</dt><dd class="tabular">chuẩn {{ num(day.units_expected) }} · thực tế {{ num(day.units_actual) }} · nghỉ {{ num(day.units_leave) }} · công tác {{ num(day.units_business) }} · vắng {{ num(day.units_absent) }}</dd>
        <template v-if="day.leaves?.length">
          <dt>Đơn nghỉ / công tác</dt>
          <dd><div v-for="(l, i) in day.leaves" :key="i"><RouterLink :to="`/timeoff?id=${l.request_id}`">{{ l.type_name }}</RouterLink> <span class="faint">{{ PART[l.part] || '' }} {{ l.from_time ? `${l.from_time}–${l.to_time}` : '' }}</span></div></dd>
        </template>
        <template v-if="day.ot_hours"><dt>Làm thêm</dt><dd class="tabular">{{ num(day.ot_hours) }} giờ đã duyệt</dd></template>
        <template v-if="day.correction_id"><dt>Đã điều chỉnh</dt><dd><a href="#" @click.prevent="openRequest('correction', day.correction_id)">Đề xuất #{{ day.correction_id }}</a></dd></template>
        <template v-if="day.pending_correction_id"><dt>Chờ duyệt</dt><dd><a href="#" @click.prevent="openRequest('correction', day.pending_correction_id)">Đề xuất bổ sung #{{ day.pending_correction_id }}</a></dd></template>
        <dt>Các lần chấm</dt>
        <dd>
          <div v-for="(p, i) in day.punches || []" :key="i" class="tabular">{{ hm(p.ts) }} <span class="faint">{{ KIND[p.kind] || '' }} · {{ PUNCH_SRC[p.source] || p.source }}</span></div>
          <div v-for="t in day.extra_punches || []" :key="t" class="tabular">{{ dmhm(t) }} <span class="faint">ngoài khung ca</span></div>
          <span v-if="!day.punches?.length && !day.extra_punches?.length">Chưa có lần chấm nào.</span>
        </dd>
      </dl>
      <template #footer>
        <template v-if="day && isSelf && !my.s.data.locked">
          <BaseButton v-if="day.date <= todayIso()" size="sm" @click="create('correction', day.date)">Tạo đề xuất cho ngày này</BaseButton>
          <BaseButton size="sm" variant="secondary" @click="create('overtime', day.date)">Đăng ký làm thêm ngày này</BaseButton>
        </template>
        <BaseButton variant="ghost" @click="selectedDay = null">Đóng</BaseButton>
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
import { DAY_TONE, DOW, dmhm, hm, num, thisMonth, useLoader, useRunner } from './shared';

const props = defineProps({ meta: { type: Object, required: true } });
const auth = useAuthStore();
const { getParam, setQuery } = useUrlQuery();
const r = useRunner();
const month = ref(getParam('month') || thisMonth());
const userId = ref(Number(getParam('user_id')) || null);
const isSelf = computed(() => !userId.value || userId.value === Number(auth.user?.id));
const my = useLoader(() => att.my({ month: month.value, user_id: userId.value }));
const sum = computed(() => my.s.data?.summary || {});
const viol = ref([]);
const conf = ref(null);
const commentOpen = ref(false);
const viewMode = ref('grid');
const selectedDay = ref(null);
const day = computed(() => selectedDay.value);
const inGroup = computed(() => (props.meta.groups || []).some((g) => (g.member_ids || []).includes(Number(auth.user?.id))));
const SHEET = { open: 'đang mở', locked: 'đã chốt, chờ duyệt', approved: 'đã duyệt' };
const PUNCH_SRC = { web: 'web', device: 'máy chấm công', correction: 'theo đề xuất', proxy: 'chấm hộ' };
const SHIFT_SRC = { schedule: 'theo lịch phân ca', default: 'ca mặc định' };
const PART = { full: 'cả ngày', morning: 'buổi sáng', afternoon: 'buổi chiều', am: 'buổi sáng', pm: 'buổi chiều' };
const KIND = { in: 'vào', out: 'ra' };
function cellTags(c) {
  const t = [];
  if (c.leaves?.length) t.push(c.leaves.map((l) => l.type_name).join(', '));
  if (c.pending_correction_id) t.push('Đề xuất chờ duyệt');
  if (c.correction_id) t.push('Đã điều chỉnh');
  if (c.ot_hours) t.push(`Làm thêm ${num(c.ot_hours)}g`);
  if (c.status === 'ongoing' && !c.check_in) t.push('Chưa chấm công vào');
  return t;
}
// Ngày bất thường của chính mình, chưa giải trình và bảng công còn mở.
const needsExplain = (c) => isSelf.value && !my.s.data?.locked && c.date <= todayIso() && !c.excused && !c.pending_correction_id
  && (['absent', 'incomplete'].includes(c.status) || !!c.late_minutes || !!c.early_minutes);
function create(type, date) {
  selectedDay.value = null;
  setQuery({ tab: 'requests', type, new: 1, date: date || '' });
}
function openRequest(type, id) {
  selectedDay.value = null;
  setQuery({ tab: 'requests', type, open: id });
}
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
  setQuery({ user_id: userId.value || '' });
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
.am-tag { font-size: 10px; color: var(--accent-strong); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
@media (max-width: 760px) { .am-cal { gap: 3px; } .am-day { min-height: 58px; padding: 4px; } .am-st, .am-tm, .am-tag { display: none; } .am-kv { grid-template-columns: 1fr; gap: 2px; } }
.am-wrap { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
.am-wrap > .am-day { flex: 1; width: 100%; }
.am-fix { border: 1px solid var(--warn); background: var(--surface); color: var(--warn); border-radius: var(--r-sm); font-size: 11.5px; padding: 3px 2px; cursor: pointer; }
</style>
