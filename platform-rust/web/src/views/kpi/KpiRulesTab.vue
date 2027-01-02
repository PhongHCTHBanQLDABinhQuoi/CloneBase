<template>
  <div>
    <BaseCard class="kpi-block">
      <h3>Mức xếp loại — {{ meta.version }}</h3>
      <p v-for="k in meta.rankOrder" :key="k"><b>{{ meta.ranks[k].label }}</b> — {{ meta.ranks[k].range }} · TNTT {{ meta.ranks[k].tntt }}%</p>
    </BaseCard>
    <BaseCard class="kpi-block">
      <h3>Mẫu phiếu</h3>
      <select v-model="formCode" aria-label="Mẫu phiếu" class="kpi-select"><option v-for="(f, k) in meta.forms" :key="k" :value="k">{{ f.name }}</option></select>
      <p v-for="c in meta.forms[formCode]?.criteria || []" :key="c.key">{{ c.no }}. {{ c.label }} <span class="faint">— tối đa {{ num(c.max) }} · nhóm {{ c.group }}</span></p>
    </BaseCard>
    <BaseCard class="kpi-block">
      <h3>Danh mục hành vi vi phạm</h3>
      <input v-model="q" type="search" placeholder="Tìm hành vi..." aria-label="Tìm hành vi" />
      <p v-for="c in catalog" :key="c.code">{{ c.label }} <span class="faint">— trừ {{ c.points === 'full' ? 'toàn bộ điểm tiêu chí' : num(c.points) }}{{ c.min ? ' trở lên' : '' }}</span></p>
    </BaseCard>

    <StateView :state="view.state" :message="view.message" @retry="load">
      <template v-if="data">
        <BaseCard class="kpi-block">
          <h3>Cấu hình đánh giá năm, ma trận 9 ô, quy đổi sản phẩm</h3>
          <fieldset :disabled="!data.perms.manage" class="kpi-form">
            <label v-for="x in fields" :key="x.path">{{ x.label }}<input v-model="form[x.path]" type="number" step="any" /></label>
            <label>Điểm năm tính theo<select v-model="form['annual.basis']"><option value="quarters">Các quý</option><option value="months">Các tháng</option></select></label>
            <label>Cơ sở tính tỷ lệ xuất sắc<select v-model="form['annual.capBase']"><option value="HTT_UP">Hoàn thành tốt trở lên</option><option value="HTT">Hoàn thành tốt</option></select></label>
            <label class="kpi-check"><input v-model="form['annual.noHtxsIfQuarterKht']" type="checkbox" /> Có quý không hoàn thành thì không xếp xuất sắc</label>
            <label class="kpi-check"><input v-model="form['annual.disciplineKht']" type="checkbox" /> Bị kỷ luật thì xếp không hoàn thành</label>
            <div class="kpi-wide">
              <b>Tiến độ theo số ngày làm việc chậm</b>
              <div v-for="(l, i) in late" :key="i" class="kpi-bar">
                <input v-model="l.max" type="number" placeholder="Chậm tối đa (ngày)" :disabled="i === late.length - 1" aria-label="Số ngày chậm tối đa" />
                <input v-model="l.pct" type="number" placeholder="Tiến độ %" aria-label="Tiến độ phần trăm" />
              </div>
            </div>
          </fieldset>
          <p v-for="(n, k) in data.notes" :key="k" class="faint">{{ n }}</p>
          <BaseButton v-if="data.perms.manage" :loading="busy" @click="save">Lưu cấu hình</BaseButton>
        </BaseCard>
      </template>
    </StateView>

    <BaseCard v-if="meta.perms.manage" class="kpi-block">
      <h3>Nhắc việc</h3>
      <p class="faint">Gửi thông báo nhắc nộp phiếu và các mốc thời hạn theo ngày chọn.</p>
      <div class="kpi-bar">
        <input v-model="remindDate" type="date" aria-label="Ngày nhắc" />
        <BaseButton variant="secondary" size="sm" @click="remind">Chạy nhắc việc</BaseButton>
      </div>
    </BaseCard>
    <BaseCard v-if="meta.perms.manage && quyChe" class="kpi-block">
      <h3>Quy chế đánh giá của cơ quan</h3>
      <p class="faint">
        Bộ tiêu chí, bộ biểu mẫu và mã xếp loại đang dùng:
        <strong>{{ quyChe.nguon }}</strong> — {{ quyChe.soBieuMau }} biểu mẫu,
        {{ quyChe.soTieuChi }} tiêu chí, {{ quyChe.soXepLoai }} mã xếp loại
        (bản {{ quyChe.phienBan }}).
      </p>
      <p class="faint">
        Cơ quan có quy chế riêng thì nạp tệp JSON của mình vào đây.
        Nạp hoặc gỡ chỉ có hiệu lực <strong>sau khi khởi động lại phần mềm</strong>,
        để không phiếu nào đang chấm dở bị đổi thang điểm giữa chừng.
      </p>
      <div class="kpi-bar">
        <input ref="oTep" type="file" accept="application/json,.json" aria-label="Tệp quy chế" @change="chonTep" />
        <BaseButton v-if="quyChe.coTepRieng" variant="secondary" size="sm" @click="goQuyChe">
          Gỡ quy chế riêng
        </BaseButton>
      </div>
    </BaseCard>
    <KpiConfirm ref="confirm" />
  </div>
</template>

