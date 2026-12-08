// Giao diện bảo mật tài khoản dùng chung: bật/tắt xác thực hai lớp, mã dự phòng, phiên đăng nhập, lịch sử đăng nhập.
// Dùng ở trang Thông tin cá nhân (pages.js) và màn hình bắt buộc bật xác thực hai lớp (app.js).
import { api } from './api.js';
import { store } from './store.js';
import { html, $, on, icon, modal, formModal, toast, toastError, fmtDateTime, relTime, badge, empty, pager, confirmDialog, copyText } from './ui.js';

export const LOGIN_METHODS = { password: 'Mật khẩu', totp: 'Mật khẩu và mã xác thực', backup_code: 'Mật khẩu và mã dự phòng' };

/** Tải nội dung chữ thành tệp .txt (không cần máy chủ). */
function saveText(filename, text) {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url; a.download = filename; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

/** Hộp thoại hiện mã dự phòng (chỉ hiện một lần). Trả Promise khi người dùng đóng. */
export function showBackupCodes(codes, { title = 'Mã dự phòng', intro } = {}) {
  const who = (store.me && store.me.username) || 'tai-khoan';
  const text = `Mã dự phòng xác thực hai lớp, tài khoản ${who}\nMỗi mã chỉ dùng được một lần.\n\n${codes.join('\n')}\n`;
  return new Promise((resolve) => {
    const m = modal({
      title, size: 'sm',
      body: html`<p>${intro || 'Lưu các mã dưới đây ở nơi an toàn (in ra giấy hoặc lưu trong trình quản lý mật khẩu). Khi không dùng được điện thoại, nhập một mã thay cho mã 6 số. Mỗi mã chỉ dùng được một lần.'}</p>
        <ol class="backup-codes">${codes.map((c) => html`<li><code>${c}</code></li>`)}</ol>
        <div class="row wrap"><button class="btn sm" data-copy>${icon('copy', 'sm')} Sao chép</button><button class="btn sm" data-save>${icon('download', 'sm')} Tải tệp văn bản</button></div>
        <p class="small muted mt">Các mã này sẽ không hiển thị lại. Tạo bộ mã mới sẽ làm bộ mã cũ hết hiệu lực.</p>`,
      footer: html`<button class="btn primary" data-close>Tôi đã lưu các mã này</button>`,
      onClose: () => resolve(),
    });
    on(m.el, 'click', '[data-copy]', () => copyText(codes.join('\n')));
    on(m.el, 'click', '[data-save]', () => saveText(`ma-du-phong-${who}.txt`, text));
  });
}

/**
 * Quy trình bật xác thực hai lớp: tạo khóa, hiện mã QR + khóa dạng chữ, xác nhận mã 6 số, hiện mã dự phòng.
 * Trả Promise<boolean>: true khi đã bật xong.
 */
export async function setupTwoFactor({ forced = false } = {}) {
  let data;
  try { data = await api.post('/me/2fa/setup'); } catch (e) { toastError(e); return false; }
  const codes = await new Promise((resolve) => {
    let result = null;
    const m = modal({
      title: 'Bật xác thực hai lớp',
      body: html`${forced ? html`<p class="notice">Vai trò của bạn được yêu cầu dùng xác thực hai lớp. Hoàn tất các bước dưới đây để tiếp tục làm việc.</p>` : ''}
        <ol class="twofa-steps">
          <li><b>Cài ứng dụng xác thực</b> trên điện thoại, ví dụ Google Authenticator hoặc Microsoft Authenticator (miễn phí trên CH Play, App Store).</li>
          <li><b>Thêm tài khoản bằng mã QR.</b> Trong ứng dụng, chọn thêm tài khoản rồi quét mã dưới đây. Không quét được thì chọn nhập khóa thủ công.
            <div class="twofa-qr"><img src="${data.qr}" alt="Mã QR thiết lập xác thực hai lớp" width="200" height="200">
              <div><div class="small muted">Tài khoản</div><div class="bold">${data.issuer}: ${data.account}</div>
                <div class="small muted mt">Khóa thiết lập (loại theo thời gian, 6 chữ số)</div><code class="twofa-key">${data.secret_display}</code>
                <div class="mt"><button class="btn xs" type="button" data-copy>${icon('copy', 'sm')} Sao chép khóa</button></div></div></div></li>
          <li><b>Nhập mã 6 số</b> ứng dụng đang hiển thị để xác nhận.
            <div class="field mt"><label class="lbl" for="twofa-code">Mã xác nhận</label>
              <input id="twofa-code" class="otp-input" inputmode="numeric" autocomplete="one-time-code" maxlength="7" placeholder="000000" data-code></div></li>
        </ol>
        <div class="text-danger small" data-err role="alert"></div>`,
      footer: html`<button class="btn" type="button" data-close>${forced ? 'Để sau' : 'Hủy'}</button><button class="btn primary" type="button" data-confirm>${icon('check', 'sm')} Xác nhận và bật</button>`,
      onClose: () => resolve(result),
    });
    const input = $('[data-code]', m.el);
    const btn = $('[data-confirm]', m.el);
    on(m.el, 'click', '[data-copy]', () => copyText(data.secret));
    const submit = async () => {
      const code = input.value.replace(/\s/g, '');
      if (!/^\d{6}$/.test(code)) { $('[data-err]', m.el).textContent = 'Nhập đủ 6 chữ số'; input.focus(); return; }
      btn.disabled = true;
      try {
        const r = await api.post('/me/2fa/enable', { code });
        result = r.backup_codes; m.close();
      } catch (e) { $('[data-err]', m.el).textContent = e.message; btn.disabled = false; input.select(); }
    };
    btn.addEventListener('click', submit);
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); submit(); } });
    setTimeout(() => input.focus(), 50);
  });
  if (!codes) return false;
  if (store.me) store.me.twofa_enabled = true;
  toast('Đã bật xác thực hai lớp', 'success');
  await showBackupCodes(codes, { title: 'Lưu mã dự phòng' });
  return true;
}

