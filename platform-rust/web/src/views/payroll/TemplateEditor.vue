<template>
  <BaseModal :open="true" :title="templateId ? 'Sửa mẫu bảng lương' : 'Tạo mẫu bảng lương'" width="1100px" @close="askClose">
    <StateBlock :loading="loading" :error="loadError" label="Không tải được mẫu" @retry="load">
      <div class="field-row">
        <div class="field-group">
          <label for="tpl-name">Tên mẫu *</label>
          <NInput v-model:value="name" maxlength="200" :input-props="{ id: 'tpl-name' }" />
        </div>
        <div class="field-group">
          <label for="tpl-desc">Mô tả</label>
          <NInput v-model:value="description" maxlength="2000" :input-props="{ id: 'tpl-desc' }" />
        </div>
      </div>

      <!-- Tạo mới: chép từ mẫu dựng sẵn hoặc mẫu đã có -->
      <div v-if="!templateId" class="field-group">
        <label>Khởi tạo từ</label>
        <NSelect v-model:value="origin" :options="originOptions" />
        <span class="faint">Sau khi tạo, mở lại mẫu để chỉnh cột và hằng số.</span>
      </div>

      <template v-else>
        <div class="te-head"><strong>Cột ({{ columns.length }}/80)</strong><BaseButton size="sm" variant="secondary" @click="addColumn">Thêm cột</BaseButton></div>
        <div class="table-wrap">
          <table class="te-table">
            <thead>
              <tr><th>Mã</th><th>Tên cột</th><th>Kiểu</th><th>Nhóm</th><th>Công thức</th><th>Nguồn</th><th>Vai trò</th><th>Lên phiếu</th><th></th></tr>
            </thead>
            <tbody>
              <tr v-for="(c, i) in columns" :key="c._k">
                <td><NInput v-model:value="c.code" size="small" style="width: 120px" /></td>
                <td><NInput v-model:value="c.name" size="small" style="width: 170px" /></td>
                <td><NSelect v-model:value="c.kind" size="small" :options="kindOptions" style="width: 90px" /></td>
                <td><NSelect v-model:value="c.grp" size="small" :options="groupOptions" style="width: 120px" /></td>
                <td><NInput v-model:value="c.formula" size="small" style="width: 220px" placeholder="Trống = nhập tay" /></td>
                <td>
                  <NSelect :value="sourceValue(c)" size="small" :options="sourceOptions" :disabled="c.kind === 'text'" filterable clearable style="width: 190px" @update:value="(v) => (c.source = v)" />
                  <NInput v-if="isSum(c)" :value="c.source.slice(4)" size="small" placeholder="Mã cột ở kỳ nguồn" aria-label="Mã cột ở kỳ nguồn" style="width: 190px; margin-top: 4px" @update:value="(v) => (c.source = `sum:${v.trim().toUpperCase()}`)" />
                </td>
                <td><NSelect v-model:value="c.role" size="small" :options="roleOptions" clearable style="width: 150px" /></td>
                <td style="text-align: center"><NCheckbox v-model:checked="c.show_on_slip" /></td>
                <td class="te-ops">
                  <button type="button" aria-label="Chuyển lên" :disabled="i === 0" @click="move(i, -1)">↑</button>
                  <button type="button" aria-label="Chuyển xuống" :disabled="i === columns.length - 1" @click="move(i, 1)">↓</button>
                  <button type="button" aria-label="Xóa cột" @click="columns.splice(i, 1)">×</button>
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        <div class="te-head"><strong>Hằng số ({{ constants.length }}/40)</strong><BaseButton size="sm" variant="secondary" @click="addConstant">Thêm hằng số</BaseButton></div>
        <div class="table-wrap">
          <table class="te-table">
            <thead><tr><th>Mã</th><th>Tên</th><th>Giá trị / mức hiện hành</th><th>Liên kết cấu hình</th><th>Ghi chú</th><th></th></tr></thead>
            <tbody>
              <tr v-for="(c, i) in constants" :key="c._k">
                <td><NInput v-model:value="c.code" size="small" style="width: 140px" /></td>
                <td><NInput v-model:value="c.name" size="small" style="width: 200px" /></td>
                <td>
                  <NInput v-if="!c.source" v-model:value="c.value" size="small" style="width: 130px" :input-props="{ 'aria-label': 'Giá trị hằng số' }" />
                  <span v-else class="te-cfg tabular" title="Lấy từ cấu hình, không nhập tay">{{ cfgNow(c.source) }}</span>
                </td>
                <td><NSelect v-model:value="c.source" size="small" :options="cfgOptions" clearable style="width: 220px" /></td>
                <td><NInput v-model:value="c.note" size="small" style="width: 220px" /></td>
                <td class="te-ops"><button type="button" aria-label="Xóa hằng số" @click="constants.splice(i, 1)">×</button></td>
              </tr>
            </tbody>
          </table>
        </div>
      </template>

      <details v-if="templateId" class="te-help">
        <summary>Hướng dẫn viết công thức</summary>
        <p><b>Ba loại cột:</b> nhập tay, công thức (tự tính cho từng người), hệ thống (lấy từ hồ sơ nhân sự, chấm công, ứng lương, tham số hoặc cộng từ các kỳ nguồn — chọn ở cột "Nguồn").</p>
        <p>Viết theo mã cột và mã hằng số, ví dụ <code>ROUND(HSL * LCS, 0)</code>, <code>(A + B) * 8%</code>.</p>
        <p>Phép tính <code>+ - * /</code> (gõ được × ÷), ngoặc, phần trăm. So sánh <code>= &lt;&gt; &lt; &gt; &lt;= &gt;=</code> (đúng = 1, sai = 0).</p>
        <p>Hàm: <code>IF(điều_kiện, đúng, sai)</code>, <code>AND</code>, <code>OR</code>, <code>NOT</code>, <code>SUM</code>, <code>MIN</code>, <code>MAX</code>, <code>ABS</code>, <code>ROUND(x, n)</code> (n = -3 là làm tròn hàng nghìn), <code>ROUNDUP</code>, <code>ROUNDDOWN</code>, <code>THUE_TNCN(thu_nhập_tính_thuế)</code> (theo biểu lũy tiến ở tham số).</p>
        <p>Tên tiếng Việt: <code>NEU</code>, <code>VA</code>, <code>HOAC</code>, <code>KHONG</code>, <code>TONG</code>, <code>LAMTRON</code>, <code>LAMTRONLEN</code>, <code>LAMTRONXUONG</code>.</p>
        <p>Ô số để trống được tính là 0; chia cho 0 báo lỗi tại ô đó; không được tham chiếu vòng.</p>
        <p><b>Hằng số liên kết cấu hình</b> không nhập được giá trị: cột "Giá trị / mức hiện hành" hiện mức đang áp dụng hôm nay, còn khi tính lương hệ thống lấy mức đúng theo tháng của kỳ.</p>
        <p><b>Vai trò cột</b> (mỗi vai trò một cột) dùng cho quyết toán thuế năm, thu nhập năm và tệp chuyển khoản. <b>Hằng số liên kết cấu hình</b> tự lấy theo tháng của kỳ lương.</p>
      </details>

      <div v-if="trial" class="te-trial">
        <div class="te-head"><strong>Tính thử (số giả định, không lưu)</strong><BaseButton size="sm" variant="secondary" :loading="busy" @click="runTrial">Tính</BaseButton></div>
        <div class="te-inputs">
          <label v-for="c in inputCols" :key="c._k">
            <span>{{ c.name || c.code }}</span>
            <NInput v-model:value="sample[c.code]" size="small" inputmode="decimal" />
          </label>
        </div>
        <p v-if="!inputCols.length" class="faint">Mẫu không có cột nhập số.</p>
        <table v-if="trialResult" class="te-table">
          <thead><tr><th>Cột công thức</th><th>Kết quả</th></tr></thead>
          <tbody>
            <tr v-for="c in formulaCols" :key="c._k">
              <td>{{ c.name }} ({{ c.code }})</td>
              <td v-if="trialResult.errors && trialResult.errors[c.code.toUpperCase()]" class="te-err">{{ trialResult.errors[c.code.toUpperCase()] }}</td>
              <td v-else class="tabular">{{ fmtVal(trialResult.calc ? trialResult.calc[c.code.toUpperCase()] : null, c.kind) }}</td>
            </tr>
          </tbody>
        </table>
      </div>

      <div v-if="saveErrors.length" class="error-banner" role="alert" style="margin-top: 10px">
        <div>
          <strong>Chưa lưu được — {{ saveErrors.length }} lỗi:</strong>
          <div v-for="(e, i) in saveErrors" :key="i">{{ e.message }}</div>
        </div>
      </div>
      <div v-if="checked" :class="checked.ok ? 'info-banner' : 'error-banner'" role="status" style="margin-top: 10px">
        <div>
          <div v-if="checked.ok">Định nghĩa hợp lệ. Thứ tự tính: {{ (checked.order || []).join(' → ') || '—' }}</div>
          <div v-for="(e, i) in checked.errors" :key="i">{{ e.message }}</div>
        </div>
      </div>
      <div v-if="saveError" class="error-banner" role="alert" style="margin-top: 10px"><span>{{ saveError }}</span></div>
    </StateBlock>

    <template #footer>
      <span v-if="dirty" class="faint">Có thay đổi chưa lưu</span>
      <BaseButton variant="ghost" @click="askClose">Đóng</BaseButton>
      <BaseButton v-if="templateId" variant="secondary" @click="trial = !trial">{{ trial ? 'Ẩn tính thử' : 'Tính thử' }}</BaseButton>
      <BaseButton v-if="templateId" variant="danger" :loading="busy" @click="confirmDelete = true">Xóa mẫu</BaseButton>
      <BaseButton v-if="templateId" variant="secondary" :loading="busy" @click="validate">Kiểm tra công thức</BaseButton>
      <BaseButton :loading="busy" :disabled="!name.trim()" @click="save">{{ templateId ? 'Lưu mẫu' : 'Tạo mẫu' }}</BaseButton>
    </template>
  </BaseModal>

  <ConfirmModal
    :open="confirmDelete"
    title="Xóa mẫu bảng lương"
    message="Xóa mẫu này? Các kỳ lương đã lập vẫn giữ định nghĩa riêng."
    ok-text="Xóa mẫu"
    danger
    :loading="busy"
    @close="confirmDelete = false"
    @confirm="remove"
  />
  <ConfirmModal
    :open="confirmLeave"
    title="Bỏ thay đổi chưa lưu"
    message="Mẫu có thay đổi chưa lưu. Đóng và bỏ các thay đổi này?"
    ok-text="Bỏ thay đổi"
    danger
    @close="confirmLeave = false"
    @confirm="$emit('close')"
  />
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue';
import { NCheckbox, NInput, NSelect } from 'naive-ui';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import ConfirmModal from '@/components/shared/ConfirmModal.vue';
import StateBlock from './StateBlock.vue';
import { usePayroll } from './payrollApi';
import { GROUPS, KIND_LABEL, errInfo, fmtVal } from './payrollUtil';

