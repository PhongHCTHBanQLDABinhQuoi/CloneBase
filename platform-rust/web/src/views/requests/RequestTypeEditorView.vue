<template>
  
    <PageHeader :title="isNew ? 'Thêm loại đề xuất' : `Thiết kế loại: ${form.name || ''}`" subtitle="Cấu hình thông tin, bộ đếm, biểu mẫu nhập liệu và luồng phê duyệt">
      <template #actions>
        <RouterLink to="/requests/types"><BaseButton variant="ghost"><AppIcon name="arrowLeft" :size="14" /><span>Danh sách loại</span></BaseButton></RouterLink>
        <BaseButton v-if="!isNew && canManage" variant="secondary" @click="openTemplates">Mẫu in Word</BaseButton>
        <BaseButton variant="secondary" @click="previewOpen = true">Xem trước biểu mẫu</BaseButton>
        <BaseButton v-if="canManage" variant="primary" :loading="saving" @click="save">
          <AppIcon name="save" :size="14" />
          <span>Lưu loại đề xuất</span>
        </BaseButton>
      </template>
    </PageHeader>

    <StateView :state="viewState" :message="errorMsg" @retry="load">
      <div class="te-stack">
        <!-- Thông tin chung -->
        <section class="te-card">
          <h3>1. Thông tin chung & tùy chọn</h3>
          <div class="field-row">
            <div class="field-group"><label>Tên loại đề xuất *</label><NInput v-model:value="form.name" /></div>
            <div class="field-group">
              <label>Danh mục (nhóm)</label>
              <NAutoComplete v-model:value="form.group_name" :options="groupSuggestions" placeholder="VD: Hành chính, Tài chính..." clearable />
            </div>
          </div>
          <div class="field-group"><label>Mô tả</label><NInput v-model:value="form.description" type="textarea" :rows="2" /></div>
          <div class="field-row">
            <div class="field-group"><label>Nhãn mục tệp đính kèm</label><NInput v-model:value="form.attach_label" placeholder="Tài liệu đính kèm" /></div>
            <div class="field-group"><label>Người theo dõi mặc định</label><UserSelect v-model="form.default_followers" multiple /></div>
          </div>
          <div class="te-checks">
            <NCheckbox v-model:checked="form.is_active">Đang sử dụng</NCheckbox>
            <NCheckbox v-model:checked="form.attach_required">Bắt buộc đính kèm tệp khi gửi</NCheckbox>
            <NCheckbox v-model:checked="form.sla_editable">Cho phép người lập chỉnh SLA</NCheckbox>
            <NCheckbox v-model:checked="form.print_approved_only">Chỉ cho in sau khi duyệt</NCheckbox>
            <NCheckbox v-model:checked="form.counter_enabled">Bật bộ đếm số phiếu</NCheckbox>
          </div>
          <div v-if="form.counter_enabled" class="field-row" style="margin-top: 10px">
            <div class="field-group"><label>Mẫu số ({counter}, {day}, {month}, {year})</label><NInput v-model:value="form.counter_pattern" placeholder="{counter}/{day}-{month}-{year} (để trống dùng mẫu này)" /></div>
            <div class="field-group"><label>Số bắt đầu</label><NInputNumber v-model:value="form.counter_start" :min="1" :max="999999999" style="width: 100%" /></div>
          </div>
          <div class="field-row" style="margin-top: 10px">
            <div class="field-group"><label>Giới hạn phòng sử dụng (trống = tất cả)</label><DeptSelect v-model="form.allow_depts" multiple /></div>
            <div class="field-group"><label>Giới hạn người sử dụng (trống = tất cả)</label><UserSelect v-model="form.allow_users" multiple /></div>
            <div class="field-group"><label>Giới hạn vai trò (trống = tất cả)</label><NSelect v-model:value="form.allow_roles" :options="roleOpts" multiple clearable placeholder="Chọn vai trò" /></div>
          </div>
        </section>

        <!-- Thiết kế biểu mẫu -->
        <section class="te-card">
          <div class="te-card-head">
            <h3>2. Biểu mẫu nhập liệu ({{ form.fields.length }} trường)</h3>
            <BaseButton variant="secondary" size="sm" @click="addField"><AppIcon name="plus" :size="14" /><span>Thêm trường</span></BaseButton>
          </div>
          <div v-if="!form.fields.length" class="faint">Chưa có trường nào. Bấm “Thêm trường” để bắt đầu thiết kế.</div>
          <div v-else class="te-list">
            <div v-for="(f, idx) in form.fields" :key="idx" class="te-row">
              <div class="te-row-grid">
                <NInput v-model:value="f.label" placeholder="Tên trường" size="small" @blur="() => { if (!f.key) f.key = slugKey(f.label); }" />
                <NInput v-model:value="f.key" placeholder="ma_truong" size="small" />
                <NSelect v-model:value="f.type" :options="FIELD_TYPE_OPTIONS" size="small" />
                <NCheckbox v-model:checked="f.required">Bắt buộc</NCheckbox>
                <div class="te-move">
                  <BaseButton variant="ghost" size="sm" :disabled="idx === 0" @click="moveItem(form.fields, idx, -1)"><AppIcon name="arrowUp" :size="13" /></BaseButton>
                  <BaseButton variant="ghost" size="sm" :disabled="idx === form.fields.length - 1" @click="moveItem(form.fields, idx, 1)"><AppIcon name="arrowDown" :size="13" /></BaseButton>
                  <BaseButton variant="ghost" size="sm" @click="form.fields.splice(idx, 1)"><AppIcon name="trash" :size="13" /></BaseButton>
                </div>
              </div>
              <div class="te-row-extra">
                <NInput v-if="f.type === 'select'" type="textarea" :autosize="{ minRows: 2, maxRows: 6 }" :value="(f.options || []).join('\n')" size="small" placeholder="Mỗi dòng một lựa chọn" style="min-width: 200px; flex: 1" @update:value="(v) => f.options = v.split('\n')" />
                <template v-if="f.type === 'formula'">
                  <NInput v-model:value="f.formula" size="small" placeholder="Công thức VD: so_luong * don_gia" />
                  <span v-if="validateFormula(f.formula)" class="te-err">{{ validateFormula(f.formula) }}</span>
                  <NSelect :value="f.format || 'number'" :options="[{ value: 'number', label: 'Kết quả là số' }, { value: 'money', label: 'Kết quả là tiền' }]" size="small" style="width: 160px" @update:value="(v) => f.format = v" />
                </template>
                <NSelect
                  v-if="f.type === 'table_ref'"
                  :value="f.table_id ? String(f.table_id) : null"
                  :options="tableOpts"
                  size="small"
                  clearable
                  filterable
                  placeholder="Chọn bảng dữ liệu nguồn"
                  style="min-width: 200px"
                  @update:value="(v) => setTableRef(f, v)"
                />
                <NSelect
                  v-if="f.type !== 'title'"
                  v-model:value="f.approver_step"
                  :options="approverStepOpts"
                  size="small"
                  clearable
                  placeholder="Người nhập: Người đề xuất"
                  style="min-width: 210px"
                />
                <NInput v-model:value="f.help" size="small" placeholder="Hướng dẫn nhập (tùy chọn)" style="flex: 1; min-width: 160px" />
              </div>
              <div v-if="f.type === 'table'" class="te-cols-box">
                <div class="te-card-head" style="margin-bottom: 6px">
                  <span class="faint"><b>Cột bảng ({{ (f.columns || []).length }})</b></span>
                  <span class="te-maxrows">
                    <span class="faint">Số dòng tối đa</span>
                    <NInputNumber :value="f.max_rows || null" size="small" :min="1" :max="500" :show-button="false" placeholder="200" style="width: 80px" @update:value="(v) => f.max_rows = v || undefined" />
                  </span>
                  <BaseButton variant="ghost" size="sm" @click="addTableCol(f)">+ Thêm cột</BaseButton>
                </div>
                <template v-for="(col, ci) in f.columns || []" :key="ci">
                <div class="te-col-row">
                  <NInput v-model:value="col.label" size="small" placeholder="Tên cột" @blur="() => { if (!col.key) col.key = slugKey(col.label); }" />
                  <NInput v-model:value="col.key" size="small" placeholder="ma_cot" />
                  <NSelect v-model:value="col.type" :options="COL_TYPE_OPTS" size="small" />
                  <NCheckbox v-model:checked="col.required">BB</NCheckbox>
                  <NCheckbox v-model:checked="col.total">Tổng</NCheckbox>
                  <BaseButton variant="ghost" size="sm" aria-label="Xóa cột" @click="f.columns.splice(ci, 1)"><AppIcon name="x" :size="12" /></BaseButton>
                </div>
                <NInput v-if="col.type === 'select'" type="textarea" :autosize="{ minRows: 2, maxRows: 5 }" :value="(col.options || []).join('\n')" size="small" :placeholder="`Lựa chọn của cột “${col.label || ci + 1}” — mỗi dòng một mục`" style="margin-top: 4px" @update:value="(v) => col.options = v.split('\n')" />
                </template>
              </div>
            </div>
          </div>
        </section>

        <!-- Thiết kế luồng duyệt -->
        <section class="te-card">
          <div class="te-card-head">
            <h3>3. Luồng phê duyệt ({{ form.steps.length }} bước)</h3>
            <BaseButton variant="secondary" size="sm" @click="addStep"><AppIcon name="plus" :size="14" /><span>Thêm bước</span></BaseButton>
          </div>
          <div v-if="!form.steps.length" class="faint">Chưa có bước duyệt — cần ít nhất một bước mới lưu được loại đề xuất.</div>
          <div v-else class="te-list">
            <div v-for="(s, idx) in form.steps" :key="idx" class="te-row">
              <div class="te-row-grid">
                <NInput v-model:value="s.name" placeholder="Tên bước" size="small" />
                <NSelect v-model:value="s.approver_type" :options="APPROVER_TYPE_OPTIONS" size="small" />
                <NInputNumber v-model:value="s.sla_hours" size="small" :min="0" :max="2000" placeholder="SLA (giờ)" />
                <NSelect v-model:value="s.mode" :options="modeOpts" size="small" />
                <div class="te-move">
                  <BaseButton variant="ghost" size="sm" :disabled="idx === 0" @click="moveItem(form.steps, idx, -1)"><AppIcon name="arrowUp" :size="13" /></BaseButton>
                  <BaseButton variant="ghost" size="sm" :disabled="idx === form.steps.length - 1" @click="moveItem(form.steps, idx, 1)"><AppIcon name="arrowDown" :size="13" /></BaseButton>
                  <BaseButton variant="ghost" size="sm" @click="form.steps.splice(idx, 1)"><AppIcon name="trash" :size="13" /></BaseButton>
                </div>
              </div>
              <div class="te-row-extra">
                <UserSelect v-if="s.approver_type === 'user'" v-model="s.user_id" placeholder="Chọn người duyệt" />
                <UserSelect v-if="s.approver_type === 'users'" v-model="s.user_ids" multiple placeholder="Chọn những người duyệt" />
                <NSelect v-if="s.approver_type === 'role'" v-model:value="s.role" :options="roleOpts" size="small" filterable placeholder="Chọn vai trò" style="min-width: 220px" />
                <template v-if="s.approver_type === 'flexible'">
                  <NCheckbox v-model:checked="s.candidates_all">Mọi nhân sự</NCheckbox>
                  <UserSelect v-if="!s.candidates_all" v-model="s.candidates" multiple placeholder="Danh sách ứng viên" style="min-width: 220px" />
                  <NInputNumber v-model:value="s.max" size="small" :min="1" :max="20" placeholder="Tối đa" style="width: 100px" />
                  <NCheckbox v-model:checked="s.required">Bắt buộc chọn</NCheckbox>
                </template>
                <NCheckbox :checked="Boolean(s.require_sign)" @update:checked="(v) => s.require_sign = v">Bắt buộc ký điện tử</NCheckbox>
                <NInput v-model:value="s.note" size="small" placeholder="Ghi chú bước (tùy chọn)" style="flex: 1; min-width: 160px" />
              </div>
              <div class="te-row-extra" style="padding-top: 6px; border-top: 1px dashed var(--border)">
                <span class="faint" style="font-size: 12px">Điều kiện áp dụng bước:</span>
                <NSelect
                  :value="s.condition?.field || null"
                  :options="simpleCondFieldOpts"
                  size="small"
                  clearable
                  placeholder="Luôn áp dụng (theo trường)"
                  style="width: 185px"
                  @update:value="(v) => setStepCondField(s, v)"
                />
                <template v-if="s.condition?.field">
                  <NSelect v-model:value="s.condition.op" :options="condOpsFor(fieldByKey(s.condition.field))" size="small" style="width: 130px" />
                  <ConditionValue v-model="s.condition.value" :field="fieldByKey(s.condition.field)" :op="s.condition.op" />
                </template>
                <NSelect
                  :value="s.dept_condition?.op || null"
                  :options="DEPT_OP_OPTS"
                  size="small"
                  clearable
                  placeholder="Điều kiện phòng"
                  style="width: 155px"
                  @update:value="(v) => setStepDeptCond(s, v)"
                />
                <DeptSelect v-if="s.dept_condition?.op" v-model="s.dept_condition.ids" multiple style="min-width: 200px" />
              </div>
              <ConditionTreeEditor :model-value="s.cond || null" :fields="form.fields" @update:model-value="(v) => s.cond = v" />
            </div>
          </div>
        </section>

        <!-- 4. Người theo dõi theo điều kiện (#83 - Thiếu) -->
        <section class="te-card">
          <div class="te-card-head">
            <h3>4. Người theo dõi theo điều kiện ({{ form.cond_followers.length }})</h3>
            <BaseButton variant="secondary" size="sm" @click="addCondFollower"><AppIcon name="plus" :size="14" /><span>Thêm quy tắc</span></BaseButton>
          </div>
          <p class="faint" style="margin: 0 0 10px; font-size: 12.5px">
            Tự động thêm người theo dõi khi dữ liệu đề xuất thỏa mãn điều kiện (ví dụ: tổng tiền ≥ 10.000.000 thì thêm kế toán trưởng).
          </p>
          <div v-if="!form.cond_followers.length" class="faint">Chưa có quy tắc người theo dõi theo điều kiện.</div>
          <div v-else class="te-list">
            <div v-for="(cf, ci) in form.cond_followers" :key="ci" class="te-row">
              <div class="te-card-head" style="margin: 0">
                <b style="font-size: 12.5px">Quy tắc {{ ci + 1 }} — khi:</b>
                <BaseButton variant="ghost" size="sm" aria-label="Xóa quy tắc" @click="form.cond_followers.splice(ci, 1)"><AppIcon name="trash" :size="13" /></BaseButton>
              </div>
              <span v-if="!cf.cond" class="faint">Chưa đặt điều kiện — người bên dưới được thêm vào mọi đề xuất của loại này.</span>
              <ConditionTreeEditor :model-value="cf.cond || null" :fields="form.fields" add-label="Thêm điều kiện" @update:model-value="(v) => cf.cond = v" />
              <div class="te-row-extra">
                <span class="faint" style="font-size: 12px">Gửi bản sao:</span>
                <NSelect :value="cf.at || 'submit'" :options="milestoneOpts" size="small" style="min-width: 240px" @update:value="(v) => cf.at = v === 'submit' ? undefined : v" />
              </div>
              <div class="te-row-extra">
                <span class="faint">thì thêm người theo dõi:</span>
                <UserSelect v-model="cf.user_ids" multiple placeholder="Người theo dõi" style="flex: 1; min-width: 200px" />
              </div>
            </div>
          </div>
        </section>
      </div>
    </StateView>

    <!-- Xem trước biểu mẫu -->
    <BaseModal :open="previewOpen" title="Xem trước biểu mẫu (không lưu)" width="760px" @close="previewOpen = false">
      <DynamicFormFields :fields="form.fields" v-model="previewData" />
    </BaseModal>

    <!-- Mẫu in Word -->
    <BaseModal :open="tplModal" title="Mẫu in Word" width="560px" @close="tplModal = false">
      <div class="te-tpl-add">
        <NInput v-model:value="tplName" placeholder="Tên mẫu in..." style="flex: 1" />
        <label class="te-up-btn">
          <AppIcon name="upload" :size="14" />
          <span>Tải tệp .docx</span>
          <input type="file" accept=".docx" hidden @change="uploadTemplate" />
        </label>
        <BaseButton variant="ghost" size="sm" @click="downloadSample">Mẫu gợi ý</BaseButton>
      </div>
      <div v-if="!printTemplates.length" class="faint">Chưa có mẫu in Word nào.</div>
      <div v-else class="te-list">
        <div v-for="pt in printTemplates" :key="pt.id" class="te-tpl-row">
          <div>
            <b>{{ pt.name }}</b>
            <StatusChip v-if="pt.is_active === 0" tone="todo" style="margin-left: 6px">Tạm ngừng</StatusChip>
          </div>
          <div class="te-move">
            <BaseButton variant="ghost" size="sm" @click="toggleTemplateActive(pt)">{{ pt.is_active === 0 ? 'Dùng lại' : 'Tạm ngừng' }}</BaseButton>
            <BaseButton variant="ghost" size="sm" @click="deleteTemplate(pt.id)">Xóa</BaseButton>
          </div>
        </div>
      </div>
      <details style="margin-top: 12px; font-size: 12.5px">
        <summary style="cursor: pointer; font-weight: 600; color: var(--accent-strong)">Bảng tra biến mẫu in Word ({{ printVars.length }})</summary>
        <div v-for="g in varGroups" :key="g.group" style="margin-top: 8px">
          <b>{{ g.group }}</b>
          <div v-for="v in g.items" :key="v.var" class="te-var-row">
            <code class="te-var" v-text="`{{${v.var}}}`" />
            <span>{{ v.label }}</span>
          </div>
        </div>
      </details>
    </BaseModal>
  
</template>

<script setup>
import { computed, onMounted, reactive, ref } from 'vue';
import { RouterLink, useRoute, useRouter } from 'vue-router';
import { NAutoComplete, NCheckbox, NInput, NInputNumber, NSelect } from 'naive-ui';
import { api } from '@/api/client';
import { requestsApi } from '@/api/requests';
import { useToastStore } from '@/stores/toast';
import { slugKey } from '@/utils/format';
import { validateFormula } from '@/utils/formula';
import { APPROVER_TYPE_OPTIONS, COND_FIELD_TYPES, condOpsFor, FIELD_TYPE_OPTIONS, MODE_LABELS } from './requestsShared';
import PageHeader from '@/components/ui/PageHeader.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import AppIcon from '@/components/ui/AppIcon.vue';
import StateView from '@/components/shared/StateView.vue';
import UserSelect from '@/components/shared/UserSelect.vue';
import DeptSelect from '@/components/shared/DeptSelect.vue';
import DynamicFormFields from './DynamicFormFields.vue';
import ConditionTreeEditor from './ConditionTreeEditor.vue';
import ConditionValue from './ConditionValue.vue';

const route = useRoute();
const router = useRouter();
const toast = useToastStore();

const isNew = computed(() => !route.params.id || route.params.id === 'new');
const loading = ref(false);
const saving = ref(false);
const errStatus = ref(0);
const errorMsg = ref('');
const previewOpen = ref(false);
const previewData = ref({});
const tplModal = ref(false);
const tplName = ref('');
const printTemplates = ref([]);
const printVars = ref([]);
const metaInfo = ref(null);
const allTypes = ref([]);

const COL_TYPE_OPTS = [
  { value: 'text', label: 'Chữ' },
  { value: 'number', label: 'Số' },
  { value: 'money', label: 'Số tiền' },
  { value: 'date', label: 'Ngày' },
  { value: 'select', label: 'Chọn' }
];
const DEPT_OP_OPTS = [
  { value: 'in', label: 'Thuộc phòng' },
  { value: 'not_in', label: 'Không thuộc phòng' }
];

const groupSuggestions = computed(() => {
  const set = new Set(allTypes.value.map((t) => t.group_name).filter(Boolean));
  return [...set].map((g) => ({ label: g, value: g }));
});
const roleOpts = computed(() => (metaInfo.value?.roles || []).map((r) => ({ value: r.code, label: r.name || r.code })));
const canManage = computed(() => metaInfo.value?.canManageTypes !== false);
const tableOpts = computed(() => (metaInfo.value?.tables || []).map((t) => ({ value: t.id, label: t.name || `Bảng #${t.id}` })));
const approverStepOpts = computed(() => form.steps.map((s) => ({ value: s.key, label: `Người duyệt bước: ${s.name || s.key}` })));
const fieldByKey = (key) => form.fields.find((f) => f.key === key) || null;
const simpleCondFieldOpts = computed(() => form.fields.filter((f) => f.key && COND_FIELD_TYPES.includes(f.type)).map((f) => ({ value: f.key, label: f.label || f.key })));
const varGroups = computed(() => {
  const map = new Map();
  for (const v of printVars.value) {
    if (!map.has(v.group)) map.set(v.group, []);
    map.get(v.group).push(v);
  }
  return [...map].map(([group, items]) => ({ group, items }));
});

function setTableRef(f, v) {
  f.table_id = v;
  f.table_name = tableOpts.value.find((t) => t.value === v)?.label;
}
function addTableCol(f) {
  if (!Array.isArray(f.columns)) f.columns = [];
  f.columns.push({ key: '', label: '', type: 'text', required: false, total: false, options: [] });
}
function setStepCondField(s, v) {
  if (!v) { s.condition = null; return; }
  const numeric = ['number', 'money', 'formula'].includes(fieldByKey(v)?.type);
  s.condition = { field: v, op: numeric ? '>=' : '=', value: '' };
}
function setStepDeptCond(s, v) {
  if (!v) s.dept_condition = null;
  else if (!s.dept_condition) s.dept_condition = { op: v, ids: [] };
  else s.dept_condition.op = v;
}
function addCondFollower() {
  form.cond_followers.push({ cond: null, user_ids: [] });
}

const form = reactive({
  name: '',
  group_name: '',
  description: '',
  is_active: true,
  attach_label: '',
  attach_required: false,
  sla_editable: false,
  print_approved_only: false,
  counter_enabled: false,
  counter_pattern: '',
  counter_start: 1,
  default_followers: [],
  allow_depts: [],
  allow_users: [],
  allow_roles: [],
  fields: [],
  steps: [],
  cond_followers: []
});

const modeOpts = Object.entries(MODE_LABELS).map(([value, label]) => ({ value, label }));
const viewState = computed(() => {
  if (loading.value) return 'loading';
  if (errStatus.value === 403 || !canManage.value) return 'forbidden';
  if (errStatus.value === 404) return 'not-found';
  if (errorMsg.value) return 'error';
  return 'ready';
});

function addField() {
  form.fields.push({ key: '', label: '', type: 'text', required: false, help: '', options: [] });
}
function addStep() {
  form.steps.push({ key: `step_${Date.now()}`, name: `Bước ${form.steps.length + 1}`, approver_type: 'direct_manager', mode: 'sequential', sla_hours: 24, required: true });
}
function moveItem(arr, idx, dir) {
  const target = idx + dir;
  if (target < 0 || target >= arr.length) return;
  const tmp = arr[idx];
  arr[idx] = arr[target];
  arr[target] = tmp;
}

async function load() {
  try {
    const [m, list] = await Promise.all([
      requestsApi.meta().catch(() => null),
      requestsApi.types({ all: 1 }).catch(() => [])
    ]);
    metaInfo.value = m;
    allTypes.value = Array.isArray(list) ? list : [];
  } catch { /* ignore */ }
  const cloneId = isNew.value ? route.query.clone : null;
  const targetId = isNew.value ? cloneId : route.params.id;
  if (!targetId) return;
  loading.value = true;
  errStatus.value = 0;
  errorMsg.value = '';
  try {
    const t = await requestsApi.typeDetail(targetId);
    Object.assign(form, {
      name: cloneId ? `${t.name || ''} (bản sao)` : (t.name || ''),
      group_name: t.group_name || '',
      description: t.description || '',
      is_active: t.is_active !== 0,
      attach_label: t.attach_label || '',
      attach_required: Boolean(t.attach_required),
      sla_editable: Boolean(t.sla_editable),
      print_approved_only: Boolean(t.print_approved_only),
      counter_enabled: Boolean(t.counter_enabled),
      counter_pattern: t.counter_pattern || '',
      counter_start: Number(t.counter_start) || 1,
      default_followers: Array.isArray(t.default_followers) ? t.default_followers : [],
      allow_depts: Array.isArray(t.allow_depts) ? t.allow_depts : [],
      allow_users: Array.isArray(t.allow_users) ? t.allow_users : [],
      allow_roles: Array.isArray(t.allow_roles) ? t.allow_roles : [],
      fields: Array.isArray(t.fields) ? t.fields : [],
      steps: Array.isArray(t.steps) ? t.steps : [],
      cond_followers: Array.isArray(t.cond_followers) ? t.cond_followers : []
    });
  } catch (e) {
    errStatus.value = e.status || 0;
    errorMsg.value = e.message || 'Không tải được loại đề xuất.';
  } finally {
    loading.value = false;
  }
}

const milestoneOpts = computed(() => [
  { value: 'submit', label: 'Ngay khi gửi đề xuất' },
  ...form.steps.filter((s) => s.key).map((s) => ({ value: `step:${s.key}`, label: `Khi tới bước “${s.name}”` })),
  { value: 'approved', label: 'Khi đề xuất được duyệt xong' }
]);

async function save() {
  if (!form.name.trim()) {
    toast.push('Vui lòng nhập tên loại đề xuất.', 'warning');
    return;
  }
  saving.value = true;
  const payload = {
    ...form,
    is_active: form.is_active ? 1 : 0,
    fields: form.fields.map((f) => ({ ...f, key: f.key || slugKey(f.label) }))
  };
  try {
    if (isNew.value) {
      const res = await requestsApi.createType(payload);
      toast.push('Đã tạo loại đề xuất.', 'success');
      router.replace(`/requests/types/${res.id}`);
    } else {
      await requestsApi.updateType(route.params.id, payload);
      toast.push('Đã lưu cấu hình loại đề xuất.', 'success');
    }
  } catch (e) {
    toast.push(e.message || 'Không lưu được loại đề xuất.', 'error');
  } finally {
    saving.value = false;
  }
}

async function openTemplates() {
  tplModal.value = true;
  try {
    const res = await requestsApi.printTemplates(route.params.id);
    printTemplates.value = res?.templates || [];
    printVars.value = res?.vars || [];
  } catch (e) {
    printTemplates.value = [];
    toast.push(e.message || 'Không tải được danh sách mẫu in.', 'error');
  }
}

async function uploadTemplate(e) {
  const f = e.target.files?.[0];
  e.target.value = '';
  if (!f) return;
  try {
    const uploaded = await api.upload([f]);
    const fileId = uploaded?.[0]?.id;
    if (!fileId) return;
    const res = await requestsApi.createPrintTemplate(route.params.id, { name: tplName.value.trim() || f.name.replace(/\.docx$/i, ''), file_id: fileId });
    tplName.value = '';
    if (res?.unknown?.length) toast.push(`Cảnh báo biến chưa hỗ trợ: ${res.unknown.join(', ')}`, 'warning', 6000);
    else toast.push('Đã tải mẫu in Word.', 'success');
    openTemplates();
  } catch (err) { toast.push(err.message || 'Lỗi tải mẫu.', 'error'); }
}

async function toggleTemplateActive(pt) {
  try {
    const next = pt.is_active === 0 ? 1 : 0;
    await requestsApi.updatePrintTemplate(pt.id, { is_active: next });
    pt.is_active = next;
    toast.push(next ? 'Đã kích hoạt lại mẫu in.' : 'Đã tạm ngừng mẫu in.', 'success');
  } catch (e) { toast.push(e.message || 'Không cập nhật được mẫu in.', 'error'); }
}

async function deleteTemplate(pid) {
  try {
    await requestsApi.deletePrintTemplate(pid);
    printTemplates.value = printTemplates.value.filter((x) => x.id !== pid);
  } catch (e) { toast.push(e.message || 'Không xóa được mẫu.', 'error'); }
}

async function downloadSample() {
  try { await requestsApi.downloadPrintSample(route.params.id); } catch (e) { toast.push(e.message || 'Không tải được mẫu gợi ý.', 'error'); }
}

onMounted(load);
</script>

<style scoped>
.te-stack { display: flex; flex-direction: column; gap: 16px; }
.te-card { background: var(--surface); border: 1px solid var(--border); border-radius: var(--r-lg); padding: 18px 20px; }
.te-card h3 { margin: 0 0 14px; font-size: 15px; }
.te-card-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; margin-bottom: 12px; }
.te-card-head h3 { margin: 0; }
.te-checks { display: flex; flex-wrap: wrap; gap: 12px 20px; margin-top: 8px; }
.te-list { display: flex; flex-direction: column; gap: 10px; }
.te-row { padding: 10px 12px; border-radius: var(--r); border: 1px solid var(--border); background: var(--surface-2); display: flex; flex-direction: column; gap: 8px; }
.te-row-grid { display: grid; grid-template-columns: 1.4fr 1fr 1.1fr auto auto; gap: 8px; align-items: center; }
.te-row-extra { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
.te-move { display: flex; gap: 2px; }
.te-err { color: var(--danger); font-size: 12px; }
.te-tpl-add { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; margin-bottom: 12px; }
.te-up-btn {
  display: inline-flex; align-items: center; gap: 5px;
  padding: 6px 11px; border-radius: var(--r-sm); border: 1px solid var(--border);
  background: var(--surface-2); font-size: 12.5px; font-weight: 600; cursor: pointer;
}
.te-tpl-row { display: flex; justify-content: space-between; align-items: center; padding: 8px 10px; border-radius: var(--r-sm); background: var(--surface-2); }
.te-cols-box { padding: 8px 10px; border-radius: var(--r-sm); border: 1px dashed var(--border-strong); background: var(--surface); }
.te-col-row { display: grid; grid-template-columns: 1.2fr 1fr 110px auto auto auto; gap: 6px; align-items: center; margin-top: 6px; }
.te-var-row { display: flex; flex-wrap: wrap; gap: 8px; align-items: baseline; margin-top: 4px; }
.te-maxrows { display: inline-flex; align-items: center; gap: 6px; margin-left: auto; font-size: 12px; }
.te-var { padding: 2px 6px; border-radius: var(--r-xs); background: var(--surface-2); border: 1px solid var(--border); font-size: 11.5px; }
@media (max-width: 820px) {
  .te-row-grid, .te-col-row { grid-template-columns: 1fr; }
}
</style>
