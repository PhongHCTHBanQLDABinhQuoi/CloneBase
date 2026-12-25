<template>
  <BaseModal :open="open" title="Công cụ hội thoại" width="640px" @close="$emit('close')">
    <div class="gt">
      <p v-if="error" class="gt-err" role="alert">{{ error }}</p>

      <section v-if="canPost">
        <h4>Gửi thẻ đề xuất, cuộc họp</h4>
        <input v-model="q" type="search" placeholder="Tìm theo tên đề xuất hoặc cuộc họp" aria-label="Tìm đề xuất hoặc cuộc họp" @input="searchSoon" />
        <ul>
          <li v-for="r in found" :key="r.link">
            <span>{{ r.type }} · {{ r.title }}</span>
            <BaseButton size="sm" variant="secondary" @click="sendCard(r)">Gửi</BaseButton>
          </li>
        </ul>
      </section>

      <section>
        <h4>Nhãn của riêng tôi</h4>
        <form @submit.prevent="saveLabels">
          <input v-model="labelText" placeholder="Ví dụ: Ưu tiên, Dự án" aria-label="Nhãn, cách nhau bằng dấu phẩy" />
          <BaseButton size="sm" type="submit">Lưu nhãn</BaseButton>
        </form>
      </section>

      <template v-if="conv.kind === 'group'">
        <section v-if="isAdmin">
          <h4>Danh mục của nhóm</h4>
          <form @submit.prevent="saveCategory">
            <input v-model="category" maxlength="40" placeholder="Để trống là không xếp danh mục" aria-label="Danh mục" />
            <BaseButton size="sm" type="submit">Lưu danh mục</BaseButton>
          </form>
        </section>

        <section v-if="topics !== null">
          <h4>Chủ đề trong nhóm</h4>
          <ul>
            <li v-for="t in topics" :key="t.id">
              <span>{{ t.name }} <small>{{ t.member_count }} thành viên</small></span>
              <BaseButton size="sm" variant="secondary" @click="openTopic(t)">{{ t.joined ? 'Mở' : 'Tham gia' }}</BaseButton>
            </li>
          </ul>
          <form v-if="canPost" @submit.prevent="createTopic">
            <input v-model.trim="topicName" maxlength="80" placeholder="Tên chủ đề mới" aria-label="Tên chủ đề mới" required />
            <BaseButton size="sm" type="submit">Tạo chủ đề</BaseButton>
          </form>
        </section>

        <section v-if="invites !== null">
          <h4>Mời bằng liên kết, mã QR</h4>
          <form @submit.prevent="createInvite">
            <label>Hạn (ngày)<input v-model.number="days" type="number" min="1" max="30" /></label>
            <label>Số lượt<input v-model.number="maxUses" type="number" min="1" max="200" /></label>
            <BaseButton size="sm" type="submit">Tạo liên kết</BaseButton>
          </form>
          <div v-if="made" class="gt-made">
            <img :src="`data:image/svg+xml;charset=utf-8,${encodeURIComponent(made.qr_svg)}`" alt="Mã QR của liên kết mời" width="160" height="160" />
            <div>
              <code>{{ made.url }}</code>
              <BaseButton size="sm" variant="secondary" @click="copy">Sao chép</BaseButton>
              <small>Liên kết chỉ hiện một lần.</small>
            </div>
          </div>
          <ul>
            <li v-for="i in invites" :key="i.id">
              <span>{{ i.prefix }}… · đã dùng {{ i.uses }}/{{ i.max_uses }} · hết hạn {{ fmtDateTime(i.expires_at) }}</span>
              <BaseButton size="sm" variant="secondary" @click="revoke(i)">Thu hồi</BaseButton>
            </li>
          </ul>
        </section>
      </template>
    </div>
  </BaseModal>
</template>

<script setup>
import { computed, ref, watch } from 'vue';
import { chatApi } from '@/api/chat';
import { portalApi } from '@/api/portal';
import { useToastStore } from '@/stores/toast';
import { copyToClipboard, fmtDateTime } from '@/utils/format';
import BaseModal from '@/components/ui/BaseModal.vue';
import BaseButton from '@/components/ui/BaseButton.vue';

const props = defineProps({ open: { type: Boolean, default: false }, conv: { type: Object, required: true } });
const emit = defineEmits(['close', 'sent', 'open-conversation', 'changed']);
const toast = useToastStore();
const error = ref('');
const q = ref('');
const found = ref([]);
const labelText = ref('');
const category = ref('');
const topics = ref(null);
const topicName = ref('');
const invites = ref(null);
const made = ref(null);
const days = ref(7);
const maxUses = ref(20);
let timer = null;