const props = defineProps({
  templateId: { type: Number, default: null },
  templates: { type: Array, default: () => [] }
});
const emit = defineEmits(['close', 'saved']);
const pr = usePayroll();

const name = ref('');
const description = ref('');
const origin = ref('blank');
const columns = ref([]);
const constants = ref([]);
const catalog = ref({ groups: [], roles: {}, presets: [] });
const loading = ref(false);
const loadError = ref(null);
const busy = ref(false);
const saveError = ref('');
const checked = ref(null);
const confirmDelete = ref(false);
let seq = 0;

const kindOptions = Object.entries(KIND_LABEL).filter(([k]) => k !== 'rate').map(([value, label]) => ({ value, label }));
const groupOptions = GROUPS.map(([value, label]) => ({ value, label }));
const roleOptions = computed(() => Object.entries(catalog.value.roles || {}).map(([value, label]) => ({ value, label })));
const sourceOptions = computed(() =>
  (catalog.value.groups || []).map((g) => ({
    type: 'group',
    key: g.key,
    label: g.label,
    children: g.items.map((i) => ({ value: i.key, label: i.available ? i.label : `${i.label} (chưa sẵn sàng)` }))
  }))
);
const isSum = (c) => typeof c.source === 'string' && c.source.startsWith('sum:');
const sourceValue = (c) => (isSum(c) ? 'sum:' : c.source);
const cfgOptions = computed(() => ((catalog.value.groups || []).find((g) => g.key === 'cfg')?.items || []).map((i) => ({ value: i.key, label: i.label })));

