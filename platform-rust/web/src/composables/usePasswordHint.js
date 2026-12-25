import { onMounted, ref } from 'vue';
import { api } from '@/api/client';

/** Gợi ý yêu cầu mật khẩu theo cấu hình của máy chủ; không tải được thì dùng mức tối thiểu. */
export function usePasswordHint() {
  const hint = ref('Tối thiểu 8 ký tự, có cả chữ và số.');
  onMounted(async () => {
    try { hint.value = (await api.get('/api/auth/password-policy')).hint || hint.value; } catch { /* giữ mặc định */ }
  });
  return hint;
}
