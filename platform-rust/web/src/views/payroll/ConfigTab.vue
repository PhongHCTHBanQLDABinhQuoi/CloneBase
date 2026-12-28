<template>
  <div class="cfg">
    <!-- Mẫu bảng lương (chỉ người lập bảng lương) -->
    <BaseCard v-if="perms.manage">
      <div class="card-head">
        <div>
          <h3 class="sec-h">Mẫu bảng lương</h3>
          <p class="faint" style="margin: 2px 0 0">Mẫu định nghĩa các cột, công thức và hằng số của bảng lương. Bấm vào một mẫu để xem chi tiết.</p>
        </div>
        <BaseButton size="sm" @click="editor = { id: null }">Tạo mẫu</BaseButton>
      </div>
      <StateBlock :loading="tplLoading" :error="tplError" label="Không tải được mẫu bảng lương" :skeleton-count="2" @retry="loadTemplates">
        <EmptyState v-if="!templates.length" icon="table" title="Chưa có mẫu bảng lương" description="Cần ít nhất một mẫu để lập kỳ lương." />
        <DataTable v-else :columns="tplColumns" :rows="templates" :selected-key="tplOpen && tpl ? tpl.id : null" @row-click="openTemplate">
          <template #cell-name="{ row }">
            <div class="cell-primary">{{ row.name }}</div>
            <div class="faint tpl-desc">{{ row.description || '—' }}</div>
          </template>
          <template #cell-column_count="{ row }"><span class="tabular">{{ row.column_count ?? '—' }}</span></template>
          <template #cell-constant_count="{ row }"><span class="tabular">{{ row.constant_count ?? '—' }}</span></template>
          <template #cell-period_count="{ row }"><span class="tabular">{{ row.period_count ?? '—' }}</span></template>
        </DataTable>
      </StateBlock>
    </BaseCard>

    <!-- Xác thực lại trước khi xem phiếu lương của mình -->
    <BaseCard v-if="reauth">
      <label class="reauth-row">
        <input type="checkbox" :checked="reauth.required" :disabled="!reauth.can_edit || reauthSaving" @change="saveReauth($event.target.checked)" />
        <span>Yêu cầu nhập lại mật khẩu trước khi mỗi người xem số liệu lương của mình</span>
      </label>
    </BaseCard>

    <!-- Tham số lương, bảo hiểm, thuế -->
    <BaseCard>
      <div class="card-head">
        <div>
          <h3 class="sec-h">Tham số lương, bảo hiểm, thuế TNCN</h3>
          <p class="faint" style="margin: 2px 0 0">
            Giá trị đang áp dụng<template v-if="cfg && cfg.current"> tại ngày {{ fmtDate(cfg.current.date) }}</template>. Kỳ lương dùng mức có ngày áp dụng gần nhất trước ngày đầu tháng của kỳ.
          </p>
        </div>
        <div style="display: flex; gap: 8px; align-items: center">
          <StatusChip v-if="cfg" :tone="cfg.customized ? 'accent' : 'todo'">{{ cfg.customized ? 'Đã tùy chỉnh' : 'Giá trị mặc định' }}</StatusChip>
          <BaseButton v-if="cfg && cfg.can_edit" size="sm" variant="secondary" @click="paramsOpen = true">Sửa tham số</BaseButton>
        </div>
      </div>
      <StateBlock :loading="cfgLoading" :error="cfgError" label="Không tải được tham số" :skeleton-count="3" @retry="loadConfig">
        <template v-if="cfg">
          <p v-if="cfg.updated_at" class="faint" style="margin: 0 0 10px">Cập nhật lần cuối {{ fmtDateTime(cfg.updated_at) }}<template v-if="cfg.updated_by_name"> bởi {{ cfg.updated_by_name }}</template>.</p>
          <div class="table-wrap">
            <table class="mini-table">
              <thead>
                <tr><th>Tham số</th><th class="num">Giá trị hiện hành</th><th>Áp dụng từ</th><th>Căn cứ</th></tr>
              </thead>
              <tbody>
                <tr v-for="it in cfg.items || []" :key="it.key">
                  <td>
                    <strong>{{ it.name }}</strong>
                    <div v-if="(it.versions || []).length > 1" class="faint">{{ it.versions.length }} mốc áp dụng theo thời gian</div>
                  </td>
                  <td class="num nowrap">{{ cfgValue(it) }}</td>
                  <td class="tabular nowrap">{{ fmtDate(basisOf(it.key).from) }}</td>
                  <td class="basis">{{ basisOf(it.key).basis || '—' }}</td>
                </tr>
              </tbody>
            </table>
          </div>

          <div v-for="t in taxVersions" :key="t.from" class="tax-box">
            <div class="sec-kicker">
              Biểu thuế lũy tiến từng phần (thu nhập tính thuế/tháng) — áp dụng từ {{ fmtDate(t.from) }}
              <StatusChip v-if="curTax && t.from === curTax.from" tone="done">Đang áp dụng</StatusChip>
            </div>
            <div class="bracket-row">
              <div v-for="(b, i) in t.brackets || []" :key="i" class="bracket">
                <span class="meta-k">Bậc {{ i + 1 }}</span>
                <span class="tabular">{{ b.to === null || b.to === undefined ? 'Phần còn lại' : `Đến ${fmtMoney(b.to)}` }}</span>
                <strong class="tabular">{{ fmtVal(b.rate, 'rate') }}</strong>
              </div>
            </div>
            <p v-if="t.basis" class="faint" style="margin: 8px 0 0">{{ t.basis }}</p>
          </div>

          <div v-if="cfg.signers" class="tax-box">
            <div class="sec-kicker">Chức danh ký trên bảng lương in</div>
            <div class="bracket-row">
              <div class="bracket"><span class="meta-k">{{ cfg.signers.preparer_title || 'Người lập' }}</span><span>Người lập kỳ lương</span></div>
              <div class="bracket"><span class="meta-k">{{ cfg.signers.accountant_title || 'Kế toán' }}</span><span>{{ cfg.signers.accountant_name || '—' }}</span></div>
              <div class="bracket"><span class="meta-k">{{ cfg.signers.head_title || 'Thủ trưởng đơn vị' }}</span><span>{{ cfg.signers.head_name || '—' }}</span></div>
            </div>
          </div>
        </template>
      </StateBlock>
    </BaseCard>

    <!-- Chi tiết mẫu bảng lương -->
    <DetailDrawer :open="tplOpen" :width="680" @close="tplOpen = false">
      <template #header>
        <div>
          <h3 class="drawer-h">{{ tpl ? tpl.name : 'Mẫu bảng lương' }}</h3>
          <div v-if="tpl" class="faint" style="margin-top: 4px">{{ (tpl.columns || []).length }} cột · {{ (tpl.constants || []).length }} hằng số</div>
        </div>
      </template>
      <StateBlock :loading="tplDetailLoading" :error="tplDetailError" label="Không tải được mẫu bảng lương" :skeleton-count="4" :skeleton-height="44" @retry="openTemplate(tplRow)">
        <template v-if="tpl">
          <p v-if="tpl.description" class="tpl-full-desc">{{ tpl.description }}</p>
          <div v-if="(tpl.errors || []).length" class="error-banner" role="alert" style="margin-bottom: 14px">
            <div>
              <strong>Mẫu đang có lỗi định nghĩa:</strong>
              <div v-for="(e, i) in tpl.errors" :key="i">{{ e.message || e }}</div>
            </div>
          </div>

          <div class="sec-kicker">Cột của bảng lương</div>
          <div class="table-wrap">
            <table class="mini-table">
              <thead>
                <tr><th>Cột</th><th>Kiểu · Nhóm</th><th>Cách lấy giá trị</th><th>Trên phiếu</th></tr>
              </thead>
              <tbody>
                <tr v-for="c in tpl.columns || []" :key="c.code">
                  <td>
                    <strong>{{ c.name }}</strong>
                    <div class="mono">{{ c.code }}</div>
                    <div v-if="c.role" class="faint">Vai trò: {{ ROLE_LABEL[c.role] || c.role }}</div>
                  </td>
                  <td class="nowrap">{{ KIND_LABEL[c.kind] || c.kind }} · {{ groupLabel(c.grp) }}</td>
                  <td>
                    <span v-if="c.source" class="faint">Dữ liệu hệ thống: <span class="mono">{{ c.source }}</span></span>
                    <code v-else-if="c.formula" class="formula">{{ c.formula }}</code>
                    <span v-else class="faint">Nhập tay</span>
                  </td>
                  <td>{{ c.show_on_slip ? 'Có' : 'Không' }}</td>
                </tr>
              </tbody>
            </table>
          </div>

          <div class="sec-kicker" style="margin-top: 18px">Hằng số</div>
          <div v-if="(tpl.constants || []).length" class="table-wrap">
            <table class="mini-table">
              <thead>
                <tr><th>Hằng số</th><th class="num">Giá trị</th><th>Ghi chú</th></tr>
              </thead>
              <tbody>
                <tr v-for="c in tpl.constants" :key="c.code">
                  <td><strong>{{ c.name }}</strong><div class="mono">{{ c.code }}</div></td>
                  <td class="num nowrap">{{ fmtVal(c.value, 'coef') }}</td>
                  <td class="basis">{{ c.source ? 'Liên kết cấu hình tham số. ' : '' }}{{ c.note || (c.source ? '' : '—') }}</td>
                </tr>
              </tbody>
            </table>
          </div>
          <p v-else class="faint">Mẫu này không dùng hằng số.</p>
        </template>
      </StateBlock>
      <template #footer>
        <BaseButton v-if="tpl" size="sm" @click="editTemplate">Sửa mẫu</BaseButton>
      </template>
    </DetailDrawer>

    <TemplateEditor v-if="editor" :template-id="editor.id" :templates="templates" @close="editor = null" @saved="onTemplateSaved" />
    <ParamsEditor v-if="paramsOpen && cfg" :config="cfg" @close="paramsOpen = false" @saved="onParamsSaved" />
  </div>
