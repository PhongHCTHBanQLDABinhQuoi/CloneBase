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
onMounted(load);
</script>
