<template>
  <div class="login-wrap">
    <!-- Left Architectural Stage -->
    <section class="login-stage" aria-label="Giới thiệu hệ thống">
      <div class="stage-grid" aria-hidden="true"></div>
      <div class="stage-inner">
        <div class="brand-lockup">
          <span class="brand-mark">
            <AppIcon name="building" :size="22" />
          </span>
          <div>
            <div class="brand-name">BQL Platform</div>
            <div class="brand-org">Ban Quản lý dự án ĐTXD phường Bình Quới</div>
          </div>
        </div>

        <div class="hero-block">
          <div class="hero-tag">
            <AppIcon name="shield" :size="13" />
            <span>Hệ thống điều hành nội bộ</span>
          </div>
          <h1>Không gian làm việc số chuẩn mực, minh bạch và tập trung</h1>
          <p>
            Hợp nhất nghiệp vụ hành chính, nhân sự, chấm công và quản lý đề xuất trên nền tảng Rust an toàn nội bộ.
          </p>

          <div class="pillar-list">
            <div class="pillar">
              <span class="pillar-ic"><AppIcon name="calendar" :size="16" /></span>
              <div>
                <strong>Nghỉ phép &amp; Quỹ phép năm</strong>
                <span>Theo dõi hạn mức tự động, luồng duyệt theo thẩm quyền</span>
              </div>
            </div>
            <div class="pillar">
              <span class="pillar-ic"><AppIcon name="clock" :size="16" /></span>
              <div>
                <strong>Chấm công ca &amp; Giải trình</strong>
                <span>Ghi nhận vào/ra theo ca, đối soát và xác nhận bảng công tháng</span>
              </div>
            </div>
            <div class="pillar">
              <span class="pillar-ic"><AppIcon name="shield" :size="16" /></span>
              <div>
                <strong>Phân quyền 2 lớp tại máy chủ</strong>
                <span>Kiểm soát truy cập từng bản ghi, bảo mật thông tin cơ quan</span>
              </div>
            </div>
          </div>
        </div>

        <div class="stage-foot">
          <span>Kiến trúc Rust · Axum</span>
          <span class="dot" aria-hidden="true"></span>
          <span>Phục vụ song song <code>/ui</code> &amp; <code>/app</code></span>
        </div>
      </div>
    </section>

    <!-- Right Form Stage -->
    <section class="login-panel">
      <div class="panel-top">
        <div class="mobile-brand">
          <span class="mobile-logo"><AppIcon name="building" :size="18" /></span>
          <div>
            <b>BQL Platform</b>
            <small>Ban QLDA ĐTXD phường Bình Quới</small>
          </div>
        </div>

        <button
          type="button"
          class="theme-btn"
          :aria-label="themeStore.isDark ? 'Chuyển sang giao diện Sáng' : 'Chuyển sang giao diện Tối'"
          @click="themeStore.toggle()"
        >
          <AppIcon :name="themeStore.isDark ? 'sun' : 'moon'" :size="16" />
          <span>{{ themeStore.isDark ? 'Sáng' : 'Tối' }}</span>
        </button>
      </div>

      <div class="form-center">
        <div class="login-card">
          <div class="card-head">
            <h2>Đăng nhập hệ thống</h2>
            <p>Sử dụng tài khoản nội bộ được cấp để truy cập không gian làm việc.</p>
          </div>

          <form @submit.prevent="submit" novalidate>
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

            <div v-if="err" class="login-err" role="alert">
              <AppIcon name="alert" :size="16" />
              <span>{{ err }}</span>
            </div>

            <BaseButton type="submit" block :loading="submitting" style="margin-top: 8px; height: 42px">
              {{ submitting ? 'Đang xác thực...' : 'Đăng nhập' }}
            </BaseButton>
          </form>

          <div class="card-foot">
            <a href="/app" class="alt-link">
              <span>Chuyển sang bản /app truyền thống</span>
              <AppIcon name="external" :size="13" />
            </a>
          </div>
        </div>
      </div>

      <div class="panel-bottom">
        <span>© Ban QLDA ĐTXD phường Bình Quới · Cổng nội bộ</span>
      </div>
    </section>
  </div>
