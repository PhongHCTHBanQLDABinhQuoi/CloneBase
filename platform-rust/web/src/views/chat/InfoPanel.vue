<template>
  <StateView :state="state" :message="error" @retry="load">
    <template v-if="conv?.kind === 'direct'">
      <div class="top">
        <ChatAvatar :name="conv.partner?.full_name" :color="conv.partner?.avatar_color" :size="52" :online="online.has(conv.partner?.user_id)" />
        <div>
          <b>{{ conv.partner?.full_name }}</b>
          <div class="faint">{{ conv.partner?.title }}</div>
          <div class="faint">{{ conv.partner?.department_name }}</div>
        </div>
      </div>
      <dl>
        <dt>Tên đăng nhập</dt><dd>@{{ conv.partner?.username }}</dd>
        <dt>Trạng thái</dt><dd>{{ online.has(conv.partner?.user_id) ? 'Đang trực tuyến' : 'Ngoại tuyến' }}</dd>
        <dt>Điện thoại</dt><dd>{{ person?.phone || '—' }}</dd>
        <dt>Email</dt><dd>{{ person?.email || '—' }}</dd>
      </dl>
    </template>

    <template v-else-if="conv">
      <div class="top">
        <ChatAvatar :name="conv.name" :color="conv.color" :size="52" />
        <div>
          <b>{{ conv.name }}</b>
          <div v-if="conv.description" class="desc">{{ conv.description }}</div>
        </div>
      </div>
      <div class="chips">
        <StatusChip :tone="conv.auto_scope ? 'info' : 'todo'">{{ autoText }}</StatusChip>
        <StatusChip v-if="conv.admin_only_post" tone="review">Chỉ quản trị đăng</StatusChip>
        <StatusChip v-if="!conv.is_member" tone="todo">Bạn không là thành viên</StatusChip>
      </div>
      <div class="faint">Tạo bởi {{ conv.created_by_name || '—' }}, {{ fmtDateTime(conv.created_at) }}</div>

      <div class="actions">
        <BaseButton v-if="conv.perms.manage" size="sm" variant="secondary" @click="editOpen = true"><AppIcon name="edit" :size="13" /><span>Sửa</span></BaseButton>
        <BaseButton v-if="conv.perms.leave" size="sm" variant="secondary" @click="confirm = { kind: 'leave' }">Rời nhóm</BaseButton>
        <BaseButton v-if="conv.perms.delete" size="sm" variant="danger" @click="confirm = { kind: 'delete' }">Xóa kênh</BaseButton>
      </div>

      <div v-if="conv.perms.add_members" class="add">
        <UserSelect v-model="adding" multiple :exclude-ids="conv.members.map((m) => m.user_id)" placeholder="Thêm thành viên..." />
        <BaseButton size="sm" :loading="busy" :disabled="!adding.length" @click="add">Thêm</BaseButton>
      </div>

      <h4>Thành viên ({{ conv.member_count }})</h4>
      <NInput v-if="conv.member_count > 8" v-model:value="filter" clearable size="small" placeholder="Lọc thành viên..." />
      <div v-for="u in members" :key="u.user_id" class="member">
        <ChatAvatar :name="u.full_name" :color="u.avatar_color" :size="30" :online="online.has(u.user_id)" />
        <div class="who">
          <b>{{ u.full_name }}</b>
          <span class="faint">{{ [u.title, u.department_name].filter(Boolean).join(' · ') || `@${u.username}` }}</span>
          <span v-if="u.role === 'admin' || u.source !== 'manual'" class="chips">
            <StatusChip v-if="u.role === 'admin'" tone="accent">Quản trị kênh</StatusChip>
            <StatusChip v-if="u.source !== 'manual'" tone="todo">Tự động</StatusChip>
          </span>
        </div>
        <NDropdown v-if="u.user_id !== meId" trigger="click" :options="memberMenu(u)" @select="(k) => onMember(k, u)">
          <button type="button" class="icon" :aria-label="`Tác vụ với ${u.full_name}`"><AppIcon name="more" :size="15" /></button>
        </NDropdown>
      </div>
      <div v-if="!members.length" class="faint">Không có thành viên phù hợp</div>

      <WebhookSection v-if="canWebhook" :conversation-id="conversationId" />
    </template>

    <GroupFormModal :open="editOpen" :conv="conv" @close="editOpen = false" @saved="apply" />
    <ConfirmModal
      :open="!!confirm"
      :title="confirmTitle"
      :message="confirmMessage"
      :danger="true"
      :loading="busy"
      @close="confirm = null"
      @confirm="runConfirm"
    />
  </StateView>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue';
import { NDropdown, NInput } from 'naive-ui';
import { chatApi } from '@/api/chat';
import { useDirectoryStore } from '@/stores/directory';
import { useToastStore } from '@/stores/toast';
import { fmtDateTime } from '@/utils/format';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import StateView from '@/components/shared/StateView.vue';
import ConfirmModal from '@/components/shared/ConfirmModal.vue';
import UserSelect from '@/components/shared/UserSelect.vue';
import ChatAvatar from './ChatAvatar.vue';
import GroupFormModal from './GroupFormModal.vue';
import WebhookSection from './WebhookSection.vue';
import { ROLE_OPTIONS, SCOPE_LABELS, matchText, useChatEvents } from './chatUtils';

const props = defineProps({
  conversationId: { type: Number, required: true },
  online: { type: Set, default: () => new Set() },
  meId: { type: Number, default: 0 }
});
const emit = defineEmits(['changed', 'gone', 'open']);