</template>

<script setup>
import { computed, inject, onMounted, ref, watch } from 'vue';
import BaseCard from '@/components/ui/BaseCard.vue';
import DataTable from '@/components/ui/DataTable.vue';
import DetailDrawer from '@/components/ui/DetailDrawer.vue';
import EmptyState from '@/components/ui/EmptyState.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import StateBlock from './StateBlock.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import TemplateEditor from './TemplateEditor.vue';
import ParamsEditor from './ParamsEditor.vue';
import { PAYROLL_STORE, usePayroll } from './payrollApi';
import { KIND_LABEL, ROLE_LABEL, errInfo, fmtDate, fmtDateTime, fmtMoney, fmtVal, groupLabel, isBlank } from './payrollUtil';

const pr = usePayroll();
const perms = pr.perms;
const store = inject(PAYROLL_STORE);

// ── Tham số ────────────────────────────────────────────────────────────────
const cfg = ref(null);
const cfgLoading = ref(false);
const cfgError = ref(null);

const curTax = computed(() => cfg.value?.current?.tax || null);
const taxVersions = computed(() => [...(cfg.value?.tax || [])].sort((a, b) => String(b.from).localeCompare(String(a.from))));
function basisOf(key) {
  return cfg.value?.current?.basis?.[key] || {};
}
function cfgValue(it) {
  const v = cfg.value?.current?.values?.[it.key];
  if (isBlank(v)) return '—';
  if (it.kind === 'rate') return fmtVal(v, 'rate');
  const text = it.kind === 'money' ? fmtMoney(v) : fmtVal(v, 'coef');
  return it.unit ? `${text} ${it.unit}` : text;
}
async function loadConfig() {
  cfgLoading.value = true;
  cfgError.value = null;
  try {
    cfg.value = await pr.get('/config');
  } catch (e) {
    cfgError.value = errInfo(e);
    cfg.value = null;
  } finally {
    cfgLoading.value = false;
  }
}

