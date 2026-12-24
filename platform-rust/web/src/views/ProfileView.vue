<template>
  <AppShell>
    <PageHeader title="Hồ sơ cá nhân" subtitle="Thông tin tài khoản, đổi mật khẩu, xác thực 2 lớp và phiên đăng nhập" />

    <div class="prof-tabs" role="tablist">
      <button
        type="button"
        role="tab"
        :aria-selected="tab === 'info'"
        :class="['ptab', { active: tab === 'info' }]"
        @click="setTab('info')"
      >
        <AppIcon name="user" :size="15" />
        <span>Thông tin</span>
      </button>
      <button
        type="button"
        role="tab"
        :aria-selected="tab === 'security'"
        :class="['ptab', { active: tab === 'security' }]"
        @click="setTab('security')"
      >
        <AppIcon name="shield" :size="15" />
        <span>Bảo mật & đăng nhập</span>
      </button>
    </div>

    <div v-if="tab === 'info'" class="prof-grid">
      <section class="card">
        <div class="prof-id">
          <span class="prof-avatar">{{ userInitials(displayName) }}</span>
          <div>
            <h2>{{ displayName }}</h2>
            <div class="muted">{{ auth.user?.title || 'Cán bộ' }}</div>
            <div class="faint">@{{ auth.user?.username }}</div>
          </div>
        </div>
        <dl class="kv-grid">
          <dt>Tên đăng nhập</dt>
          <dd>@{{ auth.user?.username }}</dd>
          <dt>Chức danh</dt>
          <dd>{{ auth.user?.title || '—' }}</dd>
          <dt>Vai trò hệ thống</dt>
          <dd>
            <StatusChip :tone="auth.user?.is_admin ? 'accent' : 'todo'">
              {{ auth.user?.is_admin ? 'Quản trị hệ thống' : 'Người dùng' }}
            </StatusChip>
          </dd>
        </dl>
      </section>

      <section class="card">
        <h3 class="card-title">Quyền của tôi</h3>
        <p class="faint" style="margin: 4px 0 12px">Danh sách quyền được cấp qua vai trò trên máy chủ.</p>
        <div class="perm-wrap">
          <StatusChip v-if="auth.hasPerm('*')" tone="danger">Toàn quyền quản trị</StatusChip>
          <StatusChip v-for="p in permsList" :key="p" tone="todo">{{ p }}</StatusChip>
          <span v-if="!permsList.length && !auth.hasPerm('*')" class="faint">Không có quyền đặc biệt nào.</span>
        </div>
      </section>
    </div>

    <div v-else class="sec-stack">
      <div class="prof-grid">
        <section class="card">
          <div class="card-head-inline">
            <h3 class="card-title">Đổi mật khẩu</h3>
          </div>
          <p class="faint" style="margin: 6px 0 12px">Mật khẩu tối thiểu 8 ký tự, gồm cả chữ và số.</p>
          <div class="field-group">
            <label for="pw-old">Mật khẩu hiện tại</label>
            <NInput id="pw-old" v-model:value="pwForm.old" type="password" show-password-on="click" />
          </div>
          <div class="field-group">
            <label for="pw-new">Mật khẩu mới</label>
            <NInput id="pw-new" v-model:value="pwForm.next" type="password" show-password-on="click" />
          </div>
          <div class="field-group">
            <label for="pw-confirm">Nhập lại mật khẩu mới</label>
            <NInput id="pw-confirm" v-model:value="pwForm.confirm" type="password" show-password-on="click" />
          </div>
          <div v-if="pwErr" class="err-txt">{{ pwErr }}</div>
          <BaseButton variant="primary" :loading="pwSaving" @click="savePassword">Lưu mật khẩu mới</BaseButton>
        </section>

        <section class="card">
          <div class="card-head-inline">
            <h3 class="card-title">Xác thực hai lớp (2FA)</h3>
            <StatusChip :tone="twofa?.enabled ? 'done' : 'todo'">
              {{ twofa?.enabled ? 'Đang bật' : 'Chưa bật' }}
            </StatusChip>
          </div>
          <StateView :state="secState" :message="secErr" :rows="2" @retry="loadSecurity">
            <p class="faint" style="margin: 6px 0 12px">
              Ngoài mật khẩu, mỗi lần đăng nhập cần thêm mã 6 số từ ứng dụng xác thực trên điện thoại.
            </p>
            <div v-if="twofa?.enabled" class="sec-meta">
              <div>Bật từ: <b>{{ fmtDateTime(twofa.enabled_at) }}</b></div>
              <div>Mã dự phòng còn lại: <b>{{ twofa.backup_remaining ?? 0 }}</b> mã</div>
              <div class="sec-actions">
                <BaseButton variant="secondary" size="sm" @click="openRegen">Tạo mã dự phòng mới</BaseButton>
                <BaseButton v-if="!twofa.required" variant="ghost" size="sm" @click="openDisable2fa">Tắt 2FA</BaseButton>
              </div>
            </div>
            <div v-else>
              <BaseButton variant="primary" @click="startSetup2fa">Bật xác thực hai lớp</BaseButton>
            </div>
          </StateView>
        </section>
      </div>

      <section class="card">
        <div class="card-head-inline">
          <h3 class="card-title">Thiết bị đang đăng nhập</h3>
          <BaseButton
            v-if="otherSessionCount > 0"
            variant="secondary"
            size="sm"
            @click="confirmRevokeOthers = true"
          >
            Đăng xuất các thiết bị khác
          </BaseButton>
        </div>
        <div v-if="!sessions.length" class="faint" style="margin-top: 8px">Không có dữ liệu phiên đăng nhập.</div>
        <div v-else class="session-list">
          <div v-for="s in sessions" :key="s.id" class="session-row">
            <AppIcon :name="/iPhone|iPad|Android/.test(s.browser || '') ? 'smartphone' : 'monitor'" :size="18" />
            <div class="session-main">
              <div class="session-title">
                <b>{{ s.browser || 'Trình duyệt' }}</b>
                <StatusChip v-if="s.current" tone="done">Thiết bị này</StatusChip>
              </div>
              <div class="faint">
                IP {{ s.ip || 'không rõ' }} · Đăng nhập {{ fmtDateTime(s.created_at) }} · Hoạt động {{ relTime(s.last_seen_at) }}
              </div>
            </div>
            <BaseButton v-if="!s.current" variant="ghost" size="sm" @click="revokeSession(s.id)">Đăng xuất</BaseButton>
          </div>
        </div>
      </section>

      <section class="card">
        <h3 class="card-title">Lịch sử đăng nhập</h3>
        <DataTable
          v-if="loginHistory.length"
          :columns="histColumns"
          :rows="loginHistory"
          :clickable="false"
          :pagination="false"
          style="margin-top: 10px"
        >
          <template #cell-created_at="{ row }">{{ fmtDateTime(row.created_at) }}</template>
          <template #cell-success="{ row }">
            <StatusChip :tone="row.success ? 'done' : 'danger'">
              {{ row.success ? 'Thành công' : 'Thất bại' }}
            </StatusChip>
          </template>
        </DataTable>
        <div v-else class="faint" style="margin-top: 8px">Chưa có lịch sử đăng nhập nào được ghi nhận.</div>
      </section>
    </div>

    <!-- Thiết lập 2FA -->
    <BaseModal :open="!!setupData" title="Bật xác thực hai lớp" width="480px" @close="setupData = null">
      <div v-if="setupData" class="twofa-setup">
        <p class="faint" style="margin: 0">Quét mã QR bằng Google Authenticator / Microsoft Authenticator hoặc nhập khóa thủ công:</p>
        <div class="qr-row">
          <img v-if="setupData.qr" :src="setupData.qr" alt="Mã QR xác thực hai lớp" width="160" height="160" class="qr-img" />
          <div class="qr-info">
            <div class="faint">Khóa thiết lập</div>
            <code class="mono">{{ setupData.secret_display || setupData.secret }}</code>
          </div>
        </div>
        <div class="field-group" style="margin-bottom: 0">
          <label for="tf-enable-code">Nhập mã 6 số để xác nhận</label>
          <NInput id="tf-enable-code" v-model:value="tfCode" placeholder="000000" maxlength="7" />
        </div>
        <div v-if="tfErr" class="err-txt">{{ tfErr }}</div>
      </div>
      <template #footer>
        <BaseButton variant="ghost" @click="setupData = null">Hủy</BaseButton>
        <BaseButton variant="primary" :loading="tfSaving" @click="confirmEnable2fa">Xác nhận & bật</BaseButton>
      </template>
    </BaseModal>

    <!-- Xác nhận mật khẩu + mã (tắt 2FA / tạo lại mã) -->
    <BaseModal :open="!!codeAction" :title="codeAction === 'disable' ? 'Tắt xác thực hai lớp' : 'Tạo bộ mã dự phòng mới'" width="440px" @close="codeAction = null">
      <div class="field-group">
        <label for="act-pw">Mật khẩu hiện tại</label>
        <NInput id="act-pw" v-model:value="actForm.password" type="password" show-password-on="click" />
      </div>
      <div class="field-group" style="margin-bottom: 0">
        <label for="act-code">Mã 6 số hoặc mã dự phòng</label>
        <NInput id="act-code" v-model:value="actForm.code" />
      </div>
      <div v-if="tfErr" class="err-txt">{{ tfErr }}</div>
      <template #footer>
        <BaseButton variant="ghost" @click="codeAction = null">Hủy</BaseButton>
        <BaseButton :variant="codeAction === 'disable' ? 'danger' : 'primary'" :loading="tfSaving" @click="submitCodeAction">Xác nhận</BaseButton>
      </template>
    </BaseModal>

    <!-- Hiển thị mã dự phòng một lần -->
    <BaseModal :open="backupCodes.length > 0" title="Lưu mã dự phòng (chỉ hiện một lần)" width="440px" @close="backupCodes = []">
      <p class="faint" style="margin-top: 0">Mỗi mã chỉ dùng được một lần khi không có điện thoại.</p>
      <ol class="backup-grid">
        <li v-for="c in backupCodes" :key="c"><code>{{ c }}</code></li>
      </ol>
      <template #footer>
        <BaseButton variant="primary" @click="backupCodes = []">Tôi đã lưu các mã này</BaseButton>
      </template>
    </BaseModal>

    <ConfirmModal
      :open="confirmRevokeOthers"
      title="Đăng xuất các thiết bị khác"
      message="Mọi phiên đăng nhập trên thiết bị khác sẽ bị kết thúc. Thiết bị hiện tại vẫn giữ đăng nhập."
      ok-text="Đăng xuất"
      danger
      @close="confirmRevokeOthers = false"
      @confirm="revokeOthers"
    />
  </AppShell>
