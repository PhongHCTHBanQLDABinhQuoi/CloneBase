<template>
  <StateView :state="list.state" :message="list.message" @retry="list.load">
    <div class="adm-row" style="margin-bottom: 10px">
      <BaseButton size="sm" :variant="grid ? 'secondary' : 'primary'" :aria-pressed="!grid" @click="setQuery({ view: '' })">Theo vai trò</BaseButton>
      <BaseButton size="sm" :variant="grid ? 'primary' : 'secondary'" :aria-pressed="grid" @click="setQuery({ view: 'grid' })">Lưới quyền × vai trò</BaseButton>
    </div>
    <RoleMatrix v-if="grid" :roles="roles" :groups="groups" :can-manage="canManage" @saved="list.load" />
    <div v-else class="adm-split">
      <div>
        <div class="adm-bar">
          <h3 class="adm-h" style="margin: 0">Vai trò ({{ roles.length }})</h3>
          <BaseButton v-if="canManage" size="sm" @click="openForm(null)">Thêm vai trò</BaseButton>
        </div>
        <DataTable :columns="cols" :rows="roles" :selected-key="selected?.id ?? null" :scroll-x="420" @row-click="(r) => setQuery({ id: r.id })">
          <template #cell-is_system="{ row }"><StatusChip :tone="row.is_system ? 'info' : 'done'">{{ row.is_system ? 'Hệ thống' : 'Tùy chỉnh' }}</StatusChip></template>
        </DataTable>
      </div>

      <BaseCard>
        <StateView v-if="!selected" state="empty" icon="shield" title="Chọn một vai trò để xem quyền" />
        <template v-else>
          <div class="adm-bar">
            <div>
              <h3 class="adm-h" style="margin: 0">{{ selected.name }}</h3>
              <span class="faint">{{ selected.code }}{{ selected.description ? ` · ${selected.description}` : '' }}</span>
            </div>
            <div v-if="canManage" class="adm-row">
              <BaseButton size="sm" variant="secondary" @click="openForm(selected)">Sửa tên</BaseButton>
              <BaseButton v-if="!selected.is_system" size="sm" variant="danger" @click="remove">Xóa</BaseButton>
              <BaseButton v-if="editablePerms" size="sm" :loading="busy" :disabled="!dirty" @click="savePerms">Lưu quyền</BaseButton>
            </div>
          </div>
          <div v-if="selected.code === 'admin'" class="adm-note">Vai trò quản trị hệ thống có toàn quyền; tập quyền không sửa được.</div>
          <NCheckboxGroup v-else v-model:value="perms" :disabled="!editablePerms">
            <div v-for="g in groups" :key="g.name" style="margin-bottom: 12px">
              <b>{{ g.name }}</b>
              <div v-for="p in g.items" :key="p.code" style="padding: 3px 0">
                <NCheckbox :value="p.code">{{ p.name || p.code }} <span class="mono">{{ p.code }}</span></NCheckbox>
              </div>
            </div>
          </NCheckboxGroup>
        </template>
      </BaseCard>
    </div>
  </StateView>

  <BaseModal :open="open" :title="editing ? 'Sửa vai trò' : 'Thêm vai trò'" width="460px" @close="open = false">
    <div v-if="!editing" class="field-group"><label>Mã vai trò * (chữ thường, số, _)</label><NInput v-model:value="f.code" :maxlength="40" /></div>
    <div class="field-group"><label>Tên vai trò *</label><NInput v-model:value="f.name" :maxlength="120" /></div>
    <div class="field-group" style="margin-bottom: 0"><label>Mô tả</label><NInput v-model:value="f.description" :maxlength="500" /></div>
    <template #footer>
      <BaseButton variant="ghost" @click="open = false">Hủy</BaseButton>
      <BaseButton :loading="busy" @click="submit">Lưu</BaseButton>
    </template>
  </BaseModal>
  <ConfirmModal v-bind="confirm.state" @close="confirm.close" @confirm="confirm.confirm" />
</template>