// ── Mẫu bảng lương ─────────────────────────────────────────────────────────
const tplColumns = [
  { key: 'name', label: 'Mẫu bảng lương' },
  { key: 'column_count', label: 'Số cột', align: 'right', width: '100px' },
  { key: 'constant_count', label: 'Hằng số', align: 'right', width: '100px' },
  { key: 'period_count', label: 'Kỳ đã lập', align: 'right', width: '110px' }
];
const templates = ref([]);
const tplLoading = ref(false);
const tplError = ref(null);
const tplOpen = ref(false);
const tplRow = ref(null);
const tpl = ref(null);
const tplDetailLoading = ref(false);
const tplDetailError = ref(null);

async function loadTemplates() {
  if (!perms.value.manage) return;
  tplLoading.value = true;
  tplError.value = null;
  try {
    const res = await pr.get('/templates');
    templates.value = Array.isArray(res) ? res : [];
  } catch (e) {
    tplError.value = errInfo(e);
    templates.value = [];
  } finally {
    tplLoading.value = false;
  }
}
async function openTemplate(row) {
  if (!row) return;
  tplRow.value = row;
  tplOpen.value = true;
  tplDetailLoading.value = true;
  tplDetailError.value = null;
  tpl.value = null;
  try {
    tpl.value = await pr.get(`/templates/${row.id}`);
  } catch (e) {
    tplDetailError.value = errInfo(e);
  } finally {
    tplDetailLoading.value = false;
  }
}

