<template>
  <!-- Bản in: phủ toàn màn hình, khi in chỉ in phần này. Số liệu chỉ giữ trong bộ nhớ trang. -->
  <Teleport to="body">
    <div class="pr-print" role="dialog" aria-label="Bản in">
      <div class="pp-bar">
        <span v-if="!table" class="pp-count">{{ shownSlips.length }} / {{ slips.length }} phiếu</span>
        <BaseButton size="sm" :disabled="!table && !shownSlips.length" @click="print">In / lưu PDF</BaseButton>
        <BaseButton size="sm" variant="secondary" @click="$emit('close')">Đóng</BaseButton>
      </div>

      <div v-if="table" class="pp-opts">
        <fieldset>
          <legend>Cột in</legend>
          <label v-for="c in table.columns" :key="c.code"><input v-model="picked" type="checkbox" :value="c.code" /> {{ c.name }}</label>
        </fieldset>
        <label><input v-model="byDept" type="checkbox" /> Nhóm và cộng theo phòng</label>
        <label><input v-model="withSigns" type="checkbox" /> Khối chữ ký</label>
      </div>
      <div v-else-if="slips.length > 1" class="pp-opts">
        <label>Tìm theo tên <input v-model="slipQuery" type="search" /></label>
        <label>Phòng
          <select v-model="slipDept">
            <option value="">Mọi phòng</option>
            <option v-for="n in slipDepts" :key="n" :value="n">{{ n }}</option>
          </select>
        </label>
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
              <th v-for="c in cols" :key="c.code">{{ c.name }}</th>
              <th>Ký nhận</th>
            </tr>
          </thead>
          <tbody>
            <template v-for="(g, gi) in groups" :key="gi">
              <tr v-if="g.name"><th class="l" :colspan="cols.length + 3">{{ g.name }}</th></tr>
              <tr v-for="r in g.rows" :key="r.user_id">
                <td>{{ stt[r.user_id] }}</td>
                <td class="l">{{ r.full_name }}</td>
                <td v-for="c in cols" :key="c.code" :class="{ l: c.kind === 'text' }">{{ fmtVal(r.v?.[c.code], c.kind) }}</td>
                <td></td>
              </tr>
              <tr v-if="g.name && g.sums">
                <th colspan="2" class="l">Cộng {{ g.name }} ({{ g.rows.length }} người)</th>
                <th v-for="c in cols" :key="c.code">{{ sumText(g.sums, c) }}</th>
                <th></th>
              </tr>
            </template>
          </tbody>
          <tfoot>
            <tr>
              <th colspan="2">Tổng cộng</th>
              <th v-for="c in cols" :key="c.code">{{ sumText(table.totals?.all?.sums, c) }}</th>
              <th></th>
            </tr>
          </tfoot>
        </table>
        <p v-if="table.words?.net" class="pp-words">Tổng thực lĩnh bằng chữ: {{ table.words.net }}</p>
        <p class="pp-date">{{ fmtLongDate(null) }}</p>
        <div v-if="withSigns" class="pp-signs">
          <div v-for="k in ['preparer', 'accountant', 'head']" :key="k">
            <strong>{{ table.signers?.[`${k}_title`] }}</strong>
            <span>{{ table.signers?.[`${k}_name`] }}</span>
          </div>
        </div>
      </div>

      <template v-else>
        <div v-for="(s, i) in shownSlips" :key="i" class="pp-page pp-slip">
          <h3>{{ s.period.name }} — tháng {{ monthLabel(s.period) }}</h3>
          <SlipSheet :slip="s" />
        </div>
      </template>
    </div>
  </Teleport>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import { fmtLongDate } from '@/components/print';
import SlipSheet from './SlipSheet.vue';
import { fmtVal, monthLabel } from './payrollUtil';

const props = defineProps({
  table: { type: Object, default: null }, // GET /periods/{id}/print
  slips: { type: Array, default: () => [] } // GET /periods/{id}/slips-all hoặc một phiếu
});
defineEmits(['close']);

