<template>
  <AuthLayout :title="stepTitle" :hint="stepHint">
          <!-- Bước 2: xác thực hai lớp -->
          <form v-if="step === 'twofa'" @submit.prevent="submitCode" novalidate>
            <div class="field-group">
              <label for="login-code">{{ useBackup ? 'Mã dự phòng' : 'Mã xác thực' }}</label>
              <NInput
                ref="codeInput"
                v-model:value="code"
                size="large"
                :placeholder="useBackup ? 'xxxxx-xxxxx' : '000000'"
                :maxlength="useBackup ? 12 : 7"
                :status="err && !code.trim() ? 'error' : undefined"
                :input-props="{ id: 'login-code', autocomplete: 'one-time-code', inputmode: useBackup ? 'text' : 'numeric' }"
              />
            </div>
            <div v-if="err" class="login-err" role="alert">
              <AppIcon name="alert" :size="16" />
              <span>{{ err }}</span>
            </div>
            <BaseButton type="submit" block :loading="submitting" style="margin-top: 8px; height: 42px">
              {{ submitting ? 'Đang kiểm tra...' : 'Xác nhận' }}
            </BaseButton>
            <div class="step-links">
              <button type="button" class="link-btn" @click="toggleBackup">
                {{ useBackup ? 'Dùng mã 6 số trong ứng dụng' : 'Không dùng được điện thoại? Nhập mã dự phòng' }}
              </button>
              <button type="button" class="link-btn" @click="backToLogin()">Quay lại đăng nhập</button>
            </div>
          </form>

          <!-- Đổi mật khẩu bắt buộc ở lần đăng nhập đầu -->
          <form v-else-if="step === 'change'" @submit.prevent="submitChange" novalidate>
            <div v-if="askCurrent" class="field-group">
              <label for="login-cp">Mật khẩu hiện tại (mật khẩu tạm được cấp)</label>
              <NInput
                v-model:value="password"
                size="large"
                type="password"
                show-password-on="click"
                placeholder="Nhập mật khẩu đang dùng"
                :status="err && !password ? 'error' : undefined"
                :input-props="{ id: 'login-cp', autocomplete: 'current-password' }"
              />
            </div>
            <div class="field-group">
              <label for="login-np">Mật khẩu mới</label>
              <NInput
                v-model:value="newPassword"
                size="large"
                type="password"
                show-password-on="click"
                :placeholder="passwordHint"
                :status="err && !newPassword ? 'error' : undefined"
                :input-props="{ id: 'login-np', autocomplete: 'new-password' }"
              />
            </div>
            <div class="field-group">
              <label for="login-np2">Nhập lại mật khẩu mới</label>
              <NInput
                v-model:value="newPassword2"
                size="large"
                type="password"
                show-password-on="click"
                placeholder="Nhập lại để tránh gõ nhầm"
                :status="err && newPassword !== newPassword2 ? 'error' : undefined"
                :input-props="{ id: 'login-np2', autocomplete: 'new-password' }"
              />
            </div>
            <div v-if="err" class="login-err" role="alert">
              <AppIcon name="alert" :size="16" />
              <span>{{ err }}</span>
            </div>
            <BaseButton type="submit" block :loading="submitting" style="margin-top: 8px; height: 42px">
              {{ submitting ? 'Đang lưu...' : 'Đổi mật khẩu và vào hệ thống' }}
            </BaseButton>
            <div class="step-links">
              <button type="button" class="link-btn" @click="cancelChange">Đăng xuất</button>
            </div>
          </form>

          <!-- Quên mật khẩu -->
          <form v-else-if="step === 'forgot'" @submit.prevent="submitForgot" novalidate>
            <div class="field-group">
              <label for="login-fg">Tên đăng nhập hoặc email</label>
              <NInput
                v-model:value="forgotLogin"
                size="large"
                placeholder="Nhập tên đăng nhập hoặc email đã khai báo"
                :input-props="{ id: 'login-fg', autocomplete: 'username' }"
              />
            </div>
            <div v-if="err" class="login-err" role="alert">
              <AppIcon name="alert" :size="16" />
              <span>{{ err }}</span>
            </div>
            <p v-if="forgotMsg" class="login-ok" role="status">{{ forgotMsg }}</p>
            <BaseButton type="submit" block :loading="submitting" :disabled="cooldown > 0" style="margin-top: 8px; height: 42px">
              {{ cooldown > 0 ? `Gửi lại sau ${cooldown} giây` : forgotMsg ? 'Gửi lại' : 'Gửi hướng dẫn' }}
            </BaseButton>
            <div class="step-links">
              <button type="button" class="link-btn" @click="router.push('/reset-password')">Đã có mã đặt lại trong email</button>
              <button type="button" class="link-btn" @click="backToLogin()">Quay lại đăng nhập</button>
            </div>
          </form>

          <form v-else @submit.prevent="submit" novalidate>
            <p v-if="auth.notice" class="login-ok" role="status">{{ auth.notice }}</p>
            <div class="field-group">
              <label for="login-u">Tên đăng nhập</label>
              <NInput
                v-model:value="username"
                size="large"
                placeholder="Nhập tên đăng nhập"
                :status="err && !username.trim() ? 'error' : undefined"
                :input-props="{ id: 'login-u', autocomplete: 'username' }"
              />
            </div>

            <div class="field-group">
              <label for="login-p">Mật khẩu</label>
              <div class="pw-wrap">
                <NInput
                  v-model:value="password"
                  size="large"
                  :type="showPassword ? 'text' : 'password'"
                  placeholder="Nhập mật khẩu"
                  :status="err && !password ? 'error' : undefined"
                  :input-props="{ id: 'login-p', autocomplete: 'current-password', style: 'padding-right: 36px' }"
                />
                <button
                  type="button"
                  class="pw-toggle"
                  :aria-label="showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'"
                  @click="showPassword = !showPassword"
                >
                  <AppIcon :name="showPassword ? 'eyeOff' : 'eye'" :size="16" />
                </button>
              </div>
            </div>

            <label class="login-remember"><input v-model="remember" type="checkbox" /> Ghi nhớ đăng nhập trên máy này</label>

            <div v-if="err" class="login-err" role="alert">
              <AppIcon name="alert" :size="16" />
              <span>{{ err }}</span>
            </div>

            <BaseButton type="submit" block :loading="submitting" style="margin-top: 8px; height: 42px">
              {{ submitting ? 'Đang xác thực...' : 'Đăng nhập' }}
            </BaseButton>
            <div v-if="meta.loaded" class="step-links">
              <button v-if="meta.mailEnabled" type="button" class="link-btn" @click="openForgot">Quên mật khẩu?</button>
              <span v-else class="login-note">Quên mật khẩu? Liên hệ quản trị hệ thống để được cấp lại.</span>
            </div>
          </form>

          <div class="card-foot">
            <a href="/app" class="alt-link">
              <span>Chuyển sang bản /app truyền thống</span>
              <AppIcon name="external" :size="13" />
            </a>
          </div>
  </AuthLayout>
