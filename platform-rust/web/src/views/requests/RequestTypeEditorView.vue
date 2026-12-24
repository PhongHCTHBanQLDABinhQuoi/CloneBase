<template>
  <AppShell>
    <PageHeader :title="isNew ? 'Thêm loại đề xuất' : `Thiết kế loại: ${form.name || ''}`" subtitle="Cấu hình thông tin, bộ đếm, biểu mẫu nhập liệu và luồng phê duyệt">
      <template #actions>
        <RouterLink to="/requests/types"><BaseButton variant="ghost"><AppIcon name="arrowLeft" :size="14" /><span>Danh sách loại</span></BaseButton></RouterLink>
        <BaseButton v-if="!isNew" variant="secondary" @click="openTemplates">Mẫu in Word</BaseButton>
        <BaseButton variant="secondary" @click="previewOpen = true">Xem trước biểu mẫu</BaseButton>
        <BaseButton variant="primary" :loading="saving" @click="save">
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
            <div class="field-group"><label>Danh mục (nhóm)</label><NInput v-model:value="form.group_name" placeholder="VD: Hành chính, Tài chính..." /></div>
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
            <div class="field-group"><label>Mẫu số ({counter}, {day}, {month}, {year})</label><NInput v-model:value="form.counter_pattern" placeholder="DX-{year}-{counter}" /></div>
            <div class="field-group"><label>Giá trị bắt đầu</label><NInputNumber v-model:value="form.counter_value" :min="0" style="width: 100%" /></div>
          </div>
          <div class="field-row" style="margin-top: 10px">
            <div class="field-group"><label>Giới hạn phòng sử dụng (trống = tất cả)</label><DeptSelect v-model="form.allow_depts" multiple /></div>
            <div class="field-group"><label>Giới hạn người sử dụng (trống = tất cả)</label><UserSelect v-model="form.allow_users" multiple /></div>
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
                <NInput v-if="f.type === 'select'" :value="(f.options || []).join(', ')" size="small" placeholder="Các lựa chọn, ngăn cách bằng dấu phẩy" @update:value="(v) => f.options = v.split(',').map((s) => s.trim()).filter(Boolean)" />
                <template v-if="f.type === 'formula'">
                  <NInput v-model:value="f.formula" size="small" placeholder="Công thức VD: so_luong * don_gia" />
                  <span v-if="validateFormula(f.formula)" class="te-err">{{ validateFormula(f.formula) }}</span>
                </template>
                <NInput v-model:value="f.help" size="small" placeholder="Hướng dẫn nhập (tùy chọn)" />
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
          <div v-if="!form.steps.length" class="faint">Không có bước duyệt — đề xuất sẽ được tự động duyệt khi gửi.</div>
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
                <NInput v-if="s.approver_type === 'role'" v-model:value="s.role" size="small" placeholder="Mã vai trò" />
                <NInput v-model:value="s.note" size="small" placeholder="Ghi chú bước (tùy chọn)" />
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
          <b>{{ pt.name }}</b>
          <BaseButton variant="ghost" size="sm" @click="deleteTemplate(pt.id)">Xóa</BaseButton>
        </div>
      </div>
    </BaseModal>
  </AppShell>
</template>

<script setup>
import { computed, onMounted, reactive, ref } from 'vue';
import { RouterLink, useRoute, useRouter } from 'vue-router';
import { NCheckbox, NInput, NInputNumber, NSelect } from 'naive-ui';
import { api } from '@/api/client';
import { requestsApi } from '@/api/requests';
import { useToastStore } from '@/stores/toast';
import { slugKey } from '@/utils/format';
import { validateFormula } from '@/utils/formula';
import { APPROVER_TYPE_OPTIONS, FIELD_TYPE_OPTIONS, MODE_LABELS } from './requestsShared';
import AppShell from '@/components/layout/AppShell.vue';
import PageHeader from '@/components/ui/PageHeader.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import AppIcon from '@/components/ui/AppIcon.vue';
import StateView from '@/components/shared/StateView.vue';
import UserSelect from '@/components/shared/UserSelect.vue';
import DeptSelect from '@/components/shared/DeptSelect.vue';
import DynamicFormFields from './DynamicFormFields.vue';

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
  counter_pattern: 'DX-{year}-{counter}',
  counter_value: 0,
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
  if (errStatus.value === 403) return 'forbidden';
  if (errStatus.value === 404) return 'not-found';
  if (errorMsg.value) return 'error';
  return 'ready';
});

function addField() {
  form.fields.push({ key: '', label: '', type: 'text', required: false, help: '', options: [] });
}
function addStep() {
  form.steps.push({ key: `step_${Date.now()}`, name: `Bước ${form.steps.length + 1}`, approver_type: 'manager', mode: 'sequential', sla_hours: 24, required: true });
}
function moveItem(arr, idx, dir) {
  const target = idx + dir;
  if (target < 0 || target >= arr.length) return;
  const tmp = arr[idx];
  arr[idx] = arr[target];
  arr[target] = tmp;
}

async function load() {
  if (isNew.value) return;
  loading.value = true;
  errStatus.value = 0;
  errorMsg.value = '';
  try {
    const t = await requestsApi.typeDetail(route.params.id);
    Object.assign(form, {
      name: t.name || '',
      group_name: t.group_name || '',
      description: t.description || '',
      is_active: t.is_active !== 0,
      attach_label: t.attach_label || '',
      attach_required: Boolean(t.attach_required),
      sla_editable: Boolean(t.sla_editable),
      print_approved_only: Boolean(t.print_approved_only),
      counter_enabled: Boolean(t.counter_enabled),
      counter_pattern: t.counter_pattern || 'DX-{year}-{counter}',
      counter_value: Number(t.counter_value) || 0,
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
    printTemplates.value = Array.isArray(res) ? res : [];
  } catch { printTemplates.value = []; }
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
@media (max-width: 820px) {
  .te-row-grid { grid-template-columns: 1fr; }
}
</style>
