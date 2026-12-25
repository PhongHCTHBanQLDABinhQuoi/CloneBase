<template>
  <section class="cc">
    <h3>So với kỳ trước <small class="faint">{{ fmtDate(prevRange.from) }} – {{ fmtDate(prevRange.to) }}</small></h3>
    <div class="cc-scroll">
      <table>
        <thead><tr><th>Chỉ tiêu phát sinh trong kỳ</th><th>Kỳ này</th><th>Kỳ trước</th><th>Chênh lệch</th></tr></thead>
        <tbody>
          <tr v-for="r in rows" :key="r.label">
            <td>{{ r.label }}</td>
            <td class="tabular">{{ r.now ?? '—' }}</td>
            <td class="tabular">{{ r.prev ?? '—' }}</td>
            <td class="tabular">{{ r.diff }}</td>
          </tr>
        </tbody>
      </table>
    </div>
    <p class="faint">Chỉ so các số đếm theo kỳ; số đang tồn (đang mở, quá hạn, chờ duyệt) phản ánh hiện tại nên không so.</p>
  </section>
</template>

<script setup>
import { computed } from 'vue';
import { fmtDate } from '@/utils/format';

const props = defineProps({ current: { type: Object, required: true }, previous: { type: Object, required: true }, prevRange: { type: Object, required: true } });
const FIELDS = [
  ['tasks', 'done', 'Công việc hoàn thành'],
  ['tasks', 'on_time_rate', 'Tỷ lệ công việc đúng hạn (%)'],
  ['requests', 'submitted', 'Đề xuất gửi'],
  ['requests', 'approved', 'Đề xuất được duyệt'],
  ['requests', 'rejected', 'Đề xuất bị từ chối'],
  ['workflow', 'done', 'Phiếu quy trình hoàn thành'],
  ['workflow', 'failed', 'Phiếu quy trình thất bại'],
  ['docs', 'received', 'Văn bản đến']
];
const rows = computed(() =>
  FIELDS.filter(([k]) => props.current[k]?.totals).map(([k, f, label]) => {
    const now = props.current[k].totals[f];
    const prev = props.previous[k]?.totals?.[f];
    const d = now == null || prev == null ? null : Math.round((now - prev) * 10) / 10;
    return { label, now, prev, diff: d == null ? '—' : d > 0 ? `▲ ${d}` : d < 0 ? `▼ ${Math.abs(d)}` : 'Không đổi' };
  })
);
</script>

<style scoped>
.cc { background: var(--surface); border: 1px solid var(--border); border-radius: var(--r-lg); padding: 16px; }
.cc h3 { font-size: 14.5px; margin-bottom: 8px; }
.cc small { font-weight: 400; }
.cc p { font-size: 12px; margin: 8px 0 0; }
.cc-scroll { overflow-x: auto; }
table { width: 100%; border-collapse: collapse; font-size: 13px; }
th, td { text-align: left; padding: 6px 8px; border-bottom: 1px solid var(--border); }
</style>