</template>

<script setup>
import { usePasswordHint } from '@/composables/usePasswordHint';
import { ref, computed, nextTick, onBeforeUnmount } from 'vue';
import { api } from '@/api/client';
import { useMetaStore } from '@/stores/meta';
import AuthLayout from '@/components/auth/AuthLayout.vue';
import { useRoute, useRouter } from 'vue-router';
import { NInput } from 'naive-ui';
import { HOME_PATH, safeRedirect } from '@/router/index.js';
import { useAuthStore } from '@/stores/auth';
import { useToastStore } from '@/stores/toast';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';

const router = useRouter();
const route = useRoute();
const auth = useAuthStore();
const meta = useMetaStore();

const username = ref('');
const password = ref('');
const showPassword = ref(false);
const toast = useToastStore();
const REMEMBER_KEY = 'qtdh.login.remember';
const remember = ref(readRemember());
function readRemember() {
  try { return localStorage.getItem(REMEMBER_KEY) === '1'; } catch { return false; }
}
const submitting = ref(false);
const err = ref('');

// 'login' → (tài khoản bật xác thực hai lớp) 'twofa' → (lần đăng nhập đầu) 'change'
// Mở lại trang khi phiên còn mật khẩu tạm: vào thẳng bước đổi và hỏi lại mật khẩu hiện tại.
const resumed = !auth.previewMode && !!auth.user?.must_change_password;
const step = ref(resumed ? 'change' : 'login');
const askCurrent = ref(resumed);
const challenge = ref('');
const code = ref('');
const useBackup = ref(false);
const codeInput = ref(null);
const newPassword = ref('');
const newPassword2 = ref('');

const stepTitle = computed(() => ({
  twofa: 'Xác thực hai lớp',
  change: 'Đổi mật khẩu lần đầu',
  forgot: 'Quên mật khẩu'
}[step.value] || 'Đăng nhập hệ thống'));
const stepHint = computed(() => {
  if (step.value === 'twofa') {
    return useBackup.value
      ? 'Nhập một trong các mã dự phòng đã lưu khi bật xác thực hai lớp. Mỗi mã chỉ dùng được một lần.'
      : 'Mở ứng dụng xác thực trên điện thoại và nhập mã 6 số đang hiển thị.';
  }
  if (step.value === 'change') return 'Tài khoản đang dùng mật khẩu tạm. Đặt mật khẩu riêng trước khi sử dụng hệ thống.';
  if (step.value === 'forgot') return 'Hướng dẫn đặt lại mật khẩu sẽ được gửi tới email của tài khoản.';
  return 'Sử dụng tài khoản nội bộ được cấp để truy cập không gian làm việc.';
});

function backToLogin(message = '') {
  step.value = 'login';
  challenge.value = '';
  code.value = '';
  useBackup.value = false;
  password.value = '';
  err.value = message;
}

const forgotLogin = ref('');
const forgotMsg = ref('');
const cooldown = ref(0);
let timer = null;
onBeforeUnmount(() => clearInterval(timer));

function openForgot() {
  step.value = 'forgot';
  forgotLogin.value = username.value.trim();
  forgotMsg.value = '';
  err.value = '';
}

