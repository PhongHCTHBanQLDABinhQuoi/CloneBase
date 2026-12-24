<template>
  <!-- Bản in: phủ toàn màn hình, khi in chỉ in phần này. Số liệu chỉ giữ trong bộ nhớ trang. -->
  <Teleport to="body">
    <div class="pr-print" role="dialog" aria-label="Bản in">
      <div class="pp-bar">
        <BaseButton size="sm" @click="print">In / lưu PDF</BaseButton>
        <BaseButton size="sm" variant="secondary" @click="$emit('close')">Đóng</BaseButton>
      </div>

      <div v-if="table" class="pp-page">
        <div class="pp-org">
          <div>{{ table.org?.parent }}</div>
          <strong>{{ table.org?.name }}</strong>
        </div>
        <h2>{{ table.period.name }}</h2>
        <p class="pp-sub">Tháng {{ monthLabel(table.period) }}</p>
        <table>
          <thead>
            <tr>
              <th>STT</th>
              <th>Họ và tên</th>
              <th v-for="c in table.columns" :key="c.code">{{ c.name }}</th>
              <th>Ký nhận</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="(r, i) in table.rows" :key="r.user_id">
              <td>{{ i + 1 }}</td>
              <td class="l">{{ r.full_name }}</td>
              <td v-for="c in table.columns" :key="c.code" :class="{ l: c.kind === 'text' }">{{ fmtVal(r.v?.[c.code], c.kind) }}</td>
              <td></td>
            </tr>
          </tbody>
          <tfoot>
            <tr>
              <th colspan="2">Tổng cộng</th>
              <th v-for="c in table.columns" :key="c.code">{{ c.kind === 'money' || c.kind === 'number' ? fmtVal(table.totals?.all?.sums?.[c.code], c.kind) : '' }}</th>
              <th></th>
            </tr>
          </tfoot>
        </table>
        <p v-if="table.words?.net" class="pp-words">Tổng thực lĩnh bằng chữ: {{ table.words.net }}</p>
        <div class="pp-signs">
          <div v-for="k in ['preparer', 'accountant', 'head']" :key="k">
            <strong>{{ table.signers?.[`${k}_title`] }}</strong>
            <span>{{ table.signers?.[`${k}_name`] }}</span>
          </div>
        </div>
      </div>

      <template v-else>
        <div v-for="(s, i) in slips" :key="i" class="pp-page pp-slip">
          <h3>{{ s.period.name }} — tháng {{ monthLabel(s.period) }}</h3>
          <SlipSheet :slip="s" />
        </div>
      </template>
    </div>
  </Teleport>
</template>

<script setup>
import BaseButton from '@/components/ui/BaseButton.vue';
import SlipSheet from './SlipSheet.vue';
import { fmtVal, monthLabel } from './payrollUtil';

defineProps({
  table: { type: Object, default: null }, // GET /periods/{id}/print
  slips: { type: Array, default: () => [] } // GET /periods/{id}/slips-all hoặc một phiếu
});
defineEmits(['close']);

const print = () => window.print();
</script>

<style>
.pr-print { position: fixed; inset: 0; z-index: 4000; overflow: auto; background: #fff; color: #000; padding: 16px; }
.pr-print .pp-bar { display: flex; gap: 8px; justify-content: flex-end; }
.pr-print .pp-page { margin: 12px auto; max-width: 1200px; }
.pr-print .pp-slip { max-width: 560px; border-bottom: 1px dashed #888; padding-bottom: 16px; break-after: page; }
.pr-print h2, .pr-print h3 { text-align: center; color: #000; margin: 8px 0; }
.pr-print .pp-sub, .pr-print .pp-words { text-align: center; }
.pr-print table { width: 100%; border-collapse: collapse; font-size: 11px; }
.pr-print th, .pr-print td { border: 1px solid #444; padding: 3px 5px; text-align: right; color: #000; }
.pr-print td.l { text-align: left; }
.pr-print .pp-signs { display: grid; grid-template-columns: repeat(3, 1fr); text-align: center; margin-top: 24px; }
.pr-print .pp-signs span { display: block; margin-top: 70px; }
@media print {
  body > *:not(.pr-print) { display: none !important; }
  .pr-print { position: static; overflow: visible; padding: 0; }
  .pr-print .pp-bar { display: none; }
}
</style>