</template>

<script setup>
import { computed, reactive, ref, watch } from 'vue';
import { NInput } from 'naive-ui';
import { api } from '@/api/client';
import { useAuthStore } from '@/stores/auth';
import { useToastStore } from '@/stores/toast';
import { useUrlQuery } from '@/composables/useUrlQuery';
import { fmtDateTime, relTime, userInitials } from '@/utils/format';
import AppShell from '@/components/layout/AppShell.vue';
import PageHeader from '@/components/ui/PageHeader.vue';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import DataTable from '@/components/ui/DataTable.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import StateView from '@/components/shared/StateView.vue';
import ConfirmModal from '@/components/shared/ConfirmModal.vue';

const auth = useAuthStore();
const toast = useToastStore();
const { setQuery, getParam } = useUrlQuery();

const tab = computed(() => (getParam('tab', 'info') === 'security' ? 'security' : 'info'));
const displayName = computed(() => auth.user?.full_name || auth.user?.username || 'Người dùng');
const permsList = computed(() => (Array.isArray(auth.user?.perms) ? auth.user.perms.filter((p) => p !== '*') : []));

const pwForm = reactive({ old: '', next: '', confirm: '' });
const pwErr = ref('');
const pwSaving = ref(false);

const secLoading = ref(false);
const secErr = ref('');
const twofa = ref(null);
const sessions = ref([]);
const loginHistory = ref([]);
const confirmRevokeOthers = ref(false);

