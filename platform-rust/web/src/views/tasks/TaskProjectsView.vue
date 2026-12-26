<template>
  
    <PageHeader title="Dự án" subtitle="Quản lý dự án công việc và mẫu dự án">
      <template #actions>
        <RouterLink to="/tasks"><BaseButton variant="ghost"><AppIcon name="arrowLeft" :size="14" /><span>Công việc</span></BaseButton></RouterLink>
        <BaseButton v-if="canCreate" variant="primary" @click="createOpen = true"><AppIcon name="plus" :size="14" /><span>Tạo dự án</span></BaseButton>
      </template>
    </PageHeader>

    <div class="pr-tabs" role="tablist">
      <button v-for="t in tabs" :key="t.key" type="button" role="tab" :class="['pr-tab', { active: activeTab === t.key }]" @click="activeTab = t.key">
        {{ t.label }}
      </button>
    </div>

    <StateView :state="viewState" icon="kanban" title="Chưa có dự án nào" :message="errorMsg" @retry="load">
      <div v-if="activeTab !== 'templates'" class="pr-grid">
        <RouterLink v-for="p in projects" :key="p.id" :to="`/tasks/projects/${p.id}`" class="pr-card">
          <div class="pr-head">
            <span class="pr-dot" :style="{ background: p.color || 'var(--accent)' }" />
            <b>{{ p.name }}</b>
            <StatusChip :tone="p.status === 'closed' ? 'todo' : 'done'">{{ p.status === 'closed' ? 'Đã đóng' : 'Đang thực hiện' }}</StatusChip>
          </div>
          <div class="faint">{{ p.code ? `${p.code} · ` : '' }}{{ p.department_name || 'Chưa gắn phòng' }}</div>
          <div class="pr-prog">
            <div class="pr-prog-fill" :style="{ width: `${pct(p)}%` }" />
          </div>
          <div class="pr-meta faint tabular">
            <span>{{ p.done_count || 0 }}/{{ p.task_count || 0 }} việc xong</span>
            <span v-if="p.overdue_count" class="pr-late">{{ p.overdue_count }} quá hạn</span>
            <span>{{ p.member_count || 0 }} thành viên</span>
            <span v-if="p.owner_name">QL: {{ p.owner_name }}</span>
          </div>
        </RouterLink>
      </div>

      <div v-else class="pr-grid">
        <div v-for="tpl in templates" :key="tpl.id" class="pr-card">
          <b>{{ tpl.name }}</b>
          <p class="faint" style="margin: 4px 0">{{ tpl.description || 'Không có mô tả.' }}</p>
          <div style="display: flex; gap: 6px; margin-top: auto; flex-wrap: wrap">
            <BaseButton variant="primary" size="sm" @click="useTemplate(tpl)">Tạo từ mẫu</BaseButton>
            <BaseButton variant="secondary" size="sm" @click="openTplDetail(tpl)">Chi tiết</BaseButton>
            <BaseButton v-if="tpl.can_manage" variant="secondary" size="sm" @click="openEditTpl(tpl)">Sửa</BaseButton>
            <BaseButton v-if="tpl.can_manage" variant="ghost" size="sm" @click="delTemplate(tpl.id)">Xóa</BaseButton>
          </div>
        </div>
      </div>
    </StateView>

    <BaseModal :open="createOpen" title="Tạo dự án mới" width="540px" @close="createOpen = false">
      <div class="field-group"><label>Tên dự án *</label><NInput v-model:value="form.name" /></div>
      <div class="field-row">
        <div class="field-group"><label>Mã dự án</label><NInput v-model:value="form.code" /></div>
        <div class="field-group"><label>Phòng chủ trì</label><DeptSelect v-model="form.department_id" /></div>
      </div>
      <div class="field-row">
        <div class="field-group"><label>Người quản lý</label><UserSelect v-model="form.owner_id" /></div>
        <div class="field-group"><label>Phạm vi xem</label><NSelect v-model:value="form.visibility" :options="visOpts" /></div>
      </div>
      <div class="field-row">
        <div class="field-group"><label>Ngày bắt đầu</label><NDatePicker v-model:formatted-value="form.start_date" type="date" value-format="yyyy-MM-dd" format="dd/MM/yyyy" clearable style="width: 100%" /></div>
        <div class="field-group"><label>Ngày kết thúc</label><NDatePicker v-model:formatted-value="form.end_date" type="date" value-format="yyyy-MM-dd" format="dd/MM/yyyy" clearable style="width: 100%" /></div>
      </div>
      <div class="field-group"><label>Đồng quản lý</label><UserSelect v-model="form.co_managers" multiple /></div>
      <div class="field-group"><label>Thành viên</label><UserSelect v-model="form.members" multiple /></div>
      <div class="field-group"><label>Các nhóm việc ban đầu (mỗi dòng một nhóm)</label><NInput v-model:value="form.sections_text" type="textarea" :rows="2" placeholder="Khảo sát&#10;Thiết kế&#10;Nghiệm thu" /></div>
      <div class="field-group" style="margin-bottom: 0"><label>Mô tả</label><NInput v-model:value="form.description" type="textarea" :rows="2" /></div>
      <template #footer>
        <BaseButton variant="ghost" @click="createOpen = false">Hủy</BaseButton>
        <BaseButton variant="primary" :disabled="!form.name.trim()" @click="createProject">Tạo dự án</BaseButton>
      </template>
    </BaseModal>

    <BaseModal :open="!!viewTpl" :title="viewTpl?.name || 'Chi tiết mẫu dự án'" width="520px" @close="viewTpl = null">
      <template v-if="viewTpl">
        <p class="faint" style="margin-top: 0">{{ viewTpl.description || 'Không có mô tả.' }}</p>
        <div v-if="viewTpl.sections?.length" style="margin-bottom: 10px">
          <b>Nhóm việc ({{ viewTpl.sections.length }}):</b>
          <span class="faint"> {{ viewTpl.sections.map((s) => s.name || s).join(', ') }}</span>
        </div>
        <div v-if="viewTpl.milestones?.length" style="margin-bottom: 10px">
          <b>Mốc ({{ viewTpl.milestones.length }}):</b>
          <span class="faint"> {{ viewTpl.milestones.map((m) => m.name).join(', ') }}</span>
        </div>
        <div v-if="viewTpl.fields?.length" style="margin-bottom: 10px">
          <b>Trường tùy chỉnh ({{ viewTpl.fields.length }}):</b>
          <span class="faint"> {{ viewTpl.fields.map((f) => f.name).join(', ') }}</span>
        </div>
        <div v-if="viewTpl.duration_days || viewTpl.deps" class="faint" style="margin-bottom: 10px">
          {{ viewTpl.duration_days ? `Thời gian ${viewTpl.duration_days} ngày` : '' }}{{ viewTpl.duration_days && viewTpl.deps ? ' · ' : '' }}{{ viewTpl.deps ? `${viewTpl.deps} phụ thuộc` : '' }}
        </div>
        <div v-if="viewTpl.tasks?.length">
          <b>Công việc mẫu ({{ viewTpl.tasks.length }}):</b>
          <ul style="margin: 6px 0 0; padding-left: 18px; font-size: 13px">
            <li v-for="(t, i) in viewTpl.tasks" :key="i" :style="t.sub ? { marginLeft: '16px' } : null">{{ t.title }}</li>
          </ul>
        </div>
      </template>
      <template #footer>
        <BaseButton variant="ghost" @click="viewTpl = null">Đóng</BaseButton>
        <BaseButton variant="primary" @click="useTemplate(viewTpl); viewTpl = null">Tạo dự án từ mẫu</BaseButton>
      </template>
    </BaseModal>

    <BaseModal :open="!!useTpl" title="Tạo dự án từ mẫu" width="440px" @close="useTpl = null">
      <div class="field-group"><label>Tên dự án mới *</label><NInput v-model:value="useForm.name" /></div>
      <div class="field-group"><label>Ngày bắt đầu *</label><NDatePicker v-model:formatted-value="useForm.start_date" type="date" value-format="yyyy-MM-dd" format="dd/MM/yyyy" style="width: 100%" /></div>
      <NCheckbox v-model:checked="useForm.copy_members">Chép thành viên và người thực hiện lưu trong mẫu (nếu có)</NCheckbox>
      <template #footer>
        <BaseButton variant="ghost" @click="useTpl = null">Hủy</BaseButton>
        <BaseButton variant="primary" :disabled="!useForm.name.trim() || !useForm.start_date" @click="instantiate">Tạo dự án</BaseButton>
      </template>
    </BaseModal>

    <BaseModal :open="!!editTpl" title="Sửa mẫu dự án" width="440px" @close="editTpl = null">
      <div class="field-group"><label>Tên mẫu *</label><NInput v-model:value="tplForm.name" /></div>
      <div class="field-group" style="margin-bottom: 0"><label>Mô tả</label><NInput v-model:value="tplForm.description" type="textarea" :rows="3" /></div>
      <template #footer>
        <BaseButton variant="ghost" @click="editTpl = null">Hủy</BaseButton>
        <BaseButton variant="primary" :disabled="!tplForm.name.trim()" @click="saveTpl">Lưu</BaseButton>
      </template>
    </BaseModal>
  