/** Máy chủ luôn trả cùng một lời nhắn dù tài khoản có tồn tại hay không — chỉ hiển thị nguyên văn. */
async function submitForgot() {
  err.value = '';
  const login = forgotLogin.value.trim();
  if (!login) {
    err.value = 'Vui lòng nhập tên đăng nhập hoặc email.';
    return;
  }
  submitting.value = true;
  try {
    const r = await api.post('/api/auth/forgot', { login });
    forgotMsg.value = r?.message || 'Đã ghi nhận yêu cầu.';
    cooldown.value = 30;
    clearInterval(timer);
    timer = setInterval(() => {
      cooldown.value -= 1;
      if (cooldown.value <= 0) clearInterval(timer);
    }, 1000);
  } catch (e) {
    err.value = e?.message || 'Chưa gửi được yêu cầu.';
  } finally {
    submitting.value = false;
  }
}

function toggleBackup() {
  useBackup.value = !useBackup.value;
  code.value = '';
  err.value = '';
  nextTick(() => codeInput.value?.focus());
}

/**
 * Trang mở sau khi đăng nhập: trang người dùng định mở (liên kết sâu mà router đã lưu vào
 * `?redirect=`), nếu không thì trang chủ — KHÔNG cứng vào một phân hệ nào.
 */
function afterLogin() {
  return safeRedirect(route.query.redirect) || HOME_PATH;
}

/** Vào hệ thống, hoặc dừng ở bước đổi mật khẩu nếu tài khoản còn mật khẩu tạm. */
function enter(me) {
  if (me?.must_change_password) {
    step.value = 'change';
    err.value = '';
    return;
  }
  goAfterLogin();
}

/** Phiên hết hạn giữa chừng: màn đăng nhập hiện đè trên trang đang mở, đăng nhập xong thì ở nguyên đó. */
function goAfterLogin() {
  if (route.name === 'login') router.replace(afterLogin());
}

async function submit() {
  err.value = '';
  const u = username.value.trim();
  if (!u || !password.value) {
    err.value = 'Vui lòng nhập đầy đủ tên đăng nhập và mật khẩu.';
    return;
  }
  submitting.value = true;
  try {
    try { localStorage.setItem(REMEMBER_KEY, remember.value ? '1' : ''); } catch { /* không lưu được thì thôi */ }
    const res = await auth.login(u, password.value, remember.value);
    if (res?.twofa_required) {
      challenge.value = res.challenge;
      step.value = 'twofa';
      nextTick(() => codeInput.value?.focus());
      return;
    }
    enter(res);
  } catch (e) {
    err.value = e?.message || 'Thông tin đăng nhập chưa chính xác hoặc phiên bị từ chối.';
  } finally {
    submitting.value = false;
  }
}

async function submitCode() {
  err.value = '';
  const c = code.value.trim();
  if (!c) {
    err.value = 'Vui lòng nhập mã.';
    return;
  }
  submitting.value = true;
  try {
    const { me, backupRemaining } = await auth.verifyTwoFactor(challenge.value, c);
    if (Number.isFinite(backupRemaining) && backupRemaining <= 3) {
      toast.push(`Chỉ còn ${backupRemaining} mã dự phòng. Hãy tạo bộ mã mới trong Hồ sơ cá nhân → Bảo mật.`, 'warn', 9000);
    }
    enter(me);
  } catch (e) {
    // Bước 2 hết hạn / nhập sai quá số lần / tài khoản bị khoá: quay về bước 1 kèm lời của máy chủ.
    if (e?.data?.details?.code === 'CHALLENGE_EXPIRED' || e?.status === 423 || e?.status === 403) {
      backToLogin(e.message);
    } else {
      err.value = e?.message || 'Mã xác thực không đúng hoặc đã hết hạn.';
      code.value = '';
    }
  } finally {
    submitting.value = false;
  }
}

async function submitChange() {
  err.value = '';
  if (!password.value) {
    askCurrent.value = true;
    err.value = 'Vui lòng nhập mật khẩu hiện tại.';
    return;
  }
  if (!newPassword.value || newPassword.value !== newPassword2.value) {
    err.value = newPassword.value ? 'Hai lần nhập mật khẩu mới chưa khớp nhau.' : 'Vui lòng nhập mật khẩu mới.';
    return;
  }
  submitting.value = true;
  try {
    await auth.changePassword(password.value, newPassword.value);
    newPassword.value = '';
    newPassword2.value = '';
    goAfterLogin();
  } catch (e) {
    err.value = e?.message || 'Chưa đổi được mật khẩu.';
  } finally {
    submitting.value = false;
  }
}

async function cancelChange() {
  await auth.logout();
  newPassword.value = '';
  newPassword2.value = '';
  askCurrent.value = false;
  backToLogin();
}
const passwordHint = usePasswordHint();
</script>

<style scoped>
.login-remember { display: flex; align-items: center; gap: 8px; min-height: 32px; margin-bottom: 8px; font-size: 13px; color: var(--ink-soft); }
.login-note { font-size: 12.5px; color: var(--ink-faint); }
</style>
