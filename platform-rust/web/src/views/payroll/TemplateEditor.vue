<template>
  <BaseModal :open="true" :title="templateId ? 'Sửa mẫu bảng lương' : 'Tạo mẫu bảng lương'" width="1100px" @close="$emit('close')">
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
                <td><NSelect v-model:value="c.source" size="small" :options="sourceOptions" filterable tag clearable style="width: 190px" /></td>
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
            <thead><tr><th>Mã</th><th>Tên</th><th>Giá trị</th><th>Liên kết cấu hình</th><th>Ghi chú</th><th></th></tr></thead>
            <tbody>
              <tr v-for="(c, i) in constants" :key="c._k">
                <td><NInput v-model:value="c.code" size="small" style="width: 140px" /></td>
                <td><NInput v-model:value="c.name" size="small" style="width: 200px" /></td>
                <td><NInput v-model:value="c.value" size="small" style="width: 130px" /></td>
                <td><NSelect v-model:value="c.source" size="small" :options="cfgOptions" clearable style="width: 220px" /></td>
                <td><NInput v-model:value="c.note" size="small" style="width: 220px" /></td>
                <td class="te-ops"><button type="button" aria-label="Xóa hằng số" @click="constants.splice(i, 1)">×</button></td>
              </tr>
            </tbody>
          </table>
        </div>
      </template>

      <div v-if="checked" :class="checked.ok ? 'info-banner' : 'error-banner'" role="status" style="margin-top: 10px">
        <div>
          <div v-if="checked.ok">Định nghĩa hợp lệ. Thứ tự tính: {{ (checked.order || []).join(' → ') || '—' }}</div>
          <div v-for="(e, i) in checked.errors" :key="i">{{ e.message }}</div>
        </div>
      </div>
      <div v-if="saveError" class="error-banner" role="alert" style="margin-top: 10px"><span>{{ saveError }}</span></div>
    </StateBlock>

    <template #footer>
      <BaseButton variant="ghost" @click="$emit('close')">Đóng</BaseButton>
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
</template>

<script setup>
import { computed, onMounted, ref } from 'vue';
import { NCheckbox, NInput, NSelect } from 'naive-ui';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import ConfirmModal from '@/components/shared/ConfirmModal.vue';
import StateBlock from './StateBlock.vue';
import { usePayroll } from './payrollApi';
import { GROUPS, KIND_LABEL, errInfo } from './payrollUtil';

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
    children: g.items.filter((i) => !i.pattern).map((i) => ({ value: i.key, label: i.label, disabled: !i.available }))
  }))
);
const cfgOptions = computed(() => ((catalog.value.groups || []).find((g) => g.key === 'cfg')?.items || []).map((i) => ({ value: i.key, label: i.label })));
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
      checked.value = t.errors?.length ? { ok: false, errors: t.errors } : null;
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
  try {
    await fn();
  } catch (e) {
    saveError.value = e?.message || 'Thao tác không thành công';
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
const remove = () => run(async () => {
  await pr.del(`/templates/${props.templateId}`);
  confirmDelete.value = false;
  pr.toast.push('Đã xóa mẫu bảng lương', 'ok');
  emit('saved');
});

onMounted(load);
</script>

<style scoped>
.te-head { display: flex; justify-content: space-between; align-items: center; margin: 14px 0 6px; }
.te-table { border-collapse: collapse; font-size: 12.5px; }
.te-table th { text-align: left; padding: 4px; color: var(--ink-soft); }
.te-table td { padding: 3px 4px; vertical-align: middle; }
.te-ops { white-space: nowrap; }
.te-ops button { border: 1px solid var(--border); background: var(--surface); color: var(--ink); border-radius: var(--r-xs); margin-right: 3px; min-width: 24px; }
</style>
