<template>
  <StateView :state="list.state" :message="list.message" @retry="list.load">
    <div class="adm-split">
      <div v-for="s in sections" :key="s.kind">
        <div class="adm-bar">
          <h3 class="adm-h" style="margin: 0">{{ s.title }} ({{ s.rows.length }})</h3>
          <BaseButton v-if="canManage" size="sm" @click="openForm(s.kind, null)">Thêm</BaseButton>
        </div>
        <StateView :state="s.rows.length ? 'ready' : 'empty'" icon="building">
          <DeptTree v-if="s.kind === 'departments'" :rows="s.rows" :can-manage="canManage" @open="(r) => openForm(s.kind, r)" @move="moveDept" />
          <DataTable v-else :columns="s.cols" :rows="s.rows" :clickable="canManage" :scroll-x="520" @row-click="(r) => openForm(s.kind, r)" />
        </StateView>
      </div>
    </div>
  </StateView>

  <BaseModal :open="open" :title="`${editing ? 'Sửa' : 'Thêm'} ${isDept ? 'phòng ban' : 'chức danh'}`" width="560px" @close="open = false">
    <div class="adm-grid">
      <div class="field-group"><label>Tên *</label><NInput v-model:value="f.name" :maxlength="isDept ? 200 : 120" /></div>
      <div class="field-group"><label>Mã</label><NInput v-model:value="f.code" :maxlength="30" /></div>
      <template v-if="isDept">
        <div class="field-group"><label>Đơn vị cấp trên</label><DeptSelect v-model="f.parent_id" :exclude-ids="editing ? [editing.id] : []" /></div>
        <div class="field-group"><label>Loại đơn vị</label><NSelect v-model:value="f.kind" clearable :options="kindOptions" /></div>
        <div class="field-group"><label>Trưởng đơn vị</label><UserSelect v-model="f.head_user_id" /></div>
        <div class="field-group"><label>Phó đơn vị</label><UserSelect v-model="f.deputy_user_id" /></div>
        <div class="field-group"><label>Lãnh đạo phụ trách</label><UserSelect v-model="f.leader_user_id" /></div>
        <div class="field-group"><label>Điện thoại</label><NInput v-model:value="f.phone" :maxlength="30" /></div>
      </template>
      <template v-else>
        <div class="field-group"><label>Cấp (1–9)</label><NInputNumber v-model:value="f.level" :min="1" :max="9" :precision="0" clearable style="width: 100%" /></div>
        <div class="field-group"><label>Nhóm công việc</label><NSelect v-model:value="f.job_group" clearable :options="jobOptions" /></div>
      </template>
      <div class="field-group"><label>Thứ tự</label><NInputNumber v-model:value="f.sort_order" :precision="0" clearable style="width: 100%" /></div>
    </div>
    <div class="field-group" style="margin-bottom: 0"><label>Mô tả</label><NInput v-model:value="f.description" type="textarea" :rows="2" :maxlength="2000" /></div>
    <div v-if="isDept && editing && canMerge" class="field-group" style="margin-top: 14px">
      <label>Gộp đơn vị này vào đơn vị khác</label>
      <div class="adm-row">
        <DeptSelect v-model="mergeInto" :exclude-ids="[editing.id]" />
        <BaseButton variant="danger" :disabled="!mergeInto" @click="merge">Gộp</BaseButton>
      </div>
      <p class="faint">Người và đơn vị trực thuộc chuyển sang đơn vị nhận; đơn vị này bị xóa. Hồ sơ cũ vẫn ghi theo đơn vị cũ.</p>
    </div>
    <details v-if="isDept && editing && canMerge" class="field-group" style="margin-top: 10px">
      <summary>Tách đơn vị này</summary>
      <label>Tên đơn vị mới</label>
      <NInput v-model:value="split.name" :maxlength="200" />
      <label>Mã (tùy chọn)</label>
      <NInput v-model:value="split.code" :maxlength="30" />
      <label>Người chuyển sang đơn vị mới</label>
      <NSelect v-model:value="split.user_ids" multiple filterable :options="memberOptions" />
      <label>Đơn vị trực thuộc chuyển theo</label>
      <NSelect v-model:value="split.child_ids" multiple filterable :options="childOptions" />
      <p class="faint">Đơn vị mới ngang cấp, cùng loại. Trưởng, phó đơn vị chưa được đặt; vai trò và hồ sơ cũ không đổi.</p>
      <BaseButton variant="secondary" :loading="busy" :disabled="!split.name.trim() || !(split.user_ids.length || split.child_ids.length)" @click="doSplit">Tách</BaseButton>
    </details>
    <template #footer>
      <BaseButton v-if="editing" variant="danger" @click="remove">Xóa</BaseButton>
      <BaseButton variant="ghost" @click="open = false">Hủy</BaseButton>
      <BaseButton :loading="busy" @click="submit">Lưu</BaseButton>
    </template>
  </BaseModal>
  <ConfirmModal v-bind="confirm.state" @close="confirm.close" @confirm="confirm.confirm" />
</template>

<script setup>
import { computed, onMounted, reactive, ref } from 'vue';
import { NInput, NInputNumber, NSelect } from 'naive-ui';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import DataTable from '@/components/ui/DataTable.vue';
import StateView from '@/components/shared/StateView.vue';
import ConfirmModal from '@/components/shared/ConfirmModal.vue';
import DeptSelect from '@/components/shared/DeptSelect.vue';
import DeptTree from './DeptTree.vue';
import UserSelect from '@/components/shared/UserSelect.vue';
import { adminApi } from '@/api/admin';
import { useAuthStore } from '@/stores/auth';
import { useDirectoryStore } from '@/stores/directory';
import { DEPT_KINDS, JOB_GROUPS, listOf, toOptions, useAction, useConfirm, useLoader } from './shared';