const setupData = ref(null);
const tfCode = ref('');
const tfErr = ref('');
const tfSaving = ref(false);
const codeAction = ref(null);
const actForm = reactive({ password: '', code: '' });
const backupCodes = ref([]);

const otherSessionCount = computed(() => sessions.value.filter((s) => !s.current).length);
const secState = computed(() => {
  if (secLoading.value) return 'loading';
  if (secErr.value) return 'error';
  return 'ready';
});

const histColumns = [
  { key: 'created_at', label: 'Thời gian', width: 160 },
  { key: 'success', label: 'Kết quả', width: 120 },
  { key: 'method', label: 'Phương thức', width: 140 },
  { key: 'ip', label: 'IP', width: 130 },
  { key: 'browser', label: 'Trình duyệt' }
];

function setTab(next) {
  setQuery({ tab: next === 'info' ? '' : next });
}

async function loadSecurity() {
  secLoading.value = true;
  secErr.value = '';
  try {
    const [secRes, sesRes, histRes] = await Promise.allSettled([
      api.get('/api/me/security'),
      api.get('/api/me/sessions'),
      api.get('/api/me/login-history', { query: { page: 1, size: 15 } })
    ]);
    if (secRes.status === 'fulfilled') twofa.value = secRes.value?.twofa || null;
    if (sesRes.status === 'fulfilled') sessions.value = Array.isArray(sesRes.value) ? sesRes.value : [];
    if (histRes.status === 'fulfilled') loginHistory.value = histRes.value?.items || [];
    if (secRes.status === 'rejected' && sesRes.status === 'rejected') {
      secErr.value = secRes.reason?.message || 'Không tải được thông tin bảo mật.';
    }
  } finally {
    secLoading.value = false;
  }
}

