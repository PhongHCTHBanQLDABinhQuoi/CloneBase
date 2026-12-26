<template>
  <div class="adm-bar">
    <span class="faint">Hàng là quyền, cột là vai trò. Vai trò toàn quyền bị khóa.</span>
    <div v-if="canManage" class="adm-row">
      <BaseButton size="sm" variant="ghost" :disabled="!changed.length" @click="reset">Hoàn tác</BaseButton>
      <BaseButton size="sm" :loading="busy" :disabled="!changed.length" @click="save">Lưu phân quyền{{ changed.length ? ` (${changed.length} vai trò)` : '' }}</BaseButton>
    </div>
  </div>
  <div class="rm-wrap">
    <table class="rm">
      <thead>
        <tr>
          <th scope="col" class="rm-first">Quyền</th>
          <th v-for="r in roles" :key="r.id" scope="col">{{ r.name }}<div class="faint">{{ r.user_count ?? 0 }} người</div></th>
        </tr>
      </thead>
      <tbody>
        <template v-for="g in groups" :key="g.name">
          <tr class="rm-group"><th :colspan="roles.length + 1" scope="colgroup"><span>{{ g.name }}</span></th></tr>
          <tr v-for="p in g.items" :key="p.code">
            <th scope="row" class="rm-first">{{ p.name || p.code }}<div class="mono faint">{{ p.code }}</div></th>
            <td v-for="r in roles" :key="r.id">
              <input
                type="checkbox"
                :checked="isFull(r) || draft[r.id]?.has(p.code)"
                :disabled="!canManage || isFull(r)"
                :aria-label="`${r.name}: ${p.name || p.code}`"
                @change="toggle(r.id, p.code)"
              />
            </td>
          </tr>
        </template>
      </tbody>
    </table>
  </div>
  <ConfirmModal v-bind="confirm.state" @close="confirm.close" @confirm="confirm.confirm" />
</template>

<script setup>
import { computed, ref, watch } from 'vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import ConfirmModal from '@/components/shared/ConfirmModal.vue';
import { adminApi } from '@/api/admin';
import { useAction, useConfirm } from './shared';

const props = defineProps({
  roles: { type: Array, required: true },
  groups: { type: Array, required: true },
  canManage: { type: Boolean, default: false }
});
const emit = defineEmits(['saved']);

// Vai trò quản trị hoặc mang `*`: toàn quyền, không sửa ở lưới.
const isFull = (r) => r.code === 'admin' || !!r.perms?.includes('*');
const draft = ref({});
function reset() {
  draft.value = Object.fromEntries(props.roles.map((r) => [r.id, new Set(r.perms || [])]));
}
watch(() => props.roles, reset, { immediate: true });
function toggle(roleId, code) {
  const next = new Set(draft.value[roleId]);
  if (next.has(code)) next.delete(code); else next.add(code);
  draft.value = { ...draft.value, [roleId]: next };
}
const key = (list) => [...list].sort().join();
const changed = computed(() => props.roles.filter((r) => !isFull(r) && key(draft.value[r.id] || []) !== key(r.perms || [])));

const { busy, run } = useAction();
const confirm = useConfirm();
async function save() {
  const todo = changed.value.map((r) => ({ role: r, perms: [...draft.value[r.id]] }));
  const lines = [];
  const ok = await run(async () => {
    for (const { role, perms } of todo) {
      const x = await adminApi.roleImpact(role.id, perms);
      lines.push(`${role.name}: thêm ${x.added.length}, bớt ${x.removed.length} quyền (${x.gaining} người được thêm, ${x.losing} người mất).`);
    }
  });
  if (!ok) return;
  confirm.ask({
    title: 'Lưu phân quyền',
    message: `${lines.join(' ')} Người dùng phải tải lại trang để áp dụng.`,
    okText: 'Lưu quyền',
    action: async () => {
      const saved = await run(async () => {
        for (const { role, perms } of todo) await adminApi.updateRole(role.id, { perms });
      }, 'Đã lưu phân quyền. Người dùng cần tải lại trang để áp dụng.');
      // Lưu dở dang vẫn phải tải lại để lưới khớp máy chủ.
      emit('saved');
      return saved;
    }
  });
}
</script>

<style scoped>
.rm-wrap { overflow: auto; max-height: 68vh; border: 1px solid var(--border); border-radius: var(--r-lg); background: var(--surface); }
.rm { border-collapse: separate; border-spacing: 0; font-size: 12.5px; width: 100%; }
.rm th, .rm td { padding: 6px 10px; border-bottom: 1px solid var(--border); text-align: center; }
.rm thead th { position: sticky; top: 0; background: var(--surface-2); z-index: 2; min-width: 96px; }
.rm .rm-first { position: sticky; left: 0; background: var(--surface); text-align: left; min-width: 190px; max-width: 260px; font-weight: 500; z-index: 1; }
.rm thead .rm-first { z-index: 3; background: var(--surface-2); }
.rm-group th { text-align: left; background: var(--surface-2); }
.rm-group th span { position: sticky; left: 10px; }
.rm input { width: 18px; height: 18px; }
</style>
