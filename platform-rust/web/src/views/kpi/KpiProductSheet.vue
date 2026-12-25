<template>
  <div>
    <div class="kpi-bar"><BaseButton variant="ghost" size="sm" @click="go({ tab: 'products' })">← Bảng sản phẩm</BaseButton></div>
    <StateView :state="view.state" :message="view.message" @retry="load">
      <template v-if="d">
        <div class="kpi-bar">
          <h3>{{ d.sheet.full_name }} — Quý {{ d.sheet.quarter }}/{{ d.sheet.year }}</h3>
          <StatusChip :tone="SHEET_TONES[d.sheet.status]">{{ d.statuses[d.sheet.status] }}</StatusChip>
          <span class="kpi-spacer" />
          <BaseButton variant="secondary" size="sm" @click="printOpen = true">In bảng sản phẩm</BaseButton>
          <BaseButton variant="secondary" size="sm" :loading="busy" @click="run(() => kpiApi.exportSheet(id))">Xuất Excel</BaseButton>
          <BaseButton v-if="d.can.import_tasks" variant="secondary" size="sm" :loading="busy" @click="importTasks">Lấy từ Công việc</BaseButton>
          <BaseButton v-if="d.can.edit" size="sm" @click="openItem()">Thêm dòng</BaseButton>
        </div>
        <div v-if="d.sheet.return_note" class="error-banner kpi-block">Được trả lại: {{ d.sheet.return_note }}</div>
        <p v-if="d.confirmed_by_name" class="faint">Xác nhận bởi {{ d.confirmed_by_name }} · {{ fmtDateTime(d.sheet.confirmed_at) }} {{ d.sheet.confirm_note }}</p>
        <div class="kpi-tiles">
          <StatTile label="KPI" :value="num(d.calc.kpi)" />
          <StatTile label="Điểm thưởng" :value="num(d.calc.bonus)" />
          <StatTile label="Tổng điểm" :value="num(d.calc.total)" tone="ok" />
          <StatTile label="Mức tham khảo" :value="d.calc.rankLabel || '—'" tone="info" />
        </div>
        <p v-for="(r, i) in d.calc.reasons || []" :key="i" class="kpi-warn">{{ r }}</p>
        <p class="faint">Tổng A: <b>{{ num(d.calc.A) }}</b> · Tổng B: <b>{{ num(d.calc.B) }}</b> · {{ d.calc.n ?? d.calc.items.length }} nhiệm vụ · vượt yêu cầu {{ d.calc.exceedCount ?? 0 }} ({{ num(d.calc.exceedRate) }}%) · chậm tiến độ {{ d.calc.lateCount ?? 0 }} · chưa hoàn thành {{ d.calc.notDone ?? 0 }}</p>
        <p v-if="!d.calc.items.length" class="faint">Bảng chưa có công việc nào.</p>
        <div v-else class="table-wrap">
          <table class="kpi-table">
            <thead><tr><th>(1) Stt</th><th>(2) Tên công việc</th><th class="r">(3) Điểm chuẩn</th><th class="r">(4) Hệ số độ khó</th><th class="r">(5) Điểm quy đổi tối đa</th><th class="r">(6) Tiến độ %</th><th class="r">(7) Kết quả %</th><th class="r">(8) Điểm thực hiện</th><th class="r">(9) Điểm quy đổi thực tế</th><th>(10) Vượt yêu cầu</th><th v-if="d.can.edit" /></tr></thead>
            <tbody>
              <tr v-for="(it, n) in d.calc.items" :key="it.id">
                <td>{{ n + 1 }}</td>
                <td class="kpi-crit">{{ it.name }}<div v-if="it.calc.late > 0" class="kpi-warn">Chậm {{ it.calc.late }} ngày làm việc</div><RouterLink v-if="it.task_id" :to="`/tasks/${it.task_id}`">Công việc #{{ it.task_id }}</RouterLink><div class="faint">{{ [it.output, d.work_types[it.work_type], it.due_date ? `hạn ${fmtDate(it.due_date)}` : '', it.done_date ? `xong ${fmtDate(it.done_date)}` : '', it.outstanding ? 'nổi trội' : ''].filter(Boolean).join(' · ') }}</div><div v-if="it.evidence || it.note" class="faint">{{ it.evidence }} {{ it.note }}</div></td>
                <td class="r">{{ num(it.std_points) }}</td><td class="r">{{ num(it.difficulty) }}%</td><td class="r">{{ num(it.calc.maxPts) }}</td>
                <td class="r">{{ num(it.calc.progress) }}</td><td class="r">{{ num(it.result_pct) }}</td><td class="r">{{ num(it.calc.exec) }}</td><td class="r">{{ num(it.calc.actual) }}</td><td>{{ it.calc.exceed ? 'X' : '' }}</td>
                <td v-if="d.can.edit" class="r"><BaseButton variant="ghost" size="sm" @click="openItem(it)">Sửa</BaseButton><BaseButton variant="ghost" size="sm" @click="removeItem(it)">Xóa</BaseButton></td>
              </tr>
              <tr class="kpi-group"><td /><td>Tổng cộng (A: quy đổi tối đa, B: quy đổi thực tế)</td><td /><td /><td class="r">{{ num(d.calc.A) }}</td><td /><td /><td /><td class="r">{{ num(d.calc.B) }}</td><td /><td v-if="d.can.edit" /></tr>
            </tbody>
          </table>
        </div>
        <BaseCard class="kpi-block">
          <div class="kpi-form">
            <label>Điểm tiêu chuẩn chung (tối đa {{ num(d.calc.config?.generalMax) }})<input v-if="d.can.edit" v-model="general" type="number" min="0" :max="d.calc.config?.generalMax" step="0.5" /><span v-else>{{ num(d.sheet.general_score) }}</span></label>
            <label class="kpi-wide">Ghi chú<textarea v-if="d.can.edit" v-model="note" rows="2" maxlength="4000" /><span v-else class="kpi-pre">{{ d.sheet.note || '—' }}</span></label>
          </div>
          <BaseButton v-if="d.can.edit" variant="secondary" size="sm" :loading="busy" @click="saveSheet">Lưu</BaseButton>
        </BaseCard>
        <div class="kpi-bar kpi-actions">
          <BaseButton v-if="d.can.submit" @click="step('submit', 'Gửi bảng cho lãnh đạo xác nhận?', 'Đã gửi.')">Gửi xác nhận</BaseButton>
          <BaseButton v-if="d.can.confirm" variant="ok" @click="step('confirm', 'Xác nhận bảng này?', 'Đã xác nhận.', 'optional')">Xác nhận</BaseButton>
          <BaseButton v-if="d.can.reopen" variant="warn" @click="step('reopen', 'Trả lại / rút lại bảng', 'Đã mở lại.', d.sheet.user_id === auth.user?.id && d.sheet.status === 'submitted' ? 'optional' : 'required')">Trả lại / rút lại</BaseButton>
          <BaseButton v-if="d.can.remove" variant="danger" @click="removeSheet">Xóa bảng</BaseButton>
        </div>
      </template>
    </StateView>

    <BaseModal :open="!!item" :title="item?.id ? 'Sửa công việc' : 'Thêm công việc'" width="680px" @close="item = null">
      <div v-if="item" class="kpi-form">
        <label class="kpi-wide">Lấy từ danh mục chuẩn<select v-model="item.catalog_id" @change="fromCatalog"><option :value="null">Không</option><option v-for="c in catalog" :key="c.id" :value="c.id">{{ c.code }} {{ c.name }}</option></select></label>
        <label class="kpi-wide">Tên công việc<input v-model="item.name" maxlength="500" /></label>
        <label class="kpi-wide">Kết quả đầu ra<textarea v-model="item.output" rows="2" maxlength="1000" /></label>
        <label>Loại<select v-model="item.work_type"><option v-for="(l, k) in d.work_types" :key="k" :value="k">{{ l }}</option></select></label>
        <label>Điểm chuẩn<input v-model="item.std_points" type="number" min="0" max="1000" /></label>
        <label>Hệ số độ khó (%)<input v-model="item.difficulty" type="number" min="1" max="1000" /></label>
        <label>Thời hạn<input v-model="item.due_date" type="date" /></label>
        <label>Ngày hoàn thành<input v-model="item.done_date" type="date" /></label>
        <label>Tiến độ % (tự tính khi đủ hai ngày)<input v-model="item.progress_pct" type="number" min="0" max="100" /></label>
        <label>Kết quả<select v-model="item.result_pct"><option :value="null">—</option><option v-for="(l, k) in d.result_labels" :key="k" :value="Number(k)">{{ k }}% · {{ l }}</option></select></label>
        <label class="kpi-check"><input v-model="item.outstanding" type="checkbox" /> Đề xuất điểm thưởng (nổi trội)</label>
        <label class="kpi-wide">Minh chứng<textarea v-model="item.evidence" rows="2" maxlength="3000" /></label>
        <p class="kpi-wide kpi-warn">Không đưa nội dung văn bản MẬT vào minh chứng.</p>
        <label class="kpi-wide">Ghi chú<textarea v-model="item.note" rows="2" maxlength="2000" /></label>
      </div>
      <template #footer>
        <BaseButton variant="secondary" @click="item = null">Hủy</BaseButton>
        <BaseButton :loading="busy" @click="saveItem">Lưu</BaseButton>
      </template>
    </BaseModal>
    <KpiConfirm ref="confirm" />
    <KpiProductSheetPrint :open="printOpen" :data="d" @close="printOpen = false" />
  </div>