// Hằng số đã liên kết cấu hình thì giá trị do cấu hình quyết định theo tháng của kỳ lương, nên ô nhập
// bị khóa và thay bằng mức hiện hành (`config_values`, máy chủ giải theo ngày hôm nay).
const configValues = ref({});
function cfgNow(key) {
  const v = configValues.value ? configValues.value[key] : undefined;
  if (v === null || v === undefined) return 'chưa cấu hình';
  return new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 4 }).format(v);
}
const originOptions = computed(() => [
  { value: 'blank', label: 'Mẫu trống' },
  ...(catalog.value.presets || []).map((p) => ({ value: `preset:${p.key}`, label: `Mẫu dựng sẵn: ${p.name} (${p.columns} cột)` })),
  ...props.templates.map((t) => ({ value: `copy:${t.id}`, label: `Sao chép: ${t.name}` }))
]);

const str = (v) => (v === null || v === undefined ? '' : String(v));

async function load() {
  loading.value = true;
  loadError.value = null;
  try {
    catalog.value = await pr.get('/sources');
    if (props.templateId) {
      const t = await pr.get(`/templates/${props.templateId}`);
      name.value = t.name || '';
      description.value = t.description || '';
      columns.value = (t.columns || []).map((c) => ({ ...c, formula: str(c.formula), source: c.source || null, role: c.role || null, show_on_slip: !!c.show_on_slip, _k: ++seq }));
      constants.value = (t.constants || []).map((c) => ({ ...c, value: str(c.value).replace('.', ','), source: c.source || null, note: str(c.note), _k: ++seq }));
      configValues.value = t.config_values || {};
      checked.value = t.errors?.length ? { ok: false, errors: t.errors } : null;
      baseline.value = JSON.stringify(payload());
    }
  } catch (e) {
    loadError.value = errInfo(e);
  } finally {
    loading.value = false;
  }
}

