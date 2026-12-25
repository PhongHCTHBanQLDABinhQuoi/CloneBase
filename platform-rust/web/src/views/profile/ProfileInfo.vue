<template>
  <div class="pi-grid">
    <section class="card">
      <div class="pi-head">
        <UserAvatar :name="displayName" :url="me?.avatar_url" :color="me?.avatar_color" :size="72" />
        <div>
          <h2>{{ displayName }}</h2>
          <div class="muted">{{ me?.position_name || auth.user?.title || 'Cán bộ' }}</div>
          <div class="faint">{{ me?.department_name || `@${auth.user?.username}` }}</div>
          <div class="pi-row">
            <label class="pi-file">
              {{ me?.avatar_url ? 'Đổi ảnh đại diện' : 'Tải ảnh đại diện' }}
              <input type="file" accept="image/jpeg,image/png,image/webp" class="pi-hidden" :disabled="avatarBusy" @change="pickAvatar" />
            </label>
            <BaseButton v-if="me?.avatar_url" variant="ghost" size="sm" :loading="avatarBusy" @click="removeAvatar">Xóa ảnh</BaseButton>
          </div>
          <div class="faint pi-hint">Ảnh JPG, PNG hoặc WebP, tối đa 2 MB. Ảnh được cắt vuông theo phần giữa.</div>
        </div>
      </div>

      <StateView :state="state" :message="error" :rows="3" @retry="load">
        <form @submit.prevent="save" novalidate>
          <div v-for="f in FIELDS" :key="f.key" class="pi-field">
            <label :for="`pi-${f.key}`">{{ f.label }}</label>
            <div class="pi-row">
              <input :id="`pi-${f.key}`" v-model.trim="form[f.key]" :type="f.type" :disabled="!!locks[f.key]" :max="f.type === 'date' ? today : undefined" :autocomplete="f.autocomplete" class="pi-input" />
              <select v-model="form[`hide_${f.key}`]" class="pi-input pi-vis" :aria-label="`Quyền xem ${f.label.toLowerCase()}`">
                <option :value="false">Công khai với đồng nghiệp</option>
                <option :value="true">Riêng tư</option>
              </select>
            </div>
            <div v-if="locks[f.key]" class="faint pi-hint">Quản trị đã khóa tự sửa. Liên hệ Phòng Hành chính – Tổng hợp để cập nhật.</div>
          </div>
          <div class="pi-field">
            <label for="pi-color">Màu ảnh đại diện (khi chưa có ảnh)</label>
            <input id="pi-color" v-model="form.avatar_color" type="color" class="pi-color" />
          </div>
          <div v-if="saveError" class="pi-err" role="alert">{{ saveError }}</div>
          <BaseButton type="submit" variant="primary" :loading="saving" :disabled="!dirty">Lưu thông tin</BaseButton>
        </form>
      </StateView>
    </section>

    <section class="card">
      <h3>Quyền của tôi</h3>
      <p class="faint">Danh sách quyền được cấp qua vai trò trên máy chủ.</p>
      <div class="pi-perms">
        <StatusChip v-if="auth.hasPerm('*')" tone="danger">Toàn quyền quản trị</StatusChip>
        <StatusChip v-for="p in perms" :key="p" tone="todo">{{ p }}</StatusChip>
        <span v-if="!perms.length && !auth.hasPerm('*')" class="faint">Không có quyền đặc biệt nào.</span>
      </div>
    </section>
  </div>
</template>

<script setup>
import { computed, onMounted, reactive, ref } from 'vue';
import { api } from '@/api/client';
import { useAuthStore } from '@/stores/auth';
import { useDirectoryStore } from '@/stores/directory';
import { useToastStore } from '@/stores/toast';
import { todayStr } from './profileUtils';
import UserAvatar from '@/components/ui/UserAvatar.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import StateView from '@/components/shared/StateView.vue';

const FIELDS = [
  { key: 'phone', label: 'Điện thoại', type: 'tel', autocomplete: 'tel' },
  { key: 'email', label: 'Email', type: 'email', autocomplete: 'email' },
  { key: 'birth_date', label: 'Ngày sinh', type: 'date', autocomplete: 'bday' }
];

const auth = useAuthStore();
const dir = useDirectoryStore();
const toast = useToastStore();
const today = todayStr();

const me = computed(() => dir.user(auth.user?.id));
const displayName = computed(() => auth.user?.full_name || auth.user?.username || 'Người dùng');
const perms = computed(() => (Array.isArray(auth.user?.perms) ? auth.user.perms.filter((p) => p !== '*') : []));

const form = reactive({ phone: '', email: '', birth_date: '', hide_phone: false, hide_email: false, hide_birth_date: false, avatar_color: '#2563eb' });
const original = ref({});
const locks = ref({});
const state = ref('loading');
const error = ref('');
const saveError = ref('');
const saving = ref(false);
const avatarBusy = ref(false);

