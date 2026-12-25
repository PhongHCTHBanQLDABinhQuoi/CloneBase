import { onBeforeUnmount, onMounted, ref } from 'vue';
import { driveApi } from '@/api/drive';

/**
 * Khóa mềm khi sửa (POST lock/unlock). `held` = đang giữ khóa; gia hạn mỗi 60 giây khi tab đang hiển thị.
 * `onLeave(keepalive)` chạy khi rời trình soạn (đổi trang hoặc đóng tab) để lưu nốt / mở khóa.
 */
export function useSoftLock(id, { onLost, onLeave, isDirty }) {
  const held = ref(false);
  let gone = false;
  let timer = null;

  async function acquire() {
    const r = await driveApi.lock(id);
    if (gone) {
      driveApi.unlock(id).catch(() => {});
      return false;
    }
    held.value = true;
    return r;
  }

  function onPageHide() {
    if (held.value) onLeave(true);
  }
  function onBeforeUnload(e) {
    if (isDirty()) {
      e.preventDefault();
      e.returnValue = '';
    }
  }

  onMounted(() => {
    window.addEventListener('pagehide', onPageHide);
    window.addEventListener('beforeunload', onBeforeUnload);
    timer = setInterval(async () => {
      if (!held.value || document.visibilityState !== 'visible') return;
      try {
        await driveApi.lock(id);
      } catch (e) {
        // Chỉ mất khóa khi máy chủ từ chối; lỗi mạng thì thử lại nhịp sau
        if (e.status === 409 || e.status === 403) {
          held.value = false;
          onLost(e);
        }
      }
    }, 60000);
  });

  onBeforeUnmount(() => {
    gone = true;
    clearInterval(timer);
    window.removeEventListener('pagehide', onPageHide);
    window.removeEventListener('beforeunload', onBeforeUnload);
    if (held.value) onLeave(false);
  });

  return { held, acquire };
}

/** Gửi yêu cầu khi tab đang đóng (trình duyệt giới hạn thân keepalive ~64 KB). */
export function sendKeepalive(method, url, body) {
  fetch(url, {
    method,
    keepalive: true,
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'qtdh' },
    body: JSON.stringify(body || {})
  }).catch(() => {});
}
