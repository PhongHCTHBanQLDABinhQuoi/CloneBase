<template>
  <div>
    <SubNav :model-value="section" :tabs="sections" aria-label="Danh mục và cấu hình" @update:model-value="open" />

    <StateView :state="state" :message="error" @retry="load">
      <p v-if="section === 'customFields'" class="faint">Trường tùy chỉnh hiện trong hồ sơ (thẻ Thông tin), dùng để lọc danh sách và có cột trong Danh sách trích ngang. Ô “Nhạy cảm” quyết định ai xem được: bật/tắt là đổi phạm vi lộ dữ liệu.</p>
      <p v-if="section === 'templates'" class="faint">Biến nhạy cảm (CCCD, BHXH, mã số thuế, tài khoản) chỉ được điền khi người tạo có quyền quản lý hồ sơ nhân sự; người khác tạo thì ô đó để trống. Tên tệp tạo ra có dạng mã_Họ_Tên_Tên_mẫu.docx.</p>
      <HrmCrud
        v-if="CATALOGS[section]"
        :key="section"
        :title="current.label"
        :item-label="current.label.toLowerCase()"
        :rows="rows"
        :cols="current.cols"
        :fields="catalogFields"
        can-add
        can-edit
        can-delete
:has-row-actions="section === 'templates'"
        :remove-message="removeMessage"
        :scroll-x="section === 'docTypes' || section === 'customFields' || section === 'templates' ? 960 : 640"
        :create="current.api.create"
        :update="(row, b) => current.api.update(row.id, b)"
        :destroy="(row) => current.api.remove(row.id)"
        :create-fields="section === 'templates' ? [...catalogFields, TEMPLATE_FILE] : null"
        @changed="load"
      >
        <template #tools>
          <BaseButton v-if="section === 'templates'" size="sm" variant="ghost" @click="showVars">Danh sách biến</BaseButton>
        </template>
        <template #row-actions="{ row }">
          <template v-if="section === 'templates'">
            <a v-if="row.file" :href="`/api/files/${row.file.id}`">Tải mẫu</a>
            <BaseButton size="sm" variant="ghost" :disabled="!row.active" @click="genTemplate = row.id">Tạo VB</BaseButton>
            <BaseButton size="sm" variant="ghost" @click="replaceOf = row">Thay tệp</BaseButton>
          </template>
        </template>
      </HrmCrud>

      <template v-else-if="section === 'policy' && data">
        <p class="faint">{{ data.note }}</p>
        <template v-for="(it, i) in data.items" :key="it.key">
          <h4 v-if="it.group !== data.items[i - 1]?.group" class="ct-group">{{ it.group }}</h4>
          <div class="ct-row">
            <span>{{ it.label }}</span>
            <NSelect v-model:value="policy[it.key]" :options="toOptions(data.options).filter((o) => it.allow_direct || o.value !== 'direct')" size="small" style="width: 180px" />
          </div>
        </template>
        <BaseButton style="margin-top: 12px" :loading="busy" @click="savePolicy">Lưu quy định</BaseButton>
      </template>

      <template v-else-if="section === 'settings' && data">
        <p class="faint">Căn cứ: Luật Viên chức, NĐ 204/2004/NĐ-CP và văn bản sửa đổi; QĐ 03/QĐ-BQLDA-HCTH (người lao động NĐ 111). Phòng HCTH rà soát khi quy định thay đổi.</p>
        <div class="ct-form">
          <div v-for="[key, label] in SETTING_FIELDS" :key="key" class="field-group">
            <label>{{ label }}</label>
            <NInputNumber v-model:value="settings[key]" :min="1" :max="365" :precision="0" />
          </div>
          <div class="field-group">
            <label>Quốc tịch mặc định của người phụ thuộc</label>
            <NInput v-model:value="settings.dependent_nationality" />
          </div>
          <div class="field-group">
            <label>Người duyệt đề xuất cập nhật</label>
            <UserSelect v-model="settings.change_reviewer_id" placeholder="Mọi cán bộ quản lý hồ sơ" />
          </div>
        </div>
        <div class="ct-actions">
          <BaseButton :loading="busy" @click="saveSettings">Lưu cấu hình</BaseButton>
          <BaseButton variant="secondary" :loading="busy" @click="remind">Chạy nhắc việc ngay</BaseButton>
          <BaseButton variant="secondary" @click="download(() => hrmApi.exportDependents())">Xuất người phụ thuộc (mẫu 07)</BaseButton>
        </div>
      </template>

      <template v-else-if="section === 'import'">
        <p class="faint">Tải tệp mẫu, điền dữ liệu, chọn tệp để kiểm tra trước rồi mới ghi. Cột bắt buộc: “Mã nhân sự”.</p>
        <div class="ct-actions">
          <BaseButton variant="secondary" @click="download(hrmApi.importTemplate)"><AppIcon name="download" :size="14" /><span>Tệp mẫu</span></BaseButton>
          <input type="file" accept=".xlsx" :disabled="busy" @change="pickImport" />
        </div>
        <template v-if="result">
          <p>{{ result.total }} dòng · hợp lệ {{ result.valid }} · đã ghi {{ result.applied }}</p>
          <p v-if="result.unknown_columns?.length" class="ct-err">Cột không nhận diện: {{ result.unknown_columns.join(', ') }}</p>
          <ul class="ct-list">
            <li v-for="r in result.rows" :key="r.row">
              Dòng {{ r.row }} · {{ r.code }} · {{ r.full_name || '—' }} —
              <span v-if="r.errors?.length" class="ct-err">{{ r.errors.join('; ') }}</span>
              <span v-else>{{ r.applied ? 'đã ghi' : `${r.fields} trường` }}</span>
            </li>
          </ul>
          <BaseButton v-if="dryRun && result.valid" :loading="busy" @click="runImport(false)">Ghi {{ result.valid }} dòng hợp lệ</BaseButton>
        </template>
      </template>
    </StateView>

    <HrmGenerateModal :open="!!genTemplate" :template-id="genTemplate" @close="genTemplate = null" />
    <HrmFormModal
      :open="!!replaceOf"
      title="Thay tệp mẫu"
      :fields="[TEMPLATE_FILE]"
      :saving="busy"
      width="460px"
      @close="replaceOf = null"
      @submit="replaceFile"
    />
    <BaseModal :open="!!vars" title="Biến dùng trong mẫu Word" width="700px" @close="vars = null">
      <template v-if="vars">
        <p>{{ vars.syntax }}</p>
        <p class="faint">Bảng lặp: {{ vars.loops.map((l) => `${l.key} (${l.label})`).join(', ') }}</p>
        <ul class="ct-list">
          <li v-for="v in vars.vars" :key="v.key"><code v-text="`{{${v.key}}}`" /> — {{ v.label }} <span class="faint">({{ v.group }}{{ v.sensitive ? ', nhạy cảm' : '' }})</span></li>
        </ul>
      </template>
    </BaseModal>
  </div>