const canPost = computed(() => !!props.conv.perms?.post);
const isAdmin = computed(() => props.conv.my_role === 'admin');

async function guard(fn) {
  error.value = '';
  try { await fn(); } catch (e) { error.value = e.message; }
}
watch(() => props.open, (o) => {
  if (!o) return;
  q.value = '';
  found.value = [];
  made.value = null;
  topics.value = null;
  invites.value = null;
  guard(async () => {
    const org = await chatApi.organize();
    labelText.value = (org.labels?.[props.conv.id] || []).join(', ');
    category.value = org.categories?.[props.conv.id] || '';
  });
  if (props.conv.kind !== 'group') return;
  // Chủ đề con không có chủ đề lồng; người không quản kênh không thấy phần liên kết mời.
  chatApi.topics(props.conv.id).then((r) => { topics.value = r.items; }).catch(() => {});
  if (isAdmin.value) chatApi.invites(props.conv.id).then((r) => { invites.value = r.items; }).catch(() => {});
});

function searchSoon() {
  clearTimeout(timer);
  timer = setTimeout(() => guard(async () => {
    if (q.value.trim().length < 2) { found.value = []; return; }
    const r = await portalApi.search(q.value.trim());
    found.value = (r.items || []).filter((x) => /^\/(requests|meetings)\/\d+$/.test(x.link));
  }), 250);
}
const sendCard = (r) => guard(async () => {
  const [, kind, id] = r.link.match(/^\/(requests|meetings)\/(\d+)$/);
  const m = await chatApi.postCard(props.conv.id, { kind: kind === 'meetings' ? 'meeting' : 'request', target_id: Number(id) });
  emit('sent', m);
  emit('close');
});
const saveLabels = () => guard(async () => {
  await chatApi.setLabels(props.conv.id, labelText.value.split(',').map((x) => x.trim()).filter(Boolean));
  toast.push('Đã lưu nhãn', 'ok');
  emit('changed');
});
const saveCategory = () => guard(async () => {
  await chatApi.setCategory(props.conv.id, category.value);
  toast.push('Đã lưu danh mục', 'ok');
  emit('changed');
});
const createTopic = () => guard(async () => {
  const r = await chatApi.createTopic(props.conv.id, topicName.value);
  topicName.value = '';
  emit('open-conversation', r.id);
  emit('close');
});
const openTopic = (t) => guard(async () => {
  if (!t.joined) await chatApi.joinTopic(t.id);
  emit('open-conversation', t.id);
  emit('close');
});
const createInvite = () => guard(async () => {
  made.value = await chatApi.createInvite(props.conv.id, { days: days.value, max_uses: maxUses.value });
  invites.value = (await chatApi.invites(props.conv.id)).items;
});
const revoke = (i) => guard(async () => {
  invites.value = (await chatApi.revokeInvite(props.conv.id, i.id)).items;
  made.value = null;
});
async function copy() {
  toast.push((await copyToClipboard(made.value.url)) ? 'Đã sao chép' : 'Không sao chép được', 'info');
}
</script>

<style scoped>
.gt { max-height: 68vh; overflow-y: auto; }
.gt section { padding: 10px 0; border-top: 1px solid var(--border); }
.gt h4 { font-size: 13.5px; margin-bottom: 8px; }
.gt form { display: flex; flex-wrap: wrap; gap: 8px; align-items: flex-end; }
.gt input { height: 34px; padding: 0 9px; border: 1px solid var(--border-strong); border-radius: var(--r-sm); background: var(--surface); }
.gt input[type="search"] { width: 100%; }
.gt form > input { flex: 1; min-width: 160px; }
.gt label { display: flex; flex-direction: column; font-size: 12px; gap: 2px; }
.gt label input { width: 90px; }
.gt ul { list-style: none; margin: 8px 0 0; padding: 0; }
.gt li { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 5px 0; font-size: 13px; }
.gt li span { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
.gt small { color: var(--ink-faint); }
.gt-made { display: flex; flex-wrap: wrap; gap: 12px; margin-top: 10px; align-items: center; }
.gt-made div { flex: 1; min-width: 180px; display: flex; flex-direction: column; gap: 6px; align-items: flex-start; }
.gt-made code { word-break: break-all; font-size: 12px; }
.gt-err { color: var(--danger); font-size: 13px; }
</style>
