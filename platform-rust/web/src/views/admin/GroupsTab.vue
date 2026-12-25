<template>
  <div class="adm-bar">
    <NInput v-model:value="q" clearable placeholder="Tìm tên, mã nhóm" style="max-width: 320px" />
    <BaseButton v-if="canAll" variant="primary" size="sm" @click="openForm(null)">Tạo nhóm</BaseButton>
  </div>
  <p class="faint">Nhóm ngoài phòng ban: tổ công tác, ban chỉ đạo, hội đồng. Thành viên thừa hưởng vai trò gán cho nhóm.</p>

  <StateView :state="list.state === 'ready' && !rows.length ? 'empty' : list.state" :message="list.message" icon="users" @retry="list.load">
    <DataTable :columns="cols" :rows="rows" :clickable="true" :scroll-x="980" @row-click="openMembers">
      <template #cell-name="{ row }">
        <b>{{ row.name }}</b> <span v-if="row.code" class="faint">({{ row.code }})</span>
        <StatusChip v-if="row.my_role" tone="info">{{ row.my_role === 'manager' ? 'Tôi quản lý' : 'Tôi là thành viên' }}</StatusChip>
        <div v-if="row.decision_ref" class="faint">{{ row.decision_ref }}</div>
      </template>
      <template #cell-managers="{ row }">{{ managerNames(row) || 'Chưa có' }}</template>
      <template #cell-roles="{ row }">{{ row.roles?.length ? row.roles.map((r) => r.name).join(', ') : 'Không' }}</template>
      <template #cell-time="{ row }">{{ period(row) }}</template>
      <template #cell-_actions="{ row }">
        <div class="adm-row" @click.stop>
          <BaseButton v-if="row.can_manage" size="sm" variant="secondary" @click="openForm(row)">Sửa</BaseButton>
          <BaseButton v-if="canAll" size="sm" variant="ghost" @click="remove(row)">Xóa</BaseButton>
        </div>
      </template>
    </DataTable>
  </StateView>

  <!-- Tạo / sửa nhóm -->
  <BaseModal :open="!!form" :title="editing ? 'Sửa nhóm' : 'Tạo nhóm người dùng'" width="640px" @close="form = null">
    <form v-if="form" id="grp-form" @submit.prevent="save">
      <div class="field-group"><label>Tên nhóm *</label><NInput v-model:value="form.name" maxlength="200" /></div>
      <div class="adm-grid">
        <div class="field-group"><label>Loại nhóm</label><NSelect v-model:value="form.kind" :options="KIND_OPTIONS" :disabled="!!editing && !canAll" /></div>
        <div class="field-group"><label>Mã nhóm (viết tắt)</label><NInput v-model:value="form.code" maxlength="40" /></div>
        <div class="field-group"><label>Ngày bắt đầu</label><input v-model="form.start_date" type="date" class="grp-date" /></div>
        <div class="field-group"><label>Ngày kết thúc</label><input v-model="form.end_date" type="date" class="grp-date" /></div>
      </div>
      <div class="field-group"><label>Căn cứ thành lập</label><NInput v-model:value="form.decision_ref" maxlength="200" placeholder="Quyết định số …" /></div>
      <div class="field-group"><label>Nhiệm vụ của nhóm</label><NInput v-model:value="form.description" type="textarea" :rows="3" maxlength="2000" /></div>
      <div class="field-group"><label>Người quản lý nhóm</label><UserSelect v-model="form.manager_ids" multiple include-inactive /></div>
      <div class="field-group"><label>Thành viên</label><UserSelect v-model="form.member_ids" multiple include-inactive :exclude-ids="form.manager_ids" /></div>
      <div v-if="canRoles" class="field-group">
        <label>Vai trò hệ thống thành viên được thừa hưởng</label>
        <NSelect v-model:value="form.roles" multiple :options="roleOptions" />
        <div class="faint">Thành viên có thêm quyền của vai trò được chọn trong thời gian thuộc nhóm. Không gán được vai trò quản trị hệ thống.</div>
      </div>
    </form>
    <template #footer>
      <BaseButton variant="ghost" @click="form = null">Hủy</BaseButton>
      <BaseButton variant="primary" :loading="busy" @click="save">Lưu</BaseButton>
    </template>
  </BaseModal>

  <!-- Thành viên nhóm -->
  <BaseModal :open="!!detail" :title="detail ? `Thành viên: ${detail.name}` : ''" width="780px" @close="closeMembers">
    <template v-if="detail">
      <p v-if="detail.description" class="faint">{{ detail.description }}</p>
      <div v-if="detail.can_manage" class="grp-add">
        <UserSelect v-model="adding" multiple :exclude-ids="detail.members.map((m) => m.user_id)" placeholder="Tìm người cần thêm..." />
        <label class="adm-row"><input v-model="addAsManager" type="checkbox" /> Là người quản lý</label>
        <BaseButton size="sm" variant="primary" :loading="busy" :disabled="!adding.length" @click="addMembers">Thêm vào nhóm</BaseButton>
      </div>
      <div v-if="!detail.members.length" class="faint">Nhóm chưa có thành viên.</div>
      <div v-else class="adm-list">
        <div v-for="m in detail.members" :key="m.user_id" class="adm-item">
          <div>
            <b>{{ m.full_name }}</b>
            <StatusChip v-if="m.role === 'manager'" tone="info">Quản lý nhóm</StatusChip>
            <StatusChip v-if="m.status !== 'active'" tone="todo">Đã nghỉ</StatusChip>
            <StatusChip v-if="m.account_type === 'guest'" tone="review">Khách</StatusChip>
            <div class="faint">{{ [m.department_name, m.position].filter(Boolean).join(' · ') }}</div>
          </div>
          <div v-if="detail.can_manage" class="adm-row">
            <BaseButton size="sm" variant="ghost" @click="editPosition(m)">Nhiệm vụ</BaseButton>
            <BaseButton size="sm" variant="ghost" :disabled="busy" @click="toggleManager(m)">{{ m.role === 'manager' ? 'Bỏ quản lý' : 'Đặt quản lý' }}</BaseButton>
            <BaseButton size="sm" variant="danger" @click="removeMember(m)">Gỡ</BaseButton>
          </div>
        </div>
      </div>
    </template>
  </BaseModal>

  <ConfirmModal v-bind="confirm.state" @close="confirm.close" @confirm="confirm.confirm" />
  <ConfirmModal
    :open="!!posMember"
    title="Nhiệm vụ trong nhóm"
    reason-mode="optional"
    reason-label="Nhiệm vụ (ví dụ: Tổ trưởng, Thư ký)"
    :initial-reason="posMember?.position || ''"
    ok-text="Lưu"
    :loading="busy"
    @close="posMember = null"
    @confirm="savePosition"
  />