const dir = useDirectoryStore();
const toast = useToastStore();
const conv = ref(null);
const error = ref('');
const busy = ref(false);
const editOpen = ref(false);
const adding = ref([]);
const filter = ref('');
const confirm = ref(null);

const state = computed(() => (conv.value ? 'ready' : error.value ? 'error' : 'loading'));
const person = computed(() => dir.user(conv.value?.partner?.user_id));
const members = computed(() => (conv.value?.members || []).filter((u) => matchText(`${u.full_name} ${u.username} ${u.department_name || ''}`, filter.value)));
const autoText = computed(() => {
  const c = conv.value;
  if (!c?.auto_scope) return 'Thành viên thủ công';
  const extra = c.auto_scope === 'dept' ? c.department_name
    : c.auto_scope === 'roles' ? (c.auto_roles || []).map((r) => ROLE_OPTIONS.find((o) => o.value === r)?.label || r).join(', ') : '';
  return `Tự động: ${SCOPE_LABELS[c.auto_scope]}${extra ? ` (${extra})` : ''}`;
});
// Cùng điều kiện với máy chủ: quản trị kênh đang là thành viên; riêng kênh toàn cơ quan thì manage_all cũng được.
const canWebhook = computed(() => {
  const c = conv.value;
  return !!c && c.kind === 'group' && (c.my_role === 'admin' || (c.auto_scope === 'org' && c.perms.manage));
});

const confirmTitle = computed(() => ({ leave: 'Rời nhóm', delete: 'Xóa kênh', remove: 'Mời ra khỏi nhóm' })[confirm.value?.kind] || '');
const confirmMessage = computed(() => {
  const k = confirm.value?.kind;
  if (k === 'leave') return `Rời “${conv.value?.name}”? Bạn sẽ không xem được tin nhắn của nhóm nữa.`;
  if (k === 'delete') return `Xóa kênh “${conv.value?.name}”? Mọi thành viên sẽ không còn truy cập được kênh này.`;
  return k === 'remove' ? `Mời ${confirm.value.user.full_name} ra khỏi “${conv.value?.name}”?` : '';
});

function memberMenu(u) {
  const list = [{ key: 'dm', label: 'Nhắn tin riêng' }];
  if (conv.value.perms.manage) {
    list.push(u.role === 'admin' ? { key: 'member', label: 'Bỏ quyền quản trị kênh' } : { key: 'admin', label: 'Chỉ định làm quản trị kênh' });
    list.push(u.source === 'manual' ? { key: 'remove', label: 'Mời ra khỏi nhóm' } : { key: 'auto', label: 'Thành viên tự động, không xóa thủ công', disabled: true });
  }
  return list;
}

async function load() {
  error.value = '';
  try {
    conv.value = await chatApi.detail(props.conversationId);
  } catch (e) {
    if (conv.value) { conv.value = null; emit('gone'); }
    error.value = e.message;
  }
}
function apply(c) {
  conv.value = c;
  emit('changed');
}
async function add() {
  busy.value = true;
  try {
    apply(await chatApi.addMembers(props.conversationId, adding.value));
    adding.value = [];
    toast.push('Đã thêm thành viên', 'ok');
  } catch (e) { toast.push(e.message, 'danger'); } finally { busy.value = false; }
}
async function onMember(key, u) {
  if (key === 'remove') { confirm.value = { kind: 'remove', user: u }; return; }
  try {
    if (key === 'dm') {
      const r = await chatApi.direct(u.user_id);
      emit('open', r.id);
    } else {
      apply(await chatApi.setRole(props.conversationId, u.user_id, key));
    }
  } catch (e) { toast.push(e.message, 'danger'); }
}
async function runConfirm() {
  const { kind, user } = confirm.value;
  busy.value = true;
  try {
    if (kind === 'remove') {
      await chatApi.removeMember(props.conversationId, user.user_id);
      confirm.value = null;
      await load();
      emit('changed');
    } else {
      if (kind === 'leave') await chatApi.leave(props.conversationId);
      else await chatApi.remove(props.conversationId);
      confirm.value = null;
      toast.push(kind === 'leave' ? 'Đã rời nhóm' : 'Đã xóa kênh', 'ok');
      emit('gone');
    }
  } catch (e) { toast.push(e.message, 'danger'); } finally { busy.value = false; }
}

useChatEvents((type, d) => {
  if (type === 'conversation.update' && d.conversation_id === props.conversationId) load();
});
onMounted(() => { dir.load(); load(); });
</script>

<style scoped>
.top { display: flex; gap: 12px; align-items: flex-start; margin-bottom: 10px; }
.desc { white-space: pre-wrap; font-size: 13px; color: var(--ink-soft); }
.chips { display: flex; flex-wrap: wrap; gap: 4px; margin-bottom: 6px; }
.actions, .add { display: flex; gap: 6px; flex-wrap: wrap; margin-top: 10px; align-items: center; }
.add > :first-child { flex: 1; min-width: 160px; }
h4 { font-size: 13px; margin: 14px 0 8px; }
.member { display: flex; gap: 9px; align-items: center; padding: 7px 0; border-bottom: 1px solid var(--border); }
.who { flex: 1; min-width: 0; display: flex; flex-direction: column; font-size: 13px; }
.icon { border: 0; background: transparent; width: 32px; height: 32px; display: grid; place-items: center; }
dl { display: grid; grid-template-columns: 110px 1fr; gap: 6px; font-size: 13px; }
dt { color: var(--ink-faint); }
dd { margin: 0; overflow-wrap: anywhere; }
</style>