const editor = ref(null);
const paramsOpen = ref(false);
function editTemplate() {
  editor.value = { id: tpl.value.id };
  tplOpen.value = false;
}
function onTemplateSaved() {
  editor.value = null;
  loadTemplates();
}
function onParamsSaved() {
  paramsOpen.value = false;
  loadConfig();
}

function loadAll() {
  return Promise.all([loadConfig(), loadTemplates()]);
}
watch(() => store.tick, loadAll);
const reauth = ref(null);
const reauthSaving = ref(false);
async function loadReauth() {
  try {
    reauth.value = await pr.get('/reauth');
  } catch {
    reauth.value = null;
  }
}
async function saveReauth(required) {
  if (pr.blockedInPreview()) return;
  reauthSaving.value = true;
  try {
    await pr.put('/reauth', { required });
    pr.toast.push('Đã lưu', 'ok');
  } catch (e) {
    pr.toast.push(e?.message || 'Không lưu được', 'danger');
  } finally {
    await loadReauth();
    reauthSaving.value = false;
  }
}

onMounted(() => { loadAll(); loadReauth(); });
</script>

<style scoped>
.reauth-row { display: flex; align-items: flex-start; gap: 10px; font-size: 13.5px; color: var(--ink); cursor: pointer; }
.cfg { display: flex; flex-direction: column; gap: 16px; }
.card-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; margin-bottom: 14px; flex-wrap: wrap; }
.sec-h { font-size: 15.5px; font-weight: 700; margin: 0; }
.cell-primary { font-weight: 600; color: var(--ink); }
.tpl-desc { max-width: 560px; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.tpl-full-desc { margin: 0 0 14px; font-size: 13.5px; color: var(--ink-soft); line-height: 1.55; }
.mini-table { width: 100%; border-collapse: collapse; font-size: 13px; }
.mini-table th { text-align: left; font-size: 11.5px; text-transform: uppercase; letter-spacing: 0.04em; color: var(--ink-soft); padding: 8px 10px; border-bottom: 1px solid var(--border-strong); white-space: nowrap; }
.mini-table td { padding: 9px 10px; border-bottom: 1px solid var(--border); color: var(--ink); vertical-align: top; }
.mini-table .num { text-align: right; font-variant-numeric: tabular-nums; font-weight: 600; }
.nowrap { white-space: nowrap; }
.basis { color: var(--ink-soft); font-size: 12.5px; min-width: 220px; }
.tax-box { margin-top: 18px; }
.sec-kicker { font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.06em; color: var(--ink-faint); margin-bottom: 8px; }
.bracket-row { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 10px; }
.bracket { display: flex; flex-direction: column; gap: 3px; padding: 10px 12px; border-radius: var(--r-sm); background: var(--surface-2); border: 1px solid var(--border); font-size: 13.5px; color: var(--ink); }
.meta-k { font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.06em; color: var(--ink-faint); }
.drawer-h { font-size: 17px; font-weight: 700; margin: 0; }
.formula { font-family: var(--mono); font-size: 12px; color: var(--ink-soft); overflow-wrap: anywhere; }
</style>