const auth = useAuthStore();
const dir = useDirectoryStore();
const canManage = computed(() => auth.hasPerm('admin.departments.manage'));
const canMerge = computed(() => canManage.value && auth.hasPerm('admin.users.manage'));
const mergeInto = ref(null);
const split = reactive({ name: '', code: '', user_ids: [], child_ids: [] });
const memberOptions = computed(() => dir.activeUsers.filter((u) => u.department_id === editing.value?.id).map((u) => ({ label: u.full_name, value: u.id })));
const childOptions = computed(() => (list.data?.departments || []).filter((d) => d.parent_id === editing.value?.id).map((d) => ({ label: d.name, value: d.id })));
const list = useLoader(async () => {
  const [d, p] = await Promise.all([adminApi.departments(), adminApi.positions()]);
  return { departments: listOf(d), positions: listOf(p) };
});
const sections = computed(() => [
  {
    kind: 'departments',
    title: 'Phòng ban',
    rows: list.data?.departments || [],
    cols: [{ key: 'name', label: 'Tên' }, { key: 'code', label: 'Mã', width: 100 }, { key: 'member_count', label: 'Nhân sự', width: 90, align: 'right' }]
  },
  {
    kind: 'positions',
    title: 'Chức danh',
    rows: (list.data?.positions || []).map((p) => ({
      ...p,
      group_label: JOB_GROUPS[p.job_group] || '—',
      user_count: dir.activeUsers.filter((u) => u.position_id === p.id).length
    })),
    cols: [{ key: 'name', label: 'Tên' }, { key: 'code', label: 'Mã', width: 90 }, { key: 'level', label: 'Cấp', width: 60, align: 'right' }, { key: 'group_label', label: 'Nhóm đánh giá', width: 130 }, { key: 'user_count', label: 'Người', width: 70, align: 'right' }]
  }
]);
const kindOptions = toOptions(DEPT_KINDS);
const jobOptions = toOptions(JOB_GROUPS);

const DEPT_KEYS = ['name', 'code', 'parent_id', 'kind', 'head_user_id', 'deputy_user_id', 'leader_user_id', 'description', 'phone', 'sort_order'];
const POS_KEYS = ['name', 'code', 'level', 'job_group', 'description', 'sort_order'];
const { busy, run, toast } = useAction();
const confirm = useConfirm();
const open = ref(false);
const kind = ref('departments');
const editing = ref(null);
const f = reactive({});
const isDept = computed(() => kind.value === 'departments');
const keys = () => (isDept.value ? DEPT_KEYS : POS_KEYS);

function openForm(k, row) {
  kind.value = k;
  editing.value = row;
  mergeInto.value = null;
  Object.assign(split, { name: '', code: '', user_ids: [], child_ids: [] });
  for (const key of keys()) f[key] = row?.[key] ?? null;
  open.value = true;
}
function reload() {
  list.load();
  dir.load(true);
}
async function submit() {
  if (!String(f.name || '').trim()) return toast.push('Nhập tên', 'warn');
  const body = {};
  for (const key of keys()) {
    const v = typeof f[key] === 'string' ? f[key].trim() : f[key];
    if (editing.value) {
      if ((v ?? '') !== (editing.value[key] ?? '')) body[key] = v === '' ? null : v;
    } else if (v !== null && v !== '') body[key] = v;
  }
  const ok = await run(() => (editing.value ? adminApi.updateOrg(kind.value, editing.value.id, body) : adminApi.createOrg(kind.value, body)), 'Đã lưu');
  if (ok) {
    open.value = false;
    reload();
  }
}
function moveDept({ row, parent }) {
  confirm.ask({
    title: 'Chuyển đơn vị',
    message: parent ? `Chuyển "${row.name}" về trực thuộc "${parent.name}"?` : `Đưa "${row.name}" lên cấp cao nhất?`,
    okText: 'Chuyển',
    action: async () => { if (await run(() => adminApi.updateOrg('departments', row.id, { parent_id: parent?.id ?? null }), 'Đã chuyển')) reload(); }
  });
}
function merge() {
  const row = editing.value;
  const into = list.data.departments.find((d) => d.id === mergeInto.value);
  if (!into) return;
  confirm.ask({
    title: 'Xác nhận gộp đơn vị',
    message: `Gộp "${row.name}" (${row.member_count ?? 0} người) vào "${into.name}"? Đơn vị "${row.name}" sẽ bị xóa, không hoàn tác được.`,
    okText: 'Gộp',
    action: async () => {
      if (await run(() => adminApi.mergeDept(row.id, into.id), 'Đã gộp')) {
        open.value = false;
        reload();
      }
    }
  });
}
function doSplit() {
  const row = editing.value;
  confirm.ask({
    title: 'Xác nhận tách đơn vị',
    message: `Lập đơn vị "${split.name.trim()}" và chuyển ${split.user_ids.length} người, ${split.child_ids.length} đơn vị trực thuộc từ "${row.name}" sang?`,
    okText: 'Tách',
    action: async () => {
      if (await run(() => adminApi.splitDept(row.id, { ...split }), 'Đã tách đơn vị')) {
        open.value = false;
        reload();
      }
    }
  });
}
function remove() {
  const row = editing.value;
  const k = kind.value;
  confirm.ask({
    title: 'Xác nhận xóa',
    message: `Xóa "${row.name}"?`,
    okText: 'Xóa',
    action: async () => {
      const ok = await run(() => adminApi.deleteOrg(k, row.id), 'Đã xóa');
      if (ok) {
        open.value = false;
        reload();
      }
      return ok;
    }
  });
}

onMounted(() => {
  list.load();
  dir.load();
});
</script>