// Mặc định in: cột tiền thuộc thu nhập / khấu trừ / tổng có hiện trên phiếu, cộng cột thực lĩnh.
function defaultCols() {
  const all = props.table?.columns || [];
  const net = props.table?.roles?.net;
  const chosen = all.filter((c) => c.code === net || (c.kind === 'money' && c.show_on_slip && ['income', 'deduction', 'total'].includes(c.grp)));
  return (chosen.length ? chosen : all).map((c) => c.code);
}
const picked = ref(defaultCols());
const byDept = ref((props.table?.totals?.departments || []).length > 1);
const withSigns = ref(true);
const cols = computed(() => (props.table?.columns || []).filter((c) => picked.value.includes(c.code)));
const groups = computed(() => {
  const rows = props.table?.rows || [];
  if (!byDept.value) return [{ name: '', rows, sums: null }];
  return (props.table?.totals?.departments || []).map((dep) => ({
    name: dep.department_name || 'Chưa xếp phòng',
    sums: dep.sums,
    rows: rows.filter((r) => (r.department_id ?? null) === (dep.department_id ?? null))
  }));
});
const stt = computed(() => Object.fromEntries(groups.value.flatMap((g) => g.rows).map((r, i) => [r.user_id, i + 1])));
const sumText = (sums, c) => (c.kind === 'money' || c.kind === 'number' ? fmtVal(sums?.[c.code], c.kind) : '');

const slipQuery = ref('');
const slipDept = ref('');
const slipDepts = computed(() => [...new Set(props.slips.map((s) => s.person?.department_name).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'vi')));
const shownSlips = computed(() => {
  const q = slipQuery.value.trim().toLowerCase();
  return props.slips.filter((s) => (!slipDept.value || s.person?.department_name === slipDept.value) && (!q || `${s.person?.full_name || ''} ${s.person?.username || ''}`.toLowerCase().includes(q)));
});

// Bảng lương in khổ A4 ngang.
let pageStyle = null;
onMounted(() => {
  if (!props.table) return;
  pageStyle = document.createElement('style');
  pageStyle.textContent = '@media print { @page { size: A4 landscape; margin: 10mm; } }';
  document.head.appendChild(pageStyle);
});
onBeforeUnmount(() => pageStyle?.remove());

const print = () => window.print();
</script>

<style>
.pr-print { position: fixed; inset: 0; z-index: 4000; overflow: auto; background: #fff; color: #000; padding: 16px; }
.pr-print .pp-bar { display: flex; gap: 8px; justify-content: flex-end; align-items: center; }
.pr-print .pp-opts { display: flex; flex-wrap: wrap; gap: 10px 18px; max-width: 1200px; margin: 10px auto; font-size: 13px; }
.pr-print .pp-opts fieldset { display: flex; flex-wrap: wrap; gap: 4px 12px; border: 1px solid #ccc; padding: 6px 10px; flex: 1 1 100%; }
.pr-print .pp-date { text-align: right; font-style: italic; margin: 14px 0 0; }
.pr-print .pp-page { margin: 12px auto; max-width: 1200px; }
.pr-print .pp-slip { max-width: 560px; border-bottom: 1px dashed #888; padding-bottom: 16px; break-after: page; }
.pr-print h2, .pr-print h3 { text-align: center; color: #000; margin: 8px 0; }
.pr-print .pp-sub, .pr-print .pp-words { text-align: center; }
.pr-print table { width: 100%; border-collapse: collapse; font-size: 11px; }
.pr-print th, .pr-print td { border: 1px solid #444; padding: 3px 5px; text-align: right; color: #000; }
.pr-print td.l, .pr-print th.l { text-align: left; }
.pr-print .pp-signs { display: grid; grid-template-columns: repeat(3, 1fr); text-align: center; margin-top: 24px; }
.pr-print .pp-signs span { display: block; margin-top: 70px; }
@media print {
  body > *:not(.pr-print) { display: none !important; }
  .pr-print { position: static; overflow: visible; padding: 0; }
  .pr-print .pp-bar, .pr-print .pp-opts { display: none; }
}
</style>
