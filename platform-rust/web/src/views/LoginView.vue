<template>
  <div class="login-wrap">
    <div class="login-art">
      <div class="lgl">
        <span class="logo"><AppIcon name="building" :size="24" /></span>
        <div>
          <b style="font-size: 17px">BQL Platform</b>
          <div style="color: #8fa0bb; font-size: 12px">Ban QLDA ĐTXD phường Bình Quới</div>
        </div>
      </div>
      <div>
        <h2>Không gian làm việc số của Ban Quản lý dự án</h2>
        <p>Giao diện Vue 3 mới đồng bộ hệ thiết kế: mỗi phân hệ một trang riêng, nối trực tiếp backend Rust an toàn nội bộ.</p>
        <div class="feats">
          <div class="feat"><AppIcon name="calendar" :size="18" />Nghỉ phép, lịch nghỉ &amp; quỹ phép minh bạch</div>
          <div class="feat"><AppIcon name="clock" :size="18" />Chấm công theo ca &amp; đề xuất giải trình</div>
          <div class="feat"><AppIcon name="tasks" :size="18" />Phân quyền 2 lớp cưỡng chế từ máy chủ</div>
        </div>
      </div>
      <small>Nền tảng Rust · Axum · SPA `/ui` song song `/app`</small>
    </div>

    <div class="login-form">
      <form class="login-box" @submit.prevent="submit">
        <h3>Đăng nhập</h3>
        <div class="hint">Nhập tài khoản được cấp để vào hệ thống.</div>

        <div class="field-group">
          <label for="login-u">Tên đăng nhập</label>
          <input id="login-u" v-model.trim="username" class="field-input" autocomplete="username" placeholder="Tên đăng nhập" required />
        </div>

        <div class="field-group">
          <label for="login-p">Mật khẩu</label>
          <input id="login-p" v-model="password" type="password" class="field-input" autocomplete="current-password" placeholder="Mật khẩu" required />
        </div>

        <BaseButton type="submit" block :loading="submitting" style="margin-top: 8px">
          {{ submitting ? 'Đang xác thực...' : 'Đăng nhập' }}
        </BaseButton>

        <p v-if="err" class="login-err" role="alert">{{ err }}</p>
      </form>
    </div>
  </div>
</template>

<script setup>
import { ref } from 'vue';
import { useRouter } from 'vue-router';
import { useAuthStore } from '@/stores/auth';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';

const router = useRouter();
const auth = useAuthStore();

const username = ref('');
const password = ref('');
const submitting = ref(false);
const err = ref('');

async function submit() {
  err.value = '';
  submitting.value = true;
  try {
    await auth.login(username.value, password.value);
    router.replace('/timeoff');
  } catch (e) {
    err.value = e?.message || 'Đăng nhập thất bại';
  } finally {
    submitting.value = false;
  }
}
</script>

<style scoped>
.login-wrap {
  min-height: 100vh;
  display: flex;
}
.login-art {
  flex: 1;
  background: linear-gradient(150deg, var(--brand), #0e2038 60%, #0b3a5e);
  color: #ffffff;
  padding: 52px;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
}
.lgl {
  display: flex;
  gap: 12px;
  align-items: center;
}
.lgl .logo {
  width: 44px;
  height: 44px;
  border-radius: 12px;
  background: var(--accent);
  display: grid;
  place-items: center;
}
.login-art h2 {
  font-size: 28px;
  font-weight: 800;
  max-width: 460px;
}
.login-art p {
  color: #aebdd4;
  max-width: 440px;
  margin-top: 12px;
}
.feats {
  display: flex;
  flex-direction: column;
  gap: 12px;
  margin-top: 24px;
}
.feat {
  display: flex;
  gap: 10px;
  align-items: center;
  color: #c7d4e8;
}
.feat svg {
  color: #38bdf8;
}
.login-art small {
  color: #7e8ba0;
}
.login-form {
  width: 440px;
  max-width: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 32px;
  background: var(--surface);
}
.login-box {
  width: 100%;
  max-width: 340px;
}
.login-box h3 {
  font-size: 22px;
}
.hint {
  color: var(--ink-faint);
  margin: 6px 0 20px;
  font-size: 13.5px;
}
.login-err {
  margin: 12px 0 0;
  color: var(--danger);
  font-size: 13px;
  font-weight: 500;
}
@media (max-width: 820px) {
  .login-art { display: none; }
  .login-form { width: 100%; }
}
</style>