async function savePassword() {
  pwErr.value = '';
  if (!pwForm.old || !pwForm.next) {
    pwErr.value = 'Vui lòng nhập đầy đủ mật khẩu hiện tại và mật khẩu mới.';
    return;
  }
  if (pwForm.next !== pwForm.confirm) {
    pwErr.value = 'Mật khẩu nhập lại không khớp.';
    return;
  }
  pwSaving.value = true;
  try {
    await auth.changePassword(pwForm.old, pwForm.next);
    pwForm.old = '';
    pwForm.next = '';
    pwForm.confirm = '';
    toast.push('Đã đổi mật khẩu. Các thiết bị khác đã được đăng xuất.', 'success');
  } catch (e) {
    pwErr.value = e.message || 'Không đổi được mật khẩu.';
  } finally {
    pwSaving.value = false;
  }
}

async function startSetup2fa() {
  tfErr.value = '';
  tfCode.value = '';
  try {
    setupData.value = await api.post('/api/me/2fa/setup');
  } catch (e) {
    toast.push(e.message || 'Không khởi tạo được xác thực hai lớp.', 'error');
  }
}

async function confirmEnable2fa() {
  const code = tfCode.value.replace(/\s/g, '');
  if (!/^\d{6}$/.test(code)) {
    tfErr.value = 'Vui lòng nhập đủ 6 chữ số.';
    return;
  }
  tfSaving.value = true;
  tfErr.value = '';
  try {
    const r = await api.post('/api/me/2fa/enable', { code });
    setupData.value = null;
    backupCodes.value = r?.backup_codes || [];
    toast.push('Đã bật xác thực hai lớp.', 'success');
    await loadSecurity();
  } catch (e) {
    tfErr.value = e.message || 'Mã xác thực không hợp lệ.';
  } finally {
    tfSaving.value = false;
  }
}

function openRegen() {
  actForm.password = '';
  actForm.code = '';
  tfErr.value = '';
  codeAction.value = 'regen';
}

function openDisable2fa() {
  actForm.password = '';
  actForm.code = '';
  tfErr.value = '';
  codeAction.value = 'disable';
}

