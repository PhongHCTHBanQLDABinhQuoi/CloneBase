<template>
  <div class="ph">
    <section class="ph-card">
      <header class="ph-head">
        <h3>Chấm công hôm nay</h3>
        <RouterLink to="/attendance">Mở trang chấm công</RouterLink>
      </header>
      <StateView :state="today.view.state" :message="today.view.message" @retry="today.load">
        <dl v-if="today.view.data" class="ph-kv">
          <dt>Ca làm việc</dt><dd>{{ day.shift ? `${day.shift.name} (${day.shift.start_time}–${day.shift.end_time})` : 'Không có ca' }}</dd>
          <dt>Giờ vào / ra</dt><dd class="tabular">{{ hm(day.check_in) }} / {{ hm(day.check_out) }}</dd>
        </dl>
      </StateView>
      <StateView :state="month.view.state" :message="month.view.message" @retry="month.load">
        <dl v-if="month.view.data" class="ph-kv">
          <dt>Công tháng này</dt><dd class="tabular">{{ num(sum.units_actual) }} / {{ num(sum.units_standard) }}</dd>
          <dt>Muộn–sớm (&lt;30′ / ≥30′)</dt><dd class="tabular">{{ sum.viol_under30 || 0 }} / {{ sum.viol_over30 || 0 }}</dd>
          <dt>Ngày cần giải trình</dt>
          <dd>
            <span v-if="!abnormal.length">Không có</span>
            <RouterLink v-for="d in abnormal" :key="d.date" class="ph-day" :to="`/attendance?tab=requests&type=correction&new=1&date=${d.date}`" :aria-label="`Giải trình ngày ${fmtDate(d.date)}`">{{ fmtDate(d.date) }}</RouterLink>
          </dd>
        </dl>
      </StateView>
    </section>

    <section class="ph-card">
      <header class="ph-head"><h3>Quỹ phép năm {{ year }}</h3><RouterLink to="/timeoff?tab=balances">Chi tiết</RouterLink></header>
      <StateView :state="bal.view.state" :message="bal.view.message" @retry="bal.load">
        <dl v-if="bal.view.data" class="ph-kv tabular">
          <dt>Còn lại</dt><dd><b>{{ num(b.remaining) }}</b> ngày</dd>
          <dt>Được hưởng / đã nghỉ / chờ duyệt</dt><dd>{{ num(b.total) }} / {{ num(b.used) }} / {{ num(b.pending) }}</dd>
          <dt>Phép tồn còn</dt><dd>{{ num(b.carried_left) }}<span v-if="b.carry_expiry" class="faint"> (hạn {{ fmtDate(b.carry_expiry) }})</span></dd>
          <dt>Quỹ nghỉ bù</dt><dd>{{ num(b.comp?.available) }} ngày ({{ num(b.comp?.available_hours) }} giờ)</dd>
        </dl>
      </StateView>
    </section>

    <section class="ph-card ph-wide">
      <header class="ph-head"><h3>Biến động gần đây</h3><RouterLink to="/timeoff?tab=ledger">Xem cả sổ</RouterLink></header>
      <StateView :state="ledger.view.state" :message="ledger.view.message" @retry="ledger.load">
        <template v-if="ledger.view.data">
          <p v-if="!entries.length" class="faint">Chưa có biến động trong năm.</p>
          <ul class="ph-list">
            <li v-for="e in entries" :key="e.id">
              <span class="faint">{{ fmtDate(e.created_at) }}</span>
              <span>{{ e.fund_label }} · {{ e.kind_label }}<span v-if="e.note" class="faint"> — {{ e.note }}</span></span>
              <b class="tabular">{{ e.days > 0 ? '+' : '' }}{{ num(e.days) }} ngày</b>
            </li>
          </ul>
          <p v-if="total > entries.length" class="faint">Đang hiện {{ entries.length }} trên tổng {{ total }} dòng.</p>
        </template>
      </StateView>
    </section>
  </div>
</template>

<script setup>
import { computed, onMounted, reactive } from 'vue';
import StateView from '@/components/shared/StateView.vue';
import { att } from '@/api/attendance';
import { timeoffApi } from '@/api/timeoff';
import { fmtDate, todayIso } from '@/utils/format';

const year = Number(todayIso().slice(0, 4));
/** Mỗi khối tải riêng: phân hệ này lỗi hay bị chặn quyền không làm trắng khối khác. */
function block(fn) {
  const view = reactive({ state: 'loading', message: '', data: null });
  async function load() {
    view.state = 'loading';
    try {
      view.data = await fn();
      view.state = 'ready';
    } catch (e) {
      view.state = e.status === 403 ? 'forbidden' : 'error';
      view.message = e.message;
    }
  }
  return { view, load };
}
const today = block(() => att.today());
const month = block(() => att.my({ month: todayIso().slice(0, 7) }));
const bal = block(() => timeoffApi.balance({ year }));
const ledger = block(() => timeoffApi.ledger({ year }));

const day = computed(() => today.view.data?.day || {});
const sum = computed(() => month.view.data?.summary || {});
const b = computed(() => bal.view.data || {});
const total = computed(() => ledger.view.data?.rows?.length || 0);
const entries = computed(() => (ledger.view.data?.rows || []).slice(0, 10));
const abnormal = computed(() => (month.view.data?.days || []).filter((d) => d.date <= todayIso() && !d.excused && !d.pending_correction_id
  && (['absent', 'incomplete'].includes(d.status) || d.late_minutes || d.early_minutes)));
const num = (v) => (v === null || v === undefined || v === '' ? '—' : Number(v).toLocaleString('vi-VN', { maximumFractionDigits: 2 }));
const hm = (ts) => (ts ? String(ts).slice(11, 16) : '—');

onMounted(() => [today, month, bal, ledger].forEach((x) => x.load()));
</script>

<style scoped>
.ph { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px; }
.ph-wide { grid-column: 1 / -1; }
.ph-card { background: var(--surface); border: 1px solid var(--border); border-radius: var(--r-lg); padding: 14px; font-size: 13.5px; }
.ph-head { display: flex; justify-content: space-between; align-items: baseline; gap: 8px; flex-wrap: wrap; }
.ph-head h3 { margin: 0 0 8px; }
.ph-kv { display: grid; grid-template-columns: 190px 1fr; gap: 4px 10px; margin: 0 0 8px; }
.ph-kv dt { color: var(--ink-faint); }
.ph-kv dd { margin: 0; }
.ph-day { display: inline-block; margin: 0 8px 4px 0; }
.ph-list { list-style: none; margin: 0; padding: 0; }
.ph-list li { display: grid; grid-template-columns: 90px 1fr auto; gap: 10px; padding: 6px 0; border-bottom: 1px solid var(--border); }
@media (max-width: 720px) { .ph { grid-template-columns: 1fr; } .ph-kv { grid-template-columns: 1fr; } }
</style>
