<template>
  <div>
    <div class="ov-stats">
      <button v-for="t in tiles" :key="t.label" type="button" class="ov-tile" :aria-label="`${t.label}: mở sổ đã lọc`" @click="go(t.tab, t.query)">
        <StatTile :label="t.label" :value="t.value" :icon="t.icon" :tone="t.tone" :hint="t.hint" />
      </button>
    </div>
    <p v-if="error" class="faint">Không tải được số liệu tổng quan: {{ error }}</p>

    <div class="ov-grid">
      <BaseCard>
        <div class="ov-head">
          <span class="ov-title">Đơn tôi được giao xử lý</span>
          <button type="button" class="link-btn" @click="go('petitions', { scope: 'mine' })">Xem tất cả</button>
        </div>
        <button v-for="p in mine" :key="p.id" type="button" class="ov-row" @click="go('petitions', { id: p.id })">
          <span class="mono-strong">{{ p.code }}</span>
          <span>{{ catLabel(meta, p) }}</span>
          <StatusChip :tone="statusTone(p.status)">{{ L(meta, 'status', p.status) }}</StatusChip>
          <span class="faint tabular">{{ p.due ? `Hạn ${fmtDate(p.due)}` : '' }}</span>
          <StatusChip v-if="dueLabel(p.due_state)" :tone="dueTone(p.due_state)">{{ dueLabel(p.due_state) }}</StatusChip>
        </button>
        <p v-if="!mine.length" class="faint">
          Bạn không có đơn đang xử lý.<template v-if="!meta?.perms?.see_all"> Thông tin công dân chỉ hiển thị với người được phân công theo quy định.</template>
        </p>
      </BaseCard>
      <BaseCard>
        <div class="ov-head">
          <span class="ov-title">Lịch tiếp công dân sắp tới</span>
          <button type="button" class="link-btn" @click="go('schedules')">Xem lịch</button>
        </div>
        <button v-for="x in upcoming" :key="x.id" type="button" class="ov-row" @click="go('schedules', { month: x.date.slice(0, 7) })">
          <strong class="tabular">{{ weekdayName(x.date) }}, {{ fmtDate(x.date) }}</strong>
          <span class="tabular">{{ x.start_time }}–{{ x.end_time }}</span>
          <StatusChip :tone="kindTone(x.kind)">{{ shortLabel(L(meta, 'reception_kind', x.kind)) }}</StatusChip>
          <span>{{ [x.title, x.host_name ? `chủ trì: ${x.host_name}` : '', x.location].filter(Boolean).join(', ') }}</span>
        </button>
        <p v-if="!upcoming.length" class="faint">Chưa có lịch tiếp công dân sắp tới.</p>
      </BaseCard>
    </div>
  </div>
</template>

<script setup>
// Tổng quan: 7 ô thống kê bấm được (mở sổ đã lọc sẵn), đơn tôi xử lý, lịch tiếp sắp tới.
// Máy chủ KHÔNG trả khóa đếm khi người xem không đủ quyền thống kê → hiện "—", không thay bằng 0.
import { computed } from 'vue';
import BaseCard from '@/components/ui/BaseCard.vue';
import StatTile from '@/components/ui/StatTile.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import { useCitizenQuery } from './query';
import { L, catLabel, dueLabel, dueTone, fmtDate, kindTone, shortLabel, statusTone, todayStr, weekdayName } from './shared';

const props = defineProps({
  meta: { type: Object, default: null },
  counts: { type: Object, default: () => ({}) },
  mine: { type: Array, default: () => [] },
  upcoming: { type: Array, default: () => [] },
  error: { type: String, default: '' }
});

const { go } = useCitizenQuery();
const monthStart = `${todayStr().slice(0, 7)}-01`;
const scopeHint = 'Số liệu toàn Ban chỉ hiện với người có quyền xem, xử lý';

const tiles = computed(() => {
  const c = props.counts || {};
  const t = (label, key, icon, tone, hint, tab, query) => {
    const has = c[key] !== null && c[key] !== undefined;
    return { label, icon, tab, query, value: has ? c[key] : '—', tone: has && Number(c[key]) > 0 ? tone : 'accent', hint: has ? hint : scopeHint };
  };
  return [
    t('Đơn chờ xử lý ban đầu', 'new', 'inbox', 'warn', 'Đơn mới vào sổ', 'petitions', { status: 'new' }),
    t('Đơn đang giải quyết', 'processing', 'workflow', 'accent', `${c.suspended || 0} đơn tạm đình chỉ`, 'petitions', { status: 'processing' }),
    t('Đơn sắp đến hạn', 'soon', 'alert', 'warn', `Trong ${props.meta?.remind_days ?? 3} ngày làm việc`, 'petitions', { due: 'soon' }),
    t('Đơn quá hạn', 'overdue', 'alert', 'danger', 'Chưa kết thúc, đã quá hạn', 'petitions', { due: 'overdue' }),
    t('Đơn tôi đang xử lý', 'mine_open', 'userCheck', 'info', 'Được giao cho bạn', 'petitions', { scope: 'mine' }),
    t('Lượt tiếp công dân tháng này', 'receptions_month', 'users', 'info', 'Trong tháng', 'receptions', { from: monthStart }),
    t('Đơn tiếp nhận tháng này', 'received_month', 'file', 'info', 'Trong tháng', 'petitions', { from: monthStart })
  ];
});
</script>

<style scoped src="./citizen.css"></style>
<style scoped>
.ov-stats { display: grid; grid-template-columns: repeat(auto-fill, minmax(190px, 1fr)); gap: 14px; margin-bottom: 18px; }
.ov-tile { display: block; padding: 0; background: none; border: 0; text-align: left; cursor: pointer; }
.ov-tile > * { height: 100%; }
.ov-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(360px, 100%), 1fr)); gap: 14px; }
.ov-head { display: flex; justify-content: space-between; gap: 10px; margin-bottom: 6px; }
.ov-title { font-weight: 700; font-size: 13.5px; }
.ov-row { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; width: 100%; padding: 8px 0; background: none; border: 0; border-top: 1px solid var(--border); text-align: left; font-size: 13px; color: var(--ink); cursor: pointer; }
</style>