</template>

<script setup>
import { computed, onMounted, reactive, ref, shallowRef } from 'vue';
import { NInput, NInputNumber, NSelect } from 'naive-ui';
import { api } from '@/api/client';
import { useUrlQuery } from '@/composables/useUrlQuery';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import SubNav from '@/components/ui/SubNav.vue';
import StateView from '@/components/shared/StateView.vue';
import UserSelect from '@/components/shared/UserSelect.vue';
import { hrmApi } from '@/api/hrm';
import HrmCrud from './HrmCrud.vue';
import HrmFormModal from './HrmFormModal.vue';
import HrmGenerateModal from './HrmGenerateModal.vue';
import { toOptions, useAction, useLoader } from './hrmShared';

const { busy, run, toast } = useAction();

const ACTIVE = { key: 'active', label: 'Đang dùng', type: 'bool', default: 1 };
const ORDER = { key: 'sort_order', label: 'Thứ tự', type: 'number' };
const NOTE = { key: 'note', label: 'Ghi chú', type: 'textarea' };
const ACTIVE_COL = { key: 'active', label: 'Đang dùng', type: 'bool' };
const TEMPLATE_FILE = { key: 'file_id', label: 'Tệp mẫu .docx', type: 'files', single: true, accept: '.docx', required: true };
const TPL_KINDS = { hdlv: 'Hợp đồng làm việc', hdld: 'Hợp đồng lao động', quyet_dinh: 'Quyết định', xac_nhan: 'Giấy xác nhận', khac: 'Văn bản khác' };