</template>

<script setup>
import { computed, onMounted, ref } from 'vue';
import { NInput, NSelect } from 'naive-ui';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import DataTable from '@/components/ui/DataTable.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import StateView from '@/components/shared/StateView.vue';
import ConfirmModal from '@/components/shared/ConfirmModal.vue';
import UserSelect from '@/components/shared/UserSelect.vue';
import { adminApi } from '@/api/admin';
import { useAuthStore } from '@/stores/auth';
import { useDirectoryStore } from '@/stores/directory';
import { fmtDate, normText } from '@/utils/format';
import { listOf, useAction, useConfirm, useLoader } from './shared';

const KIND_OPTIONS = [
  { value: 'taskforce', label: 'Tổ công tác' },
  { value: 'steering', label: 'Ban chỉ đạo' },
  { value: 'council', label: 'Hội đồng' },
  { value: 'committee', label: 'Tiểu ban' },
  { value: 'other', label: 'Nhóm khác' }
];

const auth = useAuthStore();
const dir = useDirectoryStore();
// Chỉ để ẩn/hiện nút; máy chủ kiểm lại từng thao tác (và `can_manage` của từng nhóm do máy chủ trả).
const canAll = computed(() => auth.hasPerm('admin.groups.manage'));
const canRoles = computed(() => auth.hasPerm('admin.roles.manage'));

const list = useLoader(async () => listOf(await adminApi.groups()));
const q = ref('');
const rows = computed(() => {
  const n = normText(q.value.trim());
  return (list.data || []).filter((g) => !n || normText(`${g.name} ${g.code || ''} ${g.kind_label}`).includes(n));
});
const cols = [
  { key: 'name', label: 'Tên nhóm', minWidth: 220 },
  { key: 'kind_label', label: 'Loại', width: 110 },
  { key: 'member_count', label: 'Thành viên', width: 100 },
  { key: 'managers', label: 'Người quản lý', width: 170 },
  { key: 'roles', label: 'Vai trò thừa hưởng', width: 160 },
  { key: 'time', label: 'Thời gian', width: 160 },
  { key: '_actions', label: '', width: 140 }
];
const managerNames = (g) => (g.manager_ids || []).map((id) => dir.userName(id, '')).filter(Boolean).join(', ');
const period = (g) => (g.start_date || g.end_date ? `${fmtDate(g.start_date) || '…'} đến ${fmtDate(g.end_date) || '…'}` : '');

const { busy, run, toast } = useAction();
const confirm = useConfirm();

// ── Biểu mẫu nhóm ───────────────────────────────────────────────
const form = ref(null);
const editing = ref(null);
let initial = {};
const roleOptions = ref([]);
const TEXT = ['name', 'kind', 'code', 'decision_ref', 'start_date', 'end_date', 'description'];
const ARRAYS = ['manager_ids', 'member_ids', 'roles'];