const changed = computed(() => Object.fromEntries(Object.entries(form).filter(([k, v]) => v !== original.value[k])));
const dirty = computed(() => Object.keys(changed.value).length > 0);

async function load() {
  state.value = 'loading';
  try {
    const [priv] = await Promise.all([api.get('/api/me/privacy'), dir.load(true)]);
    for (const f of FIELDS) {
      form[f.key] = priv.fields?.[f.key]?.value || '';
      form[`hide_${f.key}`] = !priv.fields?.[f.key]?.public;
    }
    form.avatar_color = /^#[0-9a-f]{6}$/i.test(me.value?.avatar_color || '') ? me.value.avatar_color : '#2563eb';
    locks.value = priv.locks || {};
    original.value = { ...form };
    state.value = 'ready';
  } catch (e) {
    error.value = e?.message || 'Không tải được thông tin.';
    state.value = 'error';
  }
}

async function save() {
  saveError.value = '';
  saving.value = true;
  try {
    await api.put('/api/me/profile', changed.value);
    toast.push('Đã cập nhật thông tin.', 'success');
    await load();
  } catch (e) {
    saveError.value = e?.message || 'Không lưu được.';
  } finally {
    saving.value = false;
  }
}

/** Cắt vuông phần giữa, thu về tối đa 512px trước khi gửi; máy chủ vẫn kiểm định dạng và dung lượng. */
async function squareImage(file) {
  const bmp = await createImageBitmap(file);
  const side = Math.min(bmp.width, bmp.height);
  const size = Math.min(side, 512);
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  canvas.getContext('2d').drawImage(bmp, (bmp.width - side) / 2, (bmp.height - side) / 2, side, side, 0, 0, size, size);
  bmp.close();
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Không xử lý được ảnh.'))), 'image/jpeg', 0.9));
}

async function pickAvatar(e) {
  const file = e.target.files?.[0];
  e.target.value = '';
  if (!file) return;
  if (!/^image\/(jpeg|png|webp)$/.test(file.type)) { toast.push('Chỉ nhận ảnh JPG, PNG hoặc WebP.', 'error'); return; }
  if (file.size > 8 * 1024 * 1024) { toast.push('Ảnh quá lớn, chọn ảnh dưới 8 MB.', 'error'); return; }
  avatarBusy.value = true;
  try {
    const fd = new FormData();
    fd.append('file', await squareImage(file), 'avatar.jpg');
    await api.post('/api/me/avatar', undefined, { form: fd });
    await dir.load(true);
    toast.push('Đã cập nhật ảnh đại diện.', 'success');
  } catch (err) {
    toast.push(err?.message || 'Không tải được ảnh.', 'error');
  } finally {
    avatarBusy.value = false;
  }
}

async function removeAvatar() {
  avatarBusy.value = true;
  try {
    await api.del('/api/me/avatar');
    await dir.load(true);
    toast.push('Đã xóa ảnh đại diện.', 'success');
  } catch (err) {
    toast.push(err?.message || 'Không xóa được ảnh.', 'error');
  } finally {
    avatarBusy.value = false;
  }
}

onMounted(load);
</script>

<style scoped>
.pi-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px; align-items: start; }
.card { background: var(--surface); border: 1px solid var(--border); border-radius: var(--r-lg); padding: 18px 20px; box-shadow: var(--sh-1); }
.pi-head { display: flex; gap: 14px; margin-bottom: 18px; }
.pi-row { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; margin-top: 6px; }
.pi-hint { font-size: 12px; margin-top: 4px; }
.pi-file { cursor: pointer; font-size: 12.5px; font-weight: 600; padding: 5px 12px; border: 1px solid var(--border-strong); border-radius: var(--r-sm); }
.pi-file:focus-within { outline: 2px solid var(--accent); }
.pi-hidden { position: absolute; width: 1px; height: 1px; opacity: 0; }
.pi-field { margin-bottom: 14px; font-size: 13.5px; }
.pi-field label { font-weight: 600; }
.pi-input { flex: 1 1 180px; min-height: 36px; padding: 0 10px; border: 1px solid var(--border); border-radius: var(--r-sm); background: var(--surface); color: var(--ink); }
.pi-input:disabled { background: var(--surface-3); color: var(--ink-faint); }
.pi-vis { flex: 0 1 220px; }
.pi-color { display: block; margin-top: 6px; width: 64px; height: 34px; }
.pi-err { color: var(--danger); font-size: 12.5px; margin-bottom: 8px; }
.pi-perms { display: flex; flex-wrap: wrap; gap: 6px; }
@media (max-width: 820px) { .pi-grid { grid-template-columns: 1fr; } }
</style>