</template>

<script setup>
import { computed, reactive, ref, watch } from 'vue';
import { RouterLink, useRouter } from 'vue-router';
import { NCheckbox, NDatePicker, NInput, NSelect } from 'naive-ui';
import { api } from '@/api/client';
import { tasksApi } from '@/api/tasks';
import { useAuthStore } from '@/stores/auth';
import { useToastStore } from '@/stores/toast';
import { todayIso } from '@/utils/format';
import PageHeader from '@/components/ui/PageHeader.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import AppIcon from '@/components/ui/AppIcon.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import StateView from '@/components/shared/StateView.vue';
import UserSelect from '@/components/shared/UserSelect.vue';
import DeptSelect from '@/components/shared/DeptSelect.vue';

const router = useRouter();
const auth = useAuthStore();
const toast = useToastStore();

const tabs = [
  { key: 'active', label: 'Đang thực hiện' },
  { key: 'closed', label: 'Đã đóng' },
  { key: 'templates', label: 'Mẫu dự án' }
];
const activeTab = ref('active');
const projects = ref([]);
const templates = ref([]);
const loading = ref(true);
const errorMsg = ref('');
const createOpen = ref(false);
const viewTpl = ref(null);
const editTpl = ref(null);
const useTpl = ref(null);
const useForm = reactive({ name: '', start_date: null, copy_members: true });
const tplForm = reactive({ name: '', description: '' });
const form = reactive({
  name: '', code: '', department_id: null, owner_id: null, visibility: 'members',
  start_date: null, end_date: null, co_managers: [], members: [], sections_text: '', description: ''
});
const visOpts = [
  { value: 'members', label: 'Chỉ thành viên' },
  { value: 'department', label: 'Trong phòng' },
  { value: 'public', label: 'Toàn cơ quan' }
];

