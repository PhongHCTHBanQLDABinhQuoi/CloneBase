// PHẢI là import đầu tiên: gỡ mã đặt lại mật khẩu khỏi địa chỉ trước khi router được tạo
// (App.vue kéo theo router qua LoginView).
import { captureResetToken } from './utils/resetToken';
import { createApp } from 'vue';
import { createPinia } from 'pinia';
import App from './App.vue';
import router from './router';
import { useThemeStore } from './stores/theme';
import './styles/tokens.css';
import './styles/base.css';

const app = createApp(App);
const pinia = createPinia();

app.use(pinia);
app.use(router);

useThemeStore(pinia).init();

app.mount('#app');

// Cài như ứng dụng: chỉ đăng ký ở bản build, trong ngữ cảnh an toàn (https hoặc localhost).
if (import.meta.env.PROD && window.isSecureContext && 'serviceWorker' in navigator) {
  navigator.serviceWorker.register('/ui/sw.js', { scope: '/ui/' }).catch(() => {});
}

// Liên kết đặt lại mật khẩu mở ngay trong thẻ đang dùng (chỉ đổi phần sau dấu #).
window.addEventListener('hashchange', () => {
  if (captureResetToken()) router.push('/reset-password');
});