</template>

<script setup>
import { onMounted, ref } from 'vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseCard from '@/components/ui/BaseCard.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import StatTile from '@/components/ui/StatTile.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import StateView from '@/components/shared/StateView.vue';
import KpiConfirm from './KpiConfirm.vue';
import KpiProductSheetPrint from './KpiProductSheetPrint.vue';
import { kpiApi } from '@/api/kpi';
import { useAuthStore } from '@/stores/auth';
import { fmtDate, fmtDateTime } from '@/utils/format';
import { SHEET_TONES, num, useKpiNav, useLoad, useRun } from './kpiShared';

const props = defineProps({ id: { type: Number, required: true } });
const auth = useAuthStore();
const go = useKpiNav();
const { busy, run, toast } = useRun();
const general = ref('');
const note = ref('');
const { data: d, view, load } = useLoad(async () => {
  const r = await kpiApi.sheet(props.id);
  general.value = r.sheet.general_score ?? '';
  note.value = r.sheet.note || '';
  return r;
});
const reload = () => load({ silent: true });
const item = ref(null);
const catalog = ref([]);
const confirm = ref(null);
const printOpen = ref(false);
const TEXT = ['name', 'output', 'work_type', 'std_points', 'difficulty', 'due_date', 'done_date', 'progress_pct', 'evidence', 'note'];