const canCreate = computed(() => auth.hasPerm('tasks.project.create') || auth.user?.is_admin);
const pct = (p) => (p.task_count ? Math.round(((p.done_count || 0) / p.task_count) * 100) : 0);
const viewState = computed(() => {
  if (loading.value) return 'loading';
  if (errorMsg.value) return 'error';
  if (activeTab.value === 'templates' ? !templates.value.length : !projects.value.length) return 'empty';
  return 'ready';
});

async function load() {
  loading.value = true;
  errorMsg.value = '';
  try {
    if (activeTab.value === 'templates') {
      const r = await tasksApi.templates();
      templates.value = Array.isArray(r) ? r : [];
    } else {
      const r = await tasksApi.projects({ status: activeTab.value });
      projects.value = Array.isArray(r) ? r : [];
    }
  } catch (e) {
    errorMsg.value = e.message || 'Không tải được danh sách dự án.';
  } finally {
    loading.value = false;
  }
}

async function createProject() {
  try {
    const sections = form.sections_text.split('\n').map((s) => s.trim()).filter(Boolean);
    const body = {
      name: form.name, code: form.code, department_id: form.department_id, owner_id: form.owner_id,
      visibility: form.visibility, start_date: form.start_date || undefined, end_date: form.end_date || undefined,
      managers: form.co_managers, members: form.members, sections: sections.length ? sections : undefined,
      description: form.description
    };
    const r = await tasksApi.createProject(body);
    createOpen.value = false;
    Object.assign(form, { name: '', code: '', department_id: null, owner_id: null, visibility: 'members', start_date: null, end_date: null, co_managers: [], members: [], sections_text: '', description: '' });
    toast.push('Đã tạo dự án.', 'success');
    if (r?.id) router.push(`/tasks/projects/${r.id}`);
    else load();
  } catch (e) { toast.push(e.message, 'error'); }
}

