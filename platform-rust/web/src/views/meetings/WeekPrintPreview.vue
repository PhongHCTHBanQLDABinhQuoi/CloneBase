<template>
  <PrintSheet
    :open="open"
    :landscape="true"
    title="In Lịch công tác tuần"
    :file-title="`lich-cong-tac-tuan-${data.start || ''}`"
    :subtitle="`Tuần từ ${fmtPrintDate(data.start)} đến ${fmtPrintDate(data.end)} · Khổ A4 ngang`"
    doc-title="LỊCH CÔNG TÁC TUẦN"
    :doc-subtitle="`(Từ ngày ${fmtPrintDate(data.start)} đến ngày ${fmtPrintDate(data.end)})`"
    @close="$emit('close')"
  >
    <table class="ps-table">
      <thead>
        <tr>
          <th style="width: 11%">Thứ, ngày</th>
          <th style="width: 6%">Buổi</th>
          <th style="width: 9%">Thời gian</th>
          <th>Nội dung</th>
          <th style="width: 20%">Thành phần</th>
          <th style="width: 13%">Địa điểm</th>
          <th style="width: 12%">Chủ trì</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="(r, idx) in rows" :key="idx">
          <td v-if="r.first" :rowspan="r.span">
            <b>{{ weekdayLabel(r.day) }}</b><br />
            {{ fmtPrintDate(r.day) }}
          </td>
          <template v-if="r.item">
            <td v-if="r.sFirst" :rowspan="r.sSpan">{{ r.session }}</td>
            <td class="ps-nowrap">{{ timeRange(r.item) }}</td>
            <td>
              <b>{{ r.item.title }}</b>
              <span v-if="r.item.status === 'cancelled'"> (đã hủy)</span>
            </td>
            <td>{{ r.item.participants_label || '' }}</td>
            <td>{{ r.item.place || '' }}</td>
            <td>{{ r.item.chair_name || r.item.chair_text || '' }}</td>
          </template>
          <td v-else colspan="6" />
        </tr>
      </tbody>
    </table>

    <PrintSignatures :columns="signatures" :space-height="72" />
  </PrintSheet>
</template>

<script setup>
import { computed } from 'vue';
import { PrintSheet, PrintSignatures, fmtLongDate, fmtPrintDate } from '@/components/print';
import { hm } from './util';

const props = defineProps({
  open: { type: Boolean, default: false },
  data: { type: Object, default: () => ({ days: [], items: [] }) }
});

defineEmits(['close']);

const DAY_NAMES = ['Chủ nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'];

function weekdayLabel(iso) {
  if (!iso) return '';
  const d = new Date(`${String(iso).slice(0, 10)}T00:00:00`);
  return Number.isNaN(d.getTime()) ? '' : DAY_NAMES[d.getDay()];
}

function timeRange(item) {
  if (!item?.start_at) return '';
  return item.end_at ? `${hm(item.start_at)}–${hm(item.end_at)}` : hm(item.start_at);
}

const rows = computed(() => {
  const days = props.data?.days || [];
  const allItems = props.data?.items || [];
  const out = [];
  for (const day of days) {
    const items = allItems.filter(
      (x) => String(x.start_at || '').slice(0, 10) <= day && String(x.end_at || x.start_at || '').slice(0, 10) >= day
    );
    const am = items.filter((x) => hm(x.start_at) < '12:00');
    const pm = items.filter((x) => hm(x.start_at) >= '12:00');
    const parts = [['Sáng', am], ['Chiều', pm]].filter(([, a]) => a.length);
    if (!parts.length) {
      out.push({ day, session: '', item: null, span: 1, first: true });
      continue;
    }
    const total = parts.reduce((acc, [, list]) => acc + list.length, 0);
    let first = true;
    for (const [session, list] of parts) {
      list.forEach((item, i) => {
        out.push({ day, session, item, span: total, first, sFirst: i === 0, sSpan: list.length });
        first = false;
      });
    }
  }
  return out;
});

const signatures = computed(() => [
  null,
  {
    date: `Bình Quới, ${fmtLongDate(new Date())}`,
    title: 'NGƯỜI LẬP',
    note: '(Ký, ghi rõ họ tên)'
  }
]);
</script>
