<template>
  <BaseModal :open="open" :title="`Bàn giao khi thôi việc, điều động — ${name}`" :width="720" @close="$emit('close')">
    <div class="field-group">
      <label>Người nhận việc</label>
      <UserSelect v-model="to" :exclude-ids="excluded" placeholder="Chọn người kế nhiệm (bỏ trống nếu chỉ thu hồi quyền)" />
    </div>

    <StateView :state="state" :message="error" @retry="load">
      <template v-if="data">
        <p v-if="done" class="ho-done" role="status">
          Đã chuyển <b>{{ done.total }}</b> mục việc<template v-if="done.revoked.length">; thu hồi: {{ done.revoked.map((x) => `${x.label} (${x.count})`).join(', ') }}</template>.
          Số liệu dưới đây là phần còn lại.
        </p>

        <h4 class="ho-h">Việc cần chuyển</h4>
        <p v-if="!data.categories.length" class="faint">Không còn việc đang mở nào đứng tên người này.</p>
        <p v-else-if="!to" class="faint">Chọn người nhận để chuyển việc.</p>
        <ul class="ho-list">
          <li v-for="c in data.categories" :key="c.key">
            <label>
              <input v-model="picked" type="checkbox" :value="c.key" :disabled="!to || !c.count" />
              <span>{{ c.label }}: <b class="tabular">{{ c.count }}</b></span>
            </label>
            <div v-if="c.skipped" class="ho-warn">{{ c.skipped }} mục không chuyển được: {{ c.skip_reason }}.</div>
          </li>
        </ul>
        <p v-if="data.assets_held" class="ho-warn">
          Đang giữ {{ data.assets_held }} tài sản: lập biên bản điều chuyển ở
          <RouterLink to="/assets">phân hệ Tài sản</RouterLink> để người nhận xác nhận.
        </p>

        <h4 class="ho-h">Quyền thu hồi</h4>
        <ul class="ho-list">
          <li v-for="r in data.access.roles" :key="`r${r.id}`">
            <label><input v-model="roles" type="checkbox" :value="r.id" /><span>Vai trò: {{ r.name }}</span></label>
            <span v-if="to && !r.successor_has" class="faint"> — người nhận chưa có vai trò này (quản trị viên cấp riêng nếu cần)</span>
          </li>
          <li v-for="g in data.access.groups" :key="`g${g.id}`">
            <label><input v-model="groups" type="checkbox" :value="g.id" /><span>Nhóm: {{ g.name }}</span></label>
          </li>
          <li v-if="data.access.memberships.length">
            <label>
              <input v-model="revoke.memberships" type="checkbox" />
              <span>Quyền trên từng mục: {{ data.access.memberships.map((m) => `${m.label.toLowerCase()} (${m.count})`).join(', ') }}</span>
            </label>
          </li>
          <li v-if="data.access.delegations">
            <label><input v-model="revoke.delegations" type="checkbox" /><span>Hủy {{ data.access.delegations }} ủy quyền đang hiệu lực</span></label>
          </li>
          <li v-if="data.access.tokens">
            <label><input v-model="revoke.tokens" type="checkbox" /><span>Thu hồi {{ data.access.tokens }} mã truy cập API</span></label>
          </li>
          <li>
            <label><input v-model="revoke.sessions" type="checkbox" /><span>Đăng xuất khỏi mọi thiết bị ({{ data.access.sessions }} phiên)</span></label>
          </li>
          <li v-if="data.can_disable && data.from.status !== 'disabled'">
            <label><input v-model="disable" type="checkbox" /><span><b>Khóa tài khoản</b> (thôi việc) — kèm đăng xuất và thu hồi mã truy cập</span></label>
          </li>
        </ul>

        <div class="field-group">
          <label for="ho-note">Ghi chú (số quyết định, biên bản…)</label>
          <textarea id="ho-note" v-model="note" class="ho-note" rows="2" maxlength="1000" />
        </div>
      </template>
    </StateView>

    <template #footer>
      <BaseButton variant="ghost" @click="$emit('close')">Đóng</BaseButton>
      <BaseButton variant="danger" :disabled="!hasChoice" @click="confirmOpen = true">Thực hiện bàn giao</BaseButton>
    </template>
  </BaseModal>

  <ConfirmModal
    :open="confirmOpen"
    title="Xác nhận bàn giao"
    :message="`Chuyển việc và thu hồi quyền của ${name} theo các mục đã chọn? Không hoàn tác tự động được.`"
    ok-text="Bàn giao"
    :loading="busy"
    danger
    @close="confirmOpen = false"
    @confirm="execute"
  />