async function openTplDetail(tpl) {
  try {
    const r = await api.get(`/api/tasks/templates/${tpl.id}`);
    viewTpl.value = r || tpl;
  } catch { viewTpl.value = tpl; }
}
function openEditTpl(tpl) {
  editTpl.value = tpl;
  tplForm.name = tpl.name || '';
  tplForm.description = tpl.description || '';
}
async function saveTpl() {
  if (!editTpl.value) return;
  try {
    await tasksApi.updateTemplate(editTpl.value.id, { name: tplForm.name.trim(), description: tplForm.description.trim() });
    editTpl.value = null;
    toast.push('Đã cập nhật mẫu dự án.', 'success');
    load();
  } catch (e) { toast.push(e.message, 'error'); }
}

// Máy chủ bắt buộc tên và ngày bắt đầu (ngày của việc, mốc tính lệch từ ngày này).
function useTemplate(tpl) {
  Object.assign(useForm, { name: tpl.name || '', start_date: todayIso(), copy_members: true });
  useTpl.value = tpl;
}
async function instantiate() {
  try {
    const r = await tasksApi.instantiateTemplate(useTpl.value.id, { name: useForm.name.trim(), start_date: useForm.start_date, copy_members: useForm.copy_members });
    useTpl.value = null;
    toast.push('Đã tạo dự án từ mẫu.', 'success');
    if (r?.id) router.push(`/tasks/projects/${r.id}`);
  } catch (e) { toast.push(e.message, 'error'); }
}

async function delTemplate(tid) {
  try { await tasksApi.deleteTemplate(tid); load(); } catch (e) { toast.push(e.message, 'error'); }
}

watch(activeTab, load, { immediate: true });
</script>

<style scoped>
.pr-tabs { display: flex; gap: 6px; margin-bottom: 16px; border-bottom: 1px solid var(--border); padding-bottom: 10px; }
.pr-tab { padding: 6px 14px; border-radius: var(--r-pill); border: 1px solid var(--border); background: var(--surface); color: var(--ink-soft); font-size: 13px; font-weight: 600; }
.pr-tab.active { background: var(--accent); border-color: var(--accent); color: #fff; }
.pr-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 14px; }
.pr-card {
  display: flex; flex-direction: column; gap: 8px;
  background: var(--surface); border: 1px solid var(--border); border-radius: var(--r-lg);
  padding: 15px 16px; box-shadow: var(--sh-1); transition: border-color var(--t-fast);
}
.pr-card:hover { border-color: var(--accent); }
.pr-head { display: flex; align-items: center; gap: 8px; }
.pr-head b { flex: 1; font-size: 14.5px; }
.pr-dot { width: 10px; height: 10px; border-radius: 50%; flex-shrink: 0; }
.pr-prog { height: 6px; border-radius: 6px; background: var(--surface-3); overflow: hidden; }
.pr-prog-fill { height: 100%; background: var(--accent); }
.pr-meta { display: flex; flex-wrap: wrap; gap: 10px; font-size: 12px; }
.pr-late { color: var(--danger); font-weight: 600; }
@media (max-width: 960px) { .pr-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
@media (max-width: 600px) { .pr-grid { grid-template-columns: 1fr; } }
</style>