/** Hỏi mật khẩu + mã hiện tại rồi gọi API (tắt 2FA, tạo lại mã dự phòng). */
function confirmWithCode({ title, submitText, intro, danger }) {
  return formModal({
    title, size: 'sm', submitText, intro,
    fields: [
      { name: 'password', label: 'Mật khẩu hiện tại', type: 'password', required: true, full: true, autocomplete: 'current-password' },
      { name: 'code', label: 'Mã 6 số trong ứng dụng hoặc một mã dự phòng', required: true, full: true, autocomplete: 'one-time-code' },
    ],
    onSubmit: async (v) => (danger ? danger(v) : v),
  });
}
export async function disableTwoFactor() {
  const r = await confirmWithCode({
    title: 'Tắt xác thực hai lớp', submitText: 'Tắt xác thực hai lớp',
    intro: html`<p class="small">Sau khi tắt, đăng nhập chỉ cần mật khẩu. Các mã dự phòng hiện có sẽ hết hiệu lực.</p>`,
    danger: (v) => api.post('/me/2fa/disable', v),
  });
  if (!r) return false;
  if (store.me) store.me.twofa_enabled = false;
  toast('Đã tắt xác thực hai lớp', 'success');
  return true;
}
export async function regenerateBackupCodes() {
  const r = await confirmWithCode({
    title: 'Tạo bộ mã dự phòng mới', submitText: 'Tạo mã mới',
    intro: html`<p class="small">Bộ mã cũ sẽ hết hiệu lực ngay khi tạo bộ mã mới.</p>`,
    danger: (v) => api.post('/me/2fa/backup-codes', v),
  });
  if (!r || !r.backup_codes) return false;
  await showBackupCodes(r.backup_codes, { title: 'Mã dự phòng mới' });
  return true;
}