</template>

<script setup>
import { computed, reactive, ref, watch } from 'vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import ConfirmModal from '@/components/shared/ConfirmModal.vue';
import StateView from '@/components/shared/StateView.vue';
import UserSelect from '@/components/shared/UserSelect.vue';
import { hrmApi } from '@/api/hrm';
import { useAuthStore } from '@/stores/auth';
import { useToastStore } from '@/stores/toast';

const props = defineProps({
  open: { type: Boolean, default: false },
  uid: { type: Number, default: null },
  name: { type: String, default: '' }
});
const emit = defineEmits(['close', 'done']);
const auth = useAuthStore();
const toast = useToastStore();

const to = ref(null);
const data = ref(null);
const state = ref('loading');
const error = ref('');
const done = ref(null);
const picked = ref([]);
const roles = ref([]);
const groups = ref([]);
const revoke = reactive({ memberships: false, delegations: false, tokens: false, sessions: false });
const disable = ref(false);
const note = ref('');
const confirmOpen = ref(false);
const busy = ref(false);

// Không tự nhận bàn giao và không bàn giao cho chính người đang bàn giao (máy chủ cũng chặn).
const excluded = computed(() => [props.uid, Number(auth.user?.id)].filter(Boolean));
const hasChoice = computed(() => !!(picked.value.length || roles.value.length || groups.value.length || disable.value || Object.values(revoke).some(Boolean)));

let seq = 0;
async function load() {
  const mine = ++seq;
  state.value = 'loading';
  try {
    const res = await hrmApi.handoverPreview(props.uid, to.value);
    if (mine !== seq) return;
    data.value = res;
    picked.value = to.value ? res.categories.filter((c) => c.count).map((c) => c.key) : [];
    state.value = 'ready';
  } catch (e) {
    if (mine !== seq) return;
    data.value = null;
    error.value = e.message;
    state.value = e.status === 403 ? 'forbidden' : 'error';
  }
}
function reset() {
  roles.value = [];
  groups.value = [];
  Object.keys(revoke).forEach((k) => { revoke[k] = false; });
  disable.value = false;
}

watch(() => props.open, (v) => {
  if (!v) return;
  to.value = null;
  done.value = null;
  note.value = '';
  reset();
  load();
});
watch(to, () => { if (props.open) load(); });

async function execute() {
  busy.value = true;
  try {
    done.value = await hrmApi.handover(props.uid, {
      to_user_id: to.value,
      categories: picked.value,
      revoke: { ...revoke, roles: roles.value, groups: groups.value },
      disable_account: disable.value,
      note: note.value
    });
    confirmOpen.value = false;
    toast.push('Đã bàn giao', 'ok');
    reset();
    await load();
    emit('done');
  } catch (e) {
    confirmOpen.value = false;
    toast.push(e.message || 'Bàn giao không thành công', 'danger');
  } finally {
    busy.value = false;
  }
}
</script>

<style scoped>
.ho-h { font-size: 13.5px; margin: 14px 0 6px; padding-bottom: 6px; border-bottom: 1px solid var(--border); }
.ho-list { list-style: none; padding: 0; margin: 0 0 8px; }
.ho-list li { padding: 4px 0; }
.ho-list label { display: inline-flex; gap: 8px; align-items: flex-start; }
.ho-list input { margin-top: 3px; }
.ho-warn { color: var(--warn); font-size: 12.5px; }
.ho-done { padding: 8px 10px; border: 1px solid var(--border); border-radius: 8px; }
.ho-note { width: 100%; font: inherit; padding: 6px 8px; border: 1px solid var(--border); border-radius: 6px; background: transparent; color: inherit; }
</style>