function addColumn() {
  columns.value.push({ code: '', name: '', kind: 'money', grp: 'income', formula: '', source: null, role: null, show_on_slip: true, note: null, _k: ++seq });
}
function addConstant() {
  constants.value.push({ code: '', name: '', value: '', source: null, note: '', _k: ++seq });
}
function move(i, d) {
  const [x] = columns.value.splice(i, 1);
  columns.value.splice(i + d, 0, x);
}
function payload() {
  return {
    name: name.value.trim(),
    description: description.value.trim(),
    columns: columns.value.map(({ _k, ...c }) => c),
    constants: constants.value.map(({ _k, ...c }) => c)
  };
}

async function run(fn) {
  busy.value = true;
  saveError.value = '';
  saveErrors.value = [];
  try {
    await fn();
  } catch (e) {
    const list = e?.details?.errors;
    if (Array.isArray(list) && list.length) saveErrors.value = list;
    else saveError.value = e?.message || 'Thao tác không thành công';
  } finally {
    busy.value = false;
  }
}
const validate = () => run(async () => { checked.value = await pr.post('/templates/validate', payload()); });
const save = () => run(async () => {
  if (props.templateId) {
    await pr.put(`/templates/${props.templateId}`, payload());
    pr.toast.push('Đã lưu mẫu bảng lương', 'ok');
  } else {
    const [kind, ref_] = origin.value.split(':');
    const body = { name: name.value.trim(), description: description.value.trim() };
    if (kind === 'preset') body.preset = ref_;
    if (kind === 'copy') body.copy_from = Number(ref_);
    await pr.post('/templates', body);
    pr.toast.push('Đã tạo mẫu bảng lương', 'ok');
  }
  emit('saved');
});
const baseline = ref('');
const dirty = computed(() => (props.templateId ? !!baseline.value && JSON.stringify(payload()) !== baseline.value : !!(name.value.trim() || description.value.trim())));
const saveErrors = ref([]);
const confirmLeave = ref(false);
function askClose() {
  if (dirty.value) confirmLeave.value = true;
  else emit('close');
}
function onBeforeUnload(e) {
  if (!dirty.value) return;
  e.preventDefault();
  e.returnValue = '';
}
window.addEventListener('beforeunload', onBeforeUnload);
onBeforeUnmount(() => window.removeEventListener('beforeunload', onBeforeUnload));

// ── Tính thử ──
const trial = ref(false);
const sample = reactive({});
const trialResult = ref(null);
const inputCols = computed(() => columns.value.filter((c) => c.code && !String(c.formula || '').trim() && c.kind !== 'text'));
const formulaCols = computed(() => columns.value.filter((c) => c.code && String(c.formula || '').trim()));
const runTrial = () => run(async () => {
  const values = Object.fromEntries(inputCols.value.map((c) => [c.code.toUpperCase(), String(sample[c.code] ?? '').trim()]));
  const res = await pr.post('/templates/validate', { ...payload(), sample: values });
  checked.value = res;
  trialResult.value = res?.sample || null;
});

const remove = () => run(async () => {
  await pr.del(`/templates/${props.templateId}`);
  confirmDelete.value = false;
  pr.toast.push('Đã xóa mẫu bảng lương', 'ok');
  emit('saved');
});

onMounted(load);
</script>

<style scoped>
.te-help { margin-top: 12px; font-size: 13px; }
.te-help summary { cursor: pointer; font-weight: 700; }
.te-inputs { display: grid; grid-template-columns: repeat(auto-fill, minmax(180px, 1fr)); gap: 8px; margin-bottom: 10px; font-size: 12.5px; }
.te-err { color: var(--danger); }
.te-head { display: flex; justify-content: space-between; align-items: center; margin: 14px 0 6px; }
.te-table { border-collapse: collapse; font-size: 12.5px; }
.te-table th { text-align: left; padding: 4px; color: var(--ink-soft); }
.te-table td { padding: 3px 4px; vertical-align: middle; }
.te-cfg {
  display: inline-block;
  width: 130px;
  font-size: 13px;
  color: var(--ink-soft);
}
.te-ops { white-space: nowrap; }
.te-ops button { border: 1px solid var(--border); background: var(--surface); color: var(--ink); border-radius: var(--r-xs); margin-right: 3px; min-width: 24px; }
</style>