const CATALOGS = {
  contractTypes: {
    label: 'Loại hợp đồng', api: hrmApi.contractTypes,
    cols: [{ key: 'code', label: 'Mã' }, { key: 'name', label: 'Tên' }, { key: 'has_term', label: 'Có thời hạn', type: 'bool' }, { key: 'remind_days', label: 'Nhắc trước (ngày)' }, { key: 'used', label: 'Hợp đồng đang dùng' }, ACTIVE_COL],
    fields: [{ key: 'code', label: 'Mã loại', type: 'text' }, { key: 'name', label: 'Tên loại hợp đồng', type: 'text', required: true },
      { key: 'has_term', label: 'Có thời hạn', type: 'bool', default: 1 }, { key: 'remind_days', label: 'Nhắc trước khi hết hạn (ngày)', type: 'number' }, ORDER, ACTIVE, NOTE]
  },
  leaveReasons: {
    label: 'Lý do nghỉ việc', api: hrmApi.leaveReasons,
    cols: [{ key: 'code', label: 'Mã' }, { key: 'name', label: 'Lý do' }, { key: 'category_name', label: 'Nhóm' }, { key: 'used', label: 'Số người' }, ACTIVE_COL],
    fields: [{ key: 'code', label: 'Mã', type: 'text' }, { key: 'name', label: 'Lý do nghỉ việc', type: 'text', required: true },
      { key: 'category', label: 'Nhóm lý do', type: 'select', required: true }, ORDER, ACTIVE]
  },
  docTypes: {
    label: 'Loại giấy tờ', api: hrmApi.docTypes,
    cols: [{ key: 'code', label: 'Mã' }, { key: 'name', label: 'Tên' }, { key: 'has_expiry', label: 'Có thời hạn', type: 'bool' }, { key: 'remind_days', label: 'Nhắc trước (ngày)' },
      { key: 'notify', label: 'Người nhận nhắc', format: (r) => [Number(r.notify_hr) && 'HCTH', Number(r.notify_self) && 'Chính chủ', Number(r.notify_manager) && 'Quản lý trực tiếp'].filter(Boolean).join(', ') || '—' },
      { key: 'hidden_from_self', label: 'Ẩn với nhân viên', chip: (r) => (Number(r.hidden_from_self) ? { label: 'Ẩn', tone: 'danger' } : { label: 'Không', tone: 'todo' }) },
      { key: 'doc_count', label: 'Số giấy tờ' }, ACTIVE_COL],
    fields: [{ key: 'code', label: 'Mã loại', type: 'text', required: true }, { key: 'name', label: 'Tên loại giấy tờ', type: 'text', required: true },
      { key: 'has_expiry', label: 'Có thời hạn', type: 'bool' }, { key: 'remind_days', label: 'Nhắc trước (ngày)', type: 'number' },
      { key: 'notify_hr', label: 'Nhắc HR', type: 'bool' }, { key: 'notify_self', label: 'Nhắc chính chủ', type: 'bool' }, { key: 'notify_manager', label: 'Nhắc quản lý', type: 'bool' },
      { key: 'hidden_from_self', label: 'Ẩn với chính nhân viên', type: 'bool' }, ORDER, ACTIVE, NOTE]
  },
  customFields: {
    label: 'Trường tùy chỉnh', api: hrmApi.customFields,
    cols: [{ key: 'label', label: 'Tên trường' }, { key: 'group_name', label: 'Nhóm' }, { key: 'field_type', label: 'Kiểu' }, { key: 'required', label: 'Bắt buộc', type: 'bool' }, { key: 'sensitive', label: 'Nhạy cảm', type: 'bool' }, { key: 'value_count', label: 'Hồ sơ có dữ liệu' }, ACTIVE_COL],
    fields: [{ key: 'label', label: 'Tên trường', type: 'text', required: true }, { key: 'group_name', label: 'Nhóm', type: 'text' },
      { key: 'field_type', label: 'Kiểu dữ liệu', type: 'select', required: true },
      { key: 'options_text', label: 'Danh sách lựa chọn (mỗi dòng một giá trị)', type: 'textarea', show: (m) => ['select', 'multiselect'].includes(m.field_type) },
      { key: 'required', label: 'Bắt buộc', type: 'bool' }, { key: 'sensitive', label: 'Nhạy cảm', type: 'bool' }, { key: 'help', label: 'Hướng dẫn', type: 'text' }, ORDER, ACTIVE]
  },
  templates: {
    label: 'Mẫu văn bản',
    api: { create: hrmApi.createTemplate, update: hrmApi.updateTemplate, remove: hrmApi.deleteTemplate },
    cols: [
      { key: 'name', label: 'Tên mẫu', sub: (r) => r.description }, { key: 'kind_label', label: 'Loại' },
      { key: 'placeholders', label: 'Số biến', format: (r) => r.placeholders?.length ?? 0 },
      { key: 'unknown', label: 'Biến chưa hỗ trợ (sẽ để trống)', cls: (r) => (r.unknown?.length ? 'hrm-danger' : ''), format: (r) => r.unknown?.join(', ') || '—' },
      ACTIVE_COL
    ],
    fields: [{ key: 'name', label: 'Tên mẫu', type: 'text', required: true }, { key: 'kind', label: 'Loại văn bản', type: 'select', required: true, options: toOptions(TPL_KINDS) },
      { key: 'description', label: 'Mô tả', type: 'textarea' }, ACTIVE]
  }
};
const sections = [
  ...Object.entries(CATALOGS).map(([key, c]) => ({ key, label: c.label })),
  { key: 'policy', label: 'Quy định tự cập nhật' }, { key: 'settings', label: 'Cấu hình' }, { key: 'import', label: 'Nhập Excel' }
];
const SETTING_FIELDS = [
  ['raise_cycle_high', 'Chu kỳ nâng bậc – chuyên viên (tháng)'], ['raise_cycle_low', 'Chu kỳ nâng bậc – nhân viên (tháng)'],
  ['raise_cycle_hd111', 'Chu kỳ nâng bậc – HĐ 111 (tháng)'], ['contract_remind_days', 'Nhắc hợp đồng trước (ngày)'],
  ['raise_remind_days', 'Nhắc nâng lương trước (ngày)'], ['leave_return_remind_days', 'Nhắc trở lại làm việc trước (ngày)']
];