/** Danh sách phiên đăng nhập của chính mình, cho phép đăng xuất từng thiết bị hoặc mọi thiết bị khác. */
export async function mountMySessions(host) {
  async function load() {
    let rows = [];
    try { rows = await api.get('/me/sessions'); } catch (e) { host.innerHTML = String(html`<div class="muted small">${e.message}</div>`); return; }
    const others = rows.filter((s) => !s.current).length;
    host.innerHTML = String(html`<div class="row mb"><div class="small muted">Các thiết bị đang đăng nhập bằng tài khoản của bạn. Thấy thiết bị lạ, hãy đăng xuất thiết bị đó và đổi mật khẩu.</div>
        ${others ? html`<button class="btn sm ml-auto" data-revoke-others>${icon('log-out', 'sm')} Đăng xuất các thiết bị khác</button>` : ''}</div>
      <div class="device-list">${rows.map((s) => html`<div class="device">
        <span class="device-icon">${icon(/iPhone|iPad|Android/.test(s.browser) ? 'smartphone' : 'monitor')}</span>
        <div class="grow"><div class="bold">${s.browser}${s.current ? html` ${badge('Thiết bị này', 'green')}` : ''}</div>
          <div class="small muted">IP ${s.ip || 'không rõ'}, đăng nhập ${fmtDateTime(s.created_at)}, hoạt động ${relTime(s.last_seen_at)}${s.remember ? ', có ghi nhớ đăng nhập' : ''}</div></div>
        ${s.current ? '' : html`<button class="btn xs" data-revoke="${s.id}">Đăng xuất</button>`}</div>`)}</div>`);
  }
  on(host, 'click', '[data-revoke]', async (e, t) => {
    try { await api.del(`/me/sessions/${t.dataset.revoke}`); toast('Đã đăng xuất thiết bị', 'success'); await load(); } catch (err) { toastError(err); }
  });
  on(host, 'click', '[data-revoke-others]', async () => {
    if (!(await confirmDialog('Đăng xuất tài khoản khỏi mọi thiết bị khác? Thiết bị đang dùng vẫn giữ đăng nhập.', { okText: 'Đăng xuất' }))) return;
    try { const r = await api.post('/me/sessions/revoke-others'); toast(`Đã đăng xuất ${r.revoked} thiết bị`, 'success'); await load(); } catch (err) { toastError(err); }
  });
  await load();
  return { reload: load };
}

/** Lịch sử đăng nhập của chính mình (có phân trang). */
export async function mountMyLoginHistory(host) {
  let page = 1;
  async function load() {
    let data;
    try { data = await api.get('/me/login-history', { page, size: 15 }); } catch (e) { host.innerHTML = String(html`<div class="muted small">${e.message}</div>`); return; }
    host.innerHTML = String(data.items.length ? html`<div class="table-wrap"><table class="table"><thead><tr><th>Thời gian</th><th>Kết quả</th><th>Phương thức</th><th>IP</th><th>Trình duyệt</th></tr></thead>
      <tbody>${data.items.map((h) => html`<tr><td class="nowrap small">${fmtDateTime(h.created_at)}</td>
        <td>${h.success ? badge('Thành công', 'green') : badge('Thất bại', 'red')}${h.reason ? html`<div class="small muted">${h.reason}</div>` : ''}</td>
        <td class="small">${LOGIN_METHODS[h.method] || h.method || ''}</td><td class="small">${h.ip || ''}</td><td class="small">${h.browser || ''}</td></tr>`)}</tbody></table></div>
      ${pager({ page, size: 15, total: data.total })}` : empty('Chưa có lần đăng nhập nào được ghi nhận', 'clock'));
  }
  on(host, 'click', '[data-page]', (e, t) => { page = Math.max(1, Number(t.dataset.page) || 1); load(); });
  await load();
  return { reload: load };
}

/** Hộp thoại đổi mật khẩu (dùng ở menu tài khoản và trang Thông tin cá nhân). */
export async function changePasswordDialog() {
  return formModal({
    title: 'Đổi mật khẩu', size: 'sm', submitText: 'Đổi mật khẩu',
    fields: [
      { name: 'old_password', label: 'Mật khẩu hiện tại', type: 'password', required: true, full: true, autocomplete: 'current-password' },
      { name: 'new_password', label: 'Mật khẩu mới', type: 'password', required: true, full: true, help: 'Tối thiểu 8 ký tự, gồm chữ và số', autocomplete: 'new-password' },
      { name: 'confirm', label: 'Nhập lại mật khẩu mới', type: 'password', required: true, full: true, validate: (v, all) => (v !== all.new_password ? 'Không khớp' : ''), autocomplete: 'new-password' },
    ],
    onSubmit: async (v) => { await api.post('/auth/change-password', v); toast('Đã đổi mật khẩu. Các thiết bị khác đã được đăng xuất.', 'success'); },
  });
}