</template>

<script setup>
import { ref } from 'vue';
import { useRouter } from 'vue-router';
import { NInput } from 'naive-ui';
import { useAuthStore } from '@/stores/auth';
import { useThemeStore } from '@/stores/theme';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';

const router = useRouter();
const auth = useAuthStore();
const themeStore = useThemeStore();

const username = ref('');
const password = ref('');
const showPassword = ref(false);
const submitting = ref(false);
const err = ref('');

async function submit() {
  err.value = '';
  const u = username.value.trim();
  if (!u || !password.value) {
    err.value = 'Vui lòng nhập đầy đủ tên đăng nhập và mật khẩu.';
    return;
  }
  submitting.value = true;
  try {
    await auth.login(u, password.value);
    router.replace('/timeoff');
  } catch (e) {
    err.value = e?.message || 'Thông tin đăng nhập chưa chính xác hoặc phiên bị từ chối.';
  } finally {
    submitting.value = false;
  }
}
</script>

<style scoped>
.login-wrap {
  min-height: 100vh;
  display: grid;
  grid-template-columns: minmax(0, 1.15fr) minmax(0, 0.85fr);
  background: var(--bg);
}

.login-stage {
  position: relative;
  background: linear-gradient(160deg, #090d16 0%, #0b1628 55%, #0c2b48 100%);
  color: #f8fafc;
  overflow: hidden;
  display: flex;
}
.stage-grid {
  position: absolute;
  inset: 0;
  background-image:
    linear-gradient(to right, rgba(148, 163, 184, 0.06) 1px, transparent 1px),
    linear-gradient(to bottom, rgba(148, 163, 184, 0.06) 1px, transparent 1px);
  background-size: 36px 36px;
  mask-image: radial-gradient(circle at 30% 35%, rgba(0, 0, 0, 0.9), transparent 80%);
  pointer-events: none;
}
.stage-inner {
  position: relative;
  z-index: 1;
  width: 100%;
  padding: 44px 52px;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  gap: 32px;
}

.brand-lockup {
  display: flex;
  align-items: center;
  gap: 14px;
}
.brand-mark {
  width: 44px;
  height: 44px;
  border-radius: 12px;
  background: #0369a1;
  border: 1px solid rgba(255, 255, 255, 0.16);
  display: grid;
  place-items: center;
  color: #ffffff;
  box-shadow: 0 8px 24px rgba(3, 105, 161, 0.35);
}
.brand-name {
  font-size: 16px;
  font-weight: 700;
  letter-spacing: -0.01em;
}
.brand-org {
  font-size: 12.5px;
  color: #94a3b8;
  margin-top: 2px;
}

.hero-block {
  max-width: 520px;
}
.hero-tag {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 5px 11px;
  border-radius: var(--r-pill);
  background: rgba(56, 189, 248, 0.12);
  border: 1px solid rgba(56, 189, 248, 0.28);
  color: #bae6fd;
  font-size: 12px;
  font-weight: 600;
  margin-bottom: 18px;
}
.hero-block h1 {
  font-size: 32px;
  font-weight: 800;
  line-height: 1.22;
  letter-spacing: -0.025em;
  color: #ffffff;
}
.hero-block p {
  margin: 14px 0 0;
  font-size: 15px;
  line-height: 1.6;
  color: #cbd5e1;
}

.pillar-list {
  display: flex;
  flex-direction: column;
  gap: 12px;
  margin-top: 28px;
}
.pillar {
  display: flex;
  align-items: flex-start;
  gap: 12px;
  padding: 12px 14px;
  border-radius: var(--r);
  background: rgba(255, 255, 255, 0.04);
  border: 1px solid rgba(255, 255, 255, 0.08);
}
.pillar-ic {
  width: 32px;
  height: 32px;
  border-radius: var(--r-sm);
  background: rgba(56, 189, 248, 0.14);
  color: #38bdf8;
  display: grid;
  place-items: center;
  flex-shrink: 0;
}
.pillar strong {
  display: block;
  font-size: 13.5px;
  font-weight: 600;
  color: #f8fafc;
}
.pillar span {
  display: block;
  font-size: 12.5px;
  color: #94a3b8;
  margin-top: 2px;
}

.stage-foot {
  display: flex;
  align-items: center;
  gap: 10px;
  font-size: 12px;
  color: #94a3b8;
  flex-wrap: wrap;
}
.stage-foot code {
  color: #e2e8f0;
  font-family: var(--mono);
}
.stage-foot .dot {
  width: 4px;
  height: 4px;
  border-radius: 50%;
  background: #475569;
}

/* Right Panel */
.login-panel {
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  padding: 24px 32px;
  background: var(--bg);
}
.panel-top {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 12px;
}
.mobile-brand {
  display: none;
  align-items: center;
  gap: 10px;
  margin-right: auto;
}
.mobile-logo {
  width: 36px;
  height: 36px;
  border-radius: 10px;
  background: #0369a1;
  color: #ffffff;
  display: grid;
  place-items: center;
}
.mobile-brand b {
  display: block;
  font-size: 14px;
  color: var(--ink);
}
.mobile-brand small {
  display: block;
  font-size: 11px;
  color: var(--ink-faint);
}

.theme-btn {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  height: 36px;
  padding: 0 12px;
  border-radius: var(--r-sm);
  border: 1px solid var(--border);
  background: var(--surface);
  color: var(--ink-soft);
  font-size: 12.5px;
  font-weight: 600;
  transition: border-color var(--t-fast), color var(--t-fast), background var(--t-fast);
}
.theme-btn:hover {
  border-color: var(--border-strong);
  color: var(--ink);
  background: var(--surface-3);
}

.form-center {
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px 0;
}
.login-card {
  width: 100%;
  max-width: 400px;
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 14px;
  box-shadow: var(--sh-2);
  padding: 28px;
}
.card-head h2 {
  font-size: 21px;
  font-weight: 700;
  color: var(--ink);
}
.card-head p {
  margin: 6px 0 22px;
  font-size: 13.5px;
  color: var(--ink-soft);
}

.pw-wrap {
  position: relative;
}
.pw-toggle {
  position: absolute;
  right: 6px;
  top: 50%;
  transform: translateY(-50%);
  width: 32px;
  height: 32px;
  border-radius: 6px;
  border: 0;
  background: transparent;
  color: var(--ink-faint);
  display: grid;
  place-items: center;
  z-index: 2;
}
.pw-toggle:hover {
  color: var(--ink);
  background: var(--surface-3);
}

.login-err {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 10px 12px;
  margin-bottom: 12px;
  border-radius: var(--r-sm);
  border: 1px solid var(--danger-border);
  background: var(--danger-soft);
  color: var(--danger);
  font-size: 13px;
  font-weight: 500;
}

.card-foot {
  margin-top: 18px;
  padding-top: 16px;
  border-top: 1px solid var(--border);
  display: flex;
  justify-content: center;
}
.alt-link {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 12.5px;
  font-weight: 600;
  color: var(--ink-soft);
  transition: color var(--t-fast);
}
.alt-link:hover {
  color: var(--accent-strong);
}

.panel-bottom {
  text-align: center;
  font-size: 12px;
  color: var(--ink-faint);
}

@media (max-width: 960px) {
  .login-wrap {
    grid-template-columns: 1fr;
  }
  .login-stage {
    display: none;
  }
  .mobile-brand {
    display: flex;
  }
}

@media (max-width: 480px) {
  .login-panel {
    padding: 16px;
  }
  .login-card {
    padding: 22px 18px;
  }
  .theme-btn {
    min-height: 44px;
  }
}
</style>