async function submitCodeAction() {
  if (!actForm.password || !actForm.code) {
    tfErr.value = 'Vui lòng nhập đầy đủ mật khẩu và mã xác thực.';
    return;
  }
  tfSaving.value = true;
  tfErr.value = '';
  try {
    if (codeAction.value === 'disable') {
      await api.post('/api/me/2fa/disable', { password: actForm.password, code: actForm.code });
      toast.push('Đã tắt xác thực hai lớp.', 'success');
    } else {
      const r = await api.post('/api/me/2fa/backup-codes', { password: actForm.password, code: actForm.code });
      backupCodes.value = r?.backup_codes || [];
    }
    codeAction.value = null;
    await loadSecurity();
  } catch (e) {
    tfErr.value = e.message || 'Thao tác không thành công.';
  } finally {
    tfSaving.value = false;
  }
}

async function revokeSession(id) {
  try {
    await api.del(`/api/me/sessions/${id}`);
    toast.push('Đã đăng xuất thiết bị.', 'success');
    await loadSecurity();
  } catch (e) {
    toast.push(e.message || 'Không đăng xuất được thiết bị.', 'error');
  }
}

async function revokeOthers() {
  try {
    const r = await api.post('/api/me/sessions/revoke-others');
    confirmRevokeOthers.value = false;
    toast.push(`Đã đăng xuất ${r?.revoked || 0} thiết bị.`, 'success');
    await loadSecurity();
  } catch (e) {
    toast.push(e.message || 'Không thực hiện được.', 'error');
  }
}

watch(tab, (t) => {
  if (t === 'security') loadSecurity();
}, { immediate: true });
</script>

<style scoped>
.prof-tabs {
  display: flex;
  gap: 8px;
  margin-bottom: 16px;
  border-bottom: 1px solid var(--border);
  padding-bottom: 10px;
}
.ptab {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 7px 14px;
  border-radius: var(--r-pill);
  border: 1px solid var(--border);
  background: var(--surface);
  color: var(--ink-soft);
  font-size: 13px;
  font-weight: 600;
}
.ptab.active {
  background: var(--accent);
  border-color: var(--accent);
  color: #fff;
}
.prof-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 16px;
}
.sec-stack {
  display: flex;
  flex-direction: column;
  gap: 16px;
}
.card {
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: var(--r-lg);
  padding: 18px 20px;
  box-shadow: var(--sh-1);
}
.card-title { font-size: 15px; font-weight: 700; margin: 0; }
.card-head-inline {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}
.prof-id {
  display: flex;
  align-items: center;
  gap: 14px;
  margin-bottom: 16px;
}
.prof-avatar {
  width: 56px;
  height: 56px;
  border-radius: 50%;
  background: var(--accent);
  color: #fff;
  display: grid;
  place-items: center;
  font-size: 18px;
  font-weight: 700;
}
.kv-grid {
  display: grid;
  grid-template-columns: 140px 1fr;
  gap: 8px 12px;
  margin: 0;
  font-size: 13.5px;
}
.kv-grid dt { color: var(--ink-faint); }
.kv-grid dd { margin: 0; font-weight: 500; }
.perm-wrap { display: flex; flex-wrap: wrap; gap: 6px; }
.err-txt { color: var(--danger); font-size: 12.5px; margin: 8px 0; }
.sec-meta { display: flex; flex-direction: column; gap: 6px; font-size: 13.5px; }
.sec-actions { display: flex; gap: 8px; flex-wrap: wrap; margin-top: 8px; }
.session-list { display: flex; flex-direction: column; gap: 10px; margin-top: 12px; }
.session-row {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 10px 12px;
  border-radius: var(--r);
  border: 1px solid var(--border);
  background: var(--surface-2);
}
.session-main { flex: 1; min-width: 0; }
.session-title { display: flex; align-items: center; gap: 8px; }
.twofa-setup { display: flex; flex-direction: column; gap: 12px; }
.qr-row { display: flex; align-items: center; gap: 16px; flex-wrap: wrap; }
.qr-img { border-radius: var(--r); border: 1px solid var(--border); background: #fff; }
.backup-grid {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 8px;
  padding-left: 20px;
  margin: 0;
}
@media (max-width: 820px) {
  .prof-grid { grid-template-columns: 1fr; }
}
</style>