async function openForm(group) {
  try {
    const d = group ? await adminApi.group(group.id) : null;
    if (canRoles.value && !roleOptions.value.length) {
      const r = await adminApi.roles();
      roleOptions.value = listOf(r?.items || r).filter((x) => x.code !== 'admin').map((x) => ({ value: x.code, label: x.name }));
    }
    const members = d?.members || [];
    const next = {
      manager_ids: members.filter((m) => m.role === 'manager').map((m) => m.user_id),
      member_ids: members.filter((m) => m.role !== 'manager').map((m) => m.user_id),
      roles: (d?.roles || []).map((r) => r.code)
    };
    for (const k of TEXT) next[k] = d?.[k] || (k === 'kind' ? 'taskforce' : '');
    editing.value = d;
    initial = JSON.parse(JSON.stringify(next));
    form.value = next;
  } catch (e) {
    toast.push(e.message || 'Không mở được nhóm', 'danger');
  }
}

async function save() {
  const f = form.value;
  if (!f) return;
  if (!f.name.trim()) { toast.push('Vui lòng nhập tên nhóm', 'danger'); return; }
  if (f.start_date && f.end_date && f.end_date < f.start_date) { toast.push('Ngày kết thúc phải sau ngày bắt đầu', 'danger'); return; }
  const body = {};
  for (const k of TEXT) body[k] = f[k];
  // Danh sách thành viên và vai trò chỉ gửi khi có đổi: gửi lên là máy chủ thay toàn bộ.
  for (const k of ARRAYS) {
    if (!editing.value || JSON.stringify(f[k]) !== JSON.stringify(initial[k])) body[k] = f[k];
  }
  if (!canRoles.value) delete body.roles;
  if (editing.value && !canAll.value) delete body.kind;
  const id = editing.value?.id;
  const ok = await run(() => (id ? adminApi.updateGroup(id, body) : adminApi.createGroup(body)), id ? 'Đã lưu nhóm' : 'Đã tạo nhóm');
  if (ok) {
    form.value = null;
    list.load();
  }
}

function remove(g) {
  confirm.ask({
    title: 'Xóa nhóm',
    message: `Xóa nhóm "${g.name}"? Thành viên không còn thừa hưởng vai trò của nhóm.`,
    okText: 'Xóa nhóm',
    action: async () => {
      const ok = await run(() => adminApi.deleteGroup(g.id), 'Đã xóa nhóm');
      if (ok) list.load();
      return ok;
    }
  });
}

// ── Thành viên ──────────────────────────────────────────────────
const detail = ref(null);
const adding = ref([]);
const addAsManager = ref(false);
const posMember = ref(null);
let changedMembers = false;

async function loadDetail(id) {
  try {
    detail.value = await adminApi.group(id);
  } catch (e) {
    detail.value = null;
    toast.push(e.message || 'Không tải được thành viên', 'danger');
  }
}

function openMembers(row) {
  adding.value = [];
  addAsManager.value = false;
  changedMembers = false;
  loadDetail(row.id);
}

function closeMembers() {
  detail.value = null;
  if (changedMembers) list.load();
}

async function memberChange(fn, okMsg) {
  const ok = await run(fn, okMsg);
  if (ok) {
    changedMembers = true;
    await loadDetail(detail.value.id);
  }
  return ok;
}

async function addMembers() {
  const ok = await memberChange(
    () => adminApi.addGroupMembers(detail.value.id, { user_ids: adding.value, role: addAsManager.value ? 'manager' : 'member' }),
    'Đã thêm thành viên'
  );
  if (ok) adding.value = [];
}

function toggleManager(m) {
  memberChange(() => adminApi.addGroupMembers(detail.value.id, { user_ids: [m.user_id], role: m.role === 'manager' ? 'member' : 'manager' }));
}

function removeMember(m) {
  confirm.ask({
    title: 'Gỡ khỏi nhóm',
    message: `Gỡ ${m.full_name} khỏi nhóm?`,
    okText: 'Gỡ',
    action: () => memberChange(() => adminApi.removeGroupMember(detail.value.id, m.user_id), 'Đã gỡ')
  });
}

function editPosition(m) {
  posMember.value = m;
}

async function savePosition(text) {
  const m = posMember.value;
  // Phải gửi kèm vai trò hiện tại: máy chủ coi thiếu `role` là "thành viên" và sẽ hạ người quản lý nhóm.
  const ok = await memberChange(() => adminApi.addGroupMembers(detail.value.id, { user_ids: [m.user_id], role: m.role, position: text }), 'Đã lưu nhiệm vụ');
  if (ok) posMember.value = null;
}

onMounted(() => {
  dir.load();
  list.load();
});
</script>

<style scoped>
.grp-date { width: 100%; min-height: 34px; padding: 0 10px; border: 1px solid var(--border); border-radius: var(--r-sm); background: var(--surface); color: var(--ink); }
.grp-add { display: flex; flex-direction: column; align-items: flex-start; gap: 8px; margin-bottom: 14px; }
.grp-add > .n-select { width: 100%; }
</style>