<script setup>
import { computed, onMounted, reactive, ref } from 'vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseCard from '@/components/ui/BaseCard.vue';
import StateView from '@/components/shared/StateView.vue';
import KpiConfirm from './KpiConfirm.vue';
import { kpiApi } from '@/api/kpi';
import { normText, todayIso } from '@/utils/format';
import { num, useLoad, useRun } from './kpiShared';

const props = defineProps({ meta: { type: Object, required: true } });
const { busy, run, toast } = useRun();
const formCode = ref(Object.keys(props.meta.forms || {})[0] || '');
const q = ref('');
const catalog = computed(() => (props.meta.catalog || []).filter((c) => !q.value || normText(c.label).includes(normText(q.value))));

const R = { HTXS: 'xuất sắc', HTT: 'tốt', HT: 'hoàn thành' };
const thresholds = (base, name) => Object.entries(R).map(([k, l]) => ({ path: `${base}.${k}`, label: `${name}: ngưỡng ${l}` }));
const fields = [
  ...thresholds('annual.thresholds', 'Năm'),
  { path: 'annual.htxsCapPercent', label: 'Tỷ lệ tối đa xuất sắc (%)' },
  { path: 'matrix.perfHigh', label: 'Ma trận: hiệu suất cao từ' },
  { path: 'matrix.perfMid', label: 'Ma trận: hiệu suất trung bình từ' },
  { path: 'product.weights.progress', label: 'Tỷ trọng tiến độ (%)' },
  { path: 'product.weights.result', label: 'Tỷ trọng kết quả (%)' },
  { path: 'product.kpiMax', label: 'Điểm KPI tối đa' },
  { path: 'product.generalMax', label: 'Điểm tiêu chuẩn chung tối đa' },
  { path: 'product.bonusPerItemPct', label: 'Thưởng mỗi việc (%)' },
  { path: 'product.bonusCapPct', label: 'Trần thưởng (%)' },
  { path: 'product.bonusCapPoints', label: 'Trần thưởng (điểm)' },
  { path: 'product.exceedMinPct', label: 'Tỷ lệ vượt mức tối thiểu (%)' },
  { path: 'product.lateMaxPctForHT', label: 'Tỷ lệ chậm tối đa để hoàn thành (%)' },
  { path: 'product.defaultStdPoints', label: 'Điểm chuẩn mặc định' },
  { path: 'product.defaultDifficulty', label: 'Độ khó mặc định (%)' },
  ...thresholds('product.thresholds', 'Sản phẩm')
];
const EXTRA = ['annual.basis', 'annual.capBase', 'annual.noHtxsIfQuarterKht', 'annual.disciplineKht'];
const form = reactive({});
const late = ref([]);
const at = (obj, path) => path.split('.').reduce((o, k) => o?.[k], obj);

const { data, view, load } = useLoad(async () => {
  const r = await kpiApi.extMeta();
  for (const p of [...fields.map((x) => x.path), ...EXTRA]) form[p] = at(r.config, p);
  late.value = (r.config.product.progressByLate || []).map((l) => ({ max: l.max ?? '', pct: l.pct }));
  return r;
});

async function save() {
  const body = {};
  for (const p of [...fields.map((x) => x.path), ...EXTRA]) {
    const keys = p.split('.');
    const last = keys.pop();
    keys.reduce((o, k) => (o[k] ||= {}), body)[last] = form[p];
  }
  body.product.progressByLate = late.value.map((l) => ({ max: l.max === '' ? null : l.max, pct: l.pct }));
  if (await run(() => kpiApi.saveConfig(body), 'Đã lưu cấu hình.')) load({ silent: true });
}
const remindDate = ref(todayIso());
const confirm = ref(null);
function remind() {
  confirm.value.ask({
    title: 'Gửi thông báo nhắc việc?',
    message: `Người liên quan sẽ nhận thông báo theo mốc của ngày ${remindDate.value}.`,
    run: async () => {
      const r = await kpiApi.runReminders(remindDate.value);
      toast.push(`Đã nhắc: ${r.drafts} phiếu chưa nộp, ${r.hr} thông báo cho HCTH.`, 'ok');
    }
  });
}
const quyChe = ref(null);
const oTep = ref(null);
async function napQuyChe() {
  try {
    quyChe.value = await kpiApi.quyChe();
  } catch {
    quyChe.value = null; // không có quyền hoặc cổng Node: ẩn hẳn khối, không báo lỗi rối mắt
  }
}
async function chonTep(e) {
  const f = e.target.files && e.target.files[0];
  if (!f) return;
  let noiDung;
  try {
    noiDung = JSON.parse(await f.text());
  } catch (err) {
    toast.push(`Tệp không phải JSON hợp lệ: ${err.message}`, 'err');
    if (oTep.value) oTep.value.value = '';
    return;
  }
  confirm.value.ask({
    title: 'Nạp quy chế riêng của cơ quan?',
    message: 'Quy chế hiện tại sẽ được thay. Phải khởi động lại phần mềm thì bộ mới có hiệu lực.',
    run: async () => {
      const r = await kpiApi.napQuyChe(noiDung);
      toast.push(r.ghiChu, 'ok');
      if (oTep.value) oTep.value.value = '';
      await napQuyChe();
    }
  });
}
function goQuyChe() {
  confirm.value.ask({
    title: 'Gỡ quy chế riêng?',
    message: 'Cơ quan sẽ quay về quy chế mặc định sau khi khởi động lại phần mềm.',
    run: async () => {
      const r = await kpiApi.goQuyChe();
      toast.push(r.ghiChu, 'ok');
      await napQuyChe();
    }
  });
}
onMounted(() => {
  load();
  napQuyChe();
});
</script>