async function openItem(it) {
  item.value = { id: it?.id, catalog_id: it?.catalog_id ?? null, result_pct: it?.result_pct ?? null, outstanding: !!it?.outstanding };
  for (const k of TEXT) item.value[k] = it?.[k] ?? '';
  if (!it) item.value.work_type = 'regular';
  if (!catalog.value.length) {
    try { catalog.value = (await kpiApi.catalog({ active: 1 })).rows; } catch (e) { toast.push(e.message, 'danger'); }
  }
}
function fromCatalog() {
  const c = catalog.value.find((x) => x.id === item.value.catalog_id);
  if (c) Object.assign(item.value, { name: c.name, output: c.output || '', work_type: c.work_type, std_points: c.std_points, difficulty: c.difficulty });
}
async function saveItem() {
  const { id: iid, ...body } = item.value;
  if (!body.catalog_id) delete body.catalog_id;
  if (await run(() => (iid ? kpiApi.updateItem(props.id, iid, body) : kpiApi.createItem(props.id, body)), 'Đã lưu dòng.')) { item.value = null; reload(); }
}
function removeItem(it) {
  confirm.value.ask({ title: 'Xóa dòng công việc này?', danger: true, done: 'Đã xóa.', run: async () => { await kpiApi.deleteItem(props.id, it.id); await reload(); } });
}
async function importTasks() {
  let r;
  if (!(await run(async () => { r = await kpiApi.sheetAction(props.id, 'import-tasks'); }))) return;
  toast.push(`Đã thêm ${r.added}/${r.total} công việc có hạn trong quý.`, 'ok');
  reload();
}
async function saveSheet() {
  if (await run(() => kpiApi.updateSheet(props.id, { general_score: general.value, note: note.value }), 'Đã lưu.')) reload();
}
function step(action, title, done, reasonMode = 'none') {
  confirm.value.ask({ title, done, reasonMode, reasonLabel: 'Ghi chú / lý do', run: async (text) => { await kpiApi.sheetAction(props.id, action, { note: text }); await reload(); } });
}
function removeSheet() {
  confirm.value.ask({ title: 'Xóa bảng này?', danger: true, done: 'Đã xóa.', run: async () => { await kpiApi.deleteSheet(props.id); go({ tab: 'products' }); } });
}
onMounted(load);
</script>