/** Câu xác nhận xóa nêu rõ dữ liệu đang dùng mục đó. */
function removeMessage(row) {
  if (section.value === 'customFields' && row.value_count) return `Xóa trường này sẽ mất dữ liệu đã nhập ở ${row.value_count} hồ sơ. Tiếp tục?`;
  if (section.value === 'docTypes' && row.doc_count) return `Loại giấy tờ đang có ${row.doc_count} giấy tờ. Xóa?`;
  if (section.value === 'contractTypes' && row.used) return `Loại hợp đồng đang dùng cho ${row.used} hợp đồng. Xóa?`;
  if (section.value === 'leaveReasons' && row.used) return `Lý do này đang gắn với ${row.used} người. Xóa?`;
  return '';
}

const { route } = useUrlQuery();
const section = ref(CATALOGS[route.query.cat] ? String(route.query.cat) : 'contractTypes');
const current = computed(() => CATALOGS[section.value]);
const categories = ref({});
const fieldTypes = ref({});
const policy = reactive({});
const settings = reactive({});
const genTemplate = ref(null);
const replaceOf = ref(null);
const vars = shallowRef(null);
const result = ref(null);
const dryRun = ref(true);
let importFile = null;

const loader = useLoader(async (key) => {
  if (key === 'customFields') {
    const res = await hrmApi.customFields.list();
    fieldTypes.value = res.types || {};
    return { key, rows: (res.rows || []).map((r) => ({ ...r, options_text: (r.options || []).join('\n') })) };
  }
  if (key === 'templates') return { key, rows: await hrmApi.templates() };
  if (key === 'leaveReasons') {
    categories.value = await hrmApi.leaveReasonCategories();
    const list = await hrmApi.leaveReasons.list();
    return { key, rows: list.map((r) => ({ ...r, category_name: categories.value[r.category] || r.category })) };
  }
  if (CATALOGS[key]) return { key, rows: await CATALOGS[key].api.list() };
  if (key === 'policy') {
    const res = await hrmApi.editPolicy();
    for (const it of res.items) policy[it.key] = it.value;
    return res;
  }
  if (key === 'settings') {
    const res = await hrmApi.settings();
    for (const [k, v] of Object.entries(res)) settings[k] = k === 'dependent_nationality' || v === null ? v : Number(v);
    return res;
  }
  return {};
});
const { data, state, error } = loader;
const rows = computed(() => (data.value?.key === section.value ? data.value.rows : []));
const load = () => loader.load(section.value);
function open(key) { section.value = key; result.value = null; load(); }