<script setup>
import { computed, onMounted, reactive, ref, watch } from 'vue';
import { NCheckbox, NCheckboxGroup, NInput } from 'naive-ui';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseCard from '@/components/ui/BaseCard.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import DataTable from '@/components/ui/DataTable.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import StateView from '@/components/shared/StateView.vue';
import ConfirmModal from '@/components/shared/ConfirmModal.vue';
import RoleMatrix from './RoleMatrix.vue';
import { adminApi } from '@/api/admin';
import { useAuthStore } from '@/stores/auth';
import { useUrlQuery } from '@/composables/useUrlQuery';
import { listOf, useAction, useConfirm, useLoader } from './shared';

const auth = useAuthStore();
const { setQuery, getParam } = useUrlQuery();
const canManage = computed(() => auth.hasPerm('admin.roles.manage'));
const grid = computed(() => getParam('view') === 'grid');
const list = useLoader(async () => {
  const [r, p] = await Promise.all([adminApi.roles(), adminApi.permissions()]);
  return { roles: listOf(r), permissions: listOf(p) };
});
const roles = computed(() => list.data?.roles || []);
const selected = computed(() => roles.value.find((r) => String(r.id) === getParam('id')) || null);
const editablePerms = computed(() => canManage.value && selected.value?.code !== 'admin');
const groups = computed(() => {
  const m = new Map();
  for (const p of list.data?.permissions || []) {
    const name = p.module_name || p.module;
    if (!m.has(name)) m.set(name, []);
    m.get(name).push(p);
  }
  return [...m].map(([name, items]) => ({ name, items }));
});
const cols = [{ key: 'name', label: 'Vai trò' }, { key: 'code', label: 'Mã', width: 110 }, { key: 'user_count', label: 'Người', width: 80, align: 'right' }, { key: 'is_system', label: 'Loại', width: 110 }];

const perms = ref([]);
watch(selected, (r) => { perms.value = [...(r?.perms || [])]; }, { immediate: true });
const dirty = computed(() => [...perms.value].sort().join() !== [...(selected.value?.perms || [])].sort().join());

const { busy, run, toast } = useAction();
const confirm = useConfirm();
let impact = null;
async function savePerms() {
  const r = selected.value;
  const next = [...perms.value];
  const hit = await run(() => adminApi.roleImpact(r.id, next).then((x) => (impact = x)));
  if (!hit) return;
  const label = (code) => (list.data?.permissions || []).find((p) => p.code === code)?.name || code;
  const part = (title, codes) => (codes.length ? `${title}: ${codes.map(label).join('; ')}. ` : '');
  confirm.ask({
    title: 'Lưu quyền của vai trò',
    message: `${part('Thêm', impact.added)}${part('Bớt', impact.removed)}${impact.holders} người đang giữ vai trò (kể cả qua nhóm): ${impact.gaining} người được thêm quyền, ${impact.losing} người mất quyền.`,
    okText: 'Lưu quyền',
    action: async () => {
      const ok = await run(() => adminApi.updateRole(r.id, { perms: next }), 'Đã lưu quyền');
      if (ok) list.load();
      return ok;
    }
  });
}

const open = ref(false);
const editing = ref(null);
const f = reactive({ code: '', name: '', description: '' });
function openForm(r) {
  editing.value = r;
  f.code = r?.code || '';
  f.name = r?.name || '';
  f.description = r?.description || '';
  open.value = true;
}
async function submit() {
  if (!f.name.trim() || (!editing.value && !/^[a-z0-9_]+$/.test(f.code.trim()))) return toast.push('Nhập tên và mã hợp lệ (chữ thường, số, _)', 'warn');
  const body = { name: f.name.trim(), description: f.description.trim() };
  const ok = await run(() => (editing.value ? adminApi.updateRole(editing.value.id, body) : adminApi.createRole({ ...body, code: f.code.trim() })), 'Đã lưu vai trò');
  if (ok) {
    open.value = false;
    list.load();
  }
}
function remove() {
  const r = selected.value;
  confirm.ask({
    title: 'Xóa vai trò',
    message: `Xóa "${r.name}"? ${r.user_count} người đang giữ vai trò này sẽ mất các quyền tương ứng.`,
    okText: 'Xóa vai trò',
    action: async () => {
      const ok = await run(() => adminApi.deleteRole(r.id), 'Đã xóa vai trò');
      if (ok) {
        setQuery({ id: '' });
        list.load();
      }
      return ok;
    }
  });
}

onMounted(list.load);
</script>