const catalogFields = computed(() => (current.value?.fields || []).map((f) => {
  if (f.key === 'category') return { ...f, options: toOptions(categories.value) };
  if (f.key === 'field_type') return { ...f, options: toOptions(fieldTypes.value) };
  return f;
}));

/** Trường tùy chỉnh: ô nhiều dòng → mảng `options` như backend yêu cầu. */
function withOptions(body) {
  if (!('options_text' in body)) return body;
  const { options_text: text, ...rest } = body;
  return { ...rest, options: String(text || '').split('\n').map((x) => x.trim()).filter(Boolean) };
}
CATALOGS.customFields.api = {
  ...hrmApi.customFields,
  create: (b) => hrmApi.customFields.create(withOptions(b)),
  update: (id, b) => hrmApi.customFields.update(id, withOptions(b))
};
// Ô tệp trả mảng id, backend nhận một số.
const oneFile = (b) => (Array.isArray(b.file_id) ? { ...b, file_id: b.file_id[0] } : b);
CATALOGS.templates.api.create = (b) => hrmApi.createTemplate(oneFile(b));

async function replaceFile(model) {
  const ok = await run(() => hrmApi.updateTemplate(replaceOf.value.id, oneFile(model)), 'Đã thay tệp mẫu.');
  if (ok) { replaceOf.value = null; load(); }
}
async function showVars() {
  try { vars.value = await hrmApi.templateVariables(); } catch (e) { toast.push(e.message, 'danger'); }
}
const savePolicy = () => run(() => hrmApi.saveEditPolicy({ ...policy }), 'Đã lưu quy định.');
async function saveSettings() {
  const body = { change_reviewer_id: settings.change_reviewer_id || null, dependent_nationality: settings.dependent_nationality || '' };
  for (const [k] of SETTING_FIELDS) if (settings[k]) body[k] = settings[k];
  await run(() => hrmApi.saveSettings(body), 'Đã lưu cấu hình.');
}
const remind = () => run(() => hrmApi.runReminders(), (r) => `Đã nhắc: ${r.contracts} hợp đồng, ${r.raises} nâng lương, ${r.documents} giấy tờ, ${r.leaves} tạm nghỉ.`);
async function download(fn) {
  try { await fn(); } catch (e) { toast.push(e.message, 'danger'); }
}
async function pickImport(e) {
  const file = e.target.files?.[0];
  if (!file) return;
  result.value = null;
  await run(async () => {
    importFile = (await api.upload([file]))[0]?.id;
    result.value = await hrmApi.importRun({ file_id: importFile, dry_run: true });
    dryRun.value = true;
  });
  e.target.value = '';
}
async function runImport(dry) {
  await run(async () => {
    result.value = await hrmApi.importRun({ file_id: importFile, dry_run: dry });
    dryRun.value = dry;
  }, 'Đã nhập dữ liệu.');
}

onMounted(load);
</script>

<style scoped>
.ct-group { font-size: 13.5px; margin: 14px 0 6px; }
.ct-row { display: flex; justify-content: space-between; align-items: center; gap: 12px; padding: 5px 0; border-bottom: 1px solid var(--border); font-size: 13px; }
.ct-form { display: grid; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); gap: 0 14px; }
.ct-actions { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; margin-bottom: 10px; }
.ct-list { max-height: 45vh; overflow-y: auto; font-size: 13px; }
.ct-err { color: var(--danger); }
</style>
