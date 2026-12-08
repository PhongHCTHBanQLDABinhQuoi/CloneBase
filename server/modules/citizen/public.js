'use strict';
/**
 * Tra cứu tình trạng giải quyết đơn cho công dân (không cần đăng nhập) — gắn tại /api/public/citizen:
 *   GET  /            trang tra cứu (HTML, không có mã nội tuyến; CSP script-src 'self')
 *   GET  /tra-cuu.js  mã trang tra cứu
 *   POST /lookup      { code } → chỉ trạng thái và các mốc ngày; KHÔNG trả nội dung đơn, họ tên, địa chỉ
 * Bật/tắt tại Cấu hình của module (mặc định TẮT). Giới hạn tần suất theo địa chỉ IP và toàn hệ thống.
 */
const C = require('./constants');

const PUBLIC_STATUS = {
  new: 'Đã tiếp nhận, đang xem xét, phân loại',
  processing: 'Đã thụ lý, đang giải quyết',
  suspended: 'Tạm đình chỉ giải quyết',
  resolved: 'Đã giải quyết',
  not_accepted: 'Không thụ lý giải quyết (đã thông báo bằng văn bản)',
  guided: 'Đã hướng dẫn người gửi đơn đến cơ quan có thẩm quyền',
  forwarded: 'Đã chuyển đơn đến cơ quan có thẩm quyền',
  returned: 'Đã trả lại đơn',
  filed: 'Đã kết thúc xử lý (lưu đơn)',
  withdrawn: 'Người gửi đơn đã rút đơn',
  terminated: 'Đình chỉ giải quyết',
};

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function pageHtml(ctx, enabled) {
  const org = ctx.settings.get('org.name', 'Ban Quản lý dự án đầu tư xây dựng phường Bình Quới');
  const phone = ctx.settings.get('org.phone', '');
  return `<!DOCTYPE html>
<html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Tra cứu tình trạng giải quyết đơn – ${esc(org)}</title>
<link rel="stylesheet" href="/css/app.css"><link rel="stylesheet" href="/css/m-citizen.css">
<script type="module" src="/api/public/citizen/tra-cuu.js"></script></head>
<body class="ct-public"><main class="ct-public-box card">
<div class="ct-public-head"><img src="/img/logo-ban-80.webp" alt="" width="48" height="48"><div><div class="small muted">${esc(ctx.settings.get('org.parent', 'Ủy ban nhân dân phường Bình Quới'))}</div><h1>${esc(org)}</h1></div></div>
<h2>Tra cứu tình trạng giải quyết đơn</h2>
${enabled ? `<p class="muted">Nhập mã tra cứu được ghi trên giấy biên nhận hoặc thông báo thụ lý (dạng XXXXX-XXXXX). Kết quả chỉ gồm tình trạng và các mốc thời gian, không hiển thị nội dung đơn.</p>
<form id="ct-lookup" autocomplete="off" novalidate><label class="lbl" for="ct-code">Mã tra cứu</label>
<div class="row"><input id="ct-code" name="code" maxlength="16" placeholder="VD: ABCDE-23456" required><button class="btn primary" type="submit">Tra cứu</button></div></form>
<div id="ct-result" class="mt" aria-live="polite"></div>`
    : '<p>Chức năng tra cứu tình trạng giải quyết đơn trực tuyến hiện chưa được mở. Đề nghị liên hệ trực tiếp Ban để được hướng dẫn.</p>'}
<p class="small muted mt">Liên hệ: ${esc(ctx.settings.get('org.address', ''))}${phone ? `, điện thoại ${esc(phone)}` : ''}.</p>
</main></body></html>`;
}

const PAGE_JS = `// Trang tra cứu tình trạng giải quyết đơn (công khai)
const f = document.getElementById('ct-lookup');
const out = document.getElementById('ct-result');
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const vn = (s) => (s ? s.slice(8, 10) + '/' + s.slice(5, 7) + '/' + s.slice(0, 4) : '');
if (f) f.addEventListener('submit', async (e) => {
  e.preventDefault();
  const code = f.code.value.trim();
  if (!code) { out.innerHTML = '<div class="ct-msg warn">Vui lòng nhập mã tra cứu.</div>'; return; }
  out.innerHTML = '<div class="muted">Đang tra cứu…</div>';
  try {
    const res = await fetch('/api/public/citizen/lookup', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'qtdh' }, body: JSON.stringify({ code }) });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) { out.innerHTML = '<div class="ct-msg warn">' + esc(d.error || 'Không tra cứu được') + '</div>'; return; }
    out.innerHTML = '<div class="ct-msg"><div class="small muted">Tình trạng</div><div class="ct-status">' + esc(d.status) + '</div>'
      + (d.due_date ? '<div class="small">Hạn giải quyết dự kiến: <b>' + vn(d.due_date) + '</b></div>' : '') + '</div>'
      + '<ol class="ct-steps">' + d.steps.map((s) => '<li><span class="d">' + vn(s.date) + '</span> ' + esc(s.label) + '</li>').join('') + '</ol>';
  } catch (err) { out.innerHTML = '<div class="ct-msg warn">Không kết nối được máy chủ. Vui lòng thử lại.</div>'; }
});
`;

function publicRoutes(r, ctx) {
  const svc = () => ctx.citizenService;
  r.get('/', (req, res) => {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.send(pageHtml(ctx, !!svc().cfg().public_lookup));
  });
  r.get('/tra-cuu.js', (req, res) => {
    res.setHeader('Content-Type', 'text/javascript; charset=utf-8');
    res.send(PAGE_JS);
  });
  r.post('/lookup', (req, res) => {
    const s = svc();
    const cfg = s.cfg();
    if (!cfg.public_lookup) return res.status(404).json({ error: 'Chức năng tra cứu chưa được mở' });
    const limit = Math.max(1, Number(cfg.lookup_limit) || 10);
    const windowMs = Math.max(1, Number(cfg.lookup_window_min) || 15) * 60000;
    const lim = ctx.auth.limiter;
    if (!lim.hit(`citizen.lookup:ip:${req.ip}`, limit, windowMs) || !lim.hit('citizen.lookup:all', limit * 50, windowMs)) {
      return res.status(429).json({ error: `Bạn tra cứu quá nhiều lần. Vui lòng thử lại sau ${Math.round(windowMs / 60000)} phút.` });
    }
    const code = s.normLookup(req.body && req.body.code);
    const p = code ? ctx.db.get('SELECT * FROM ct_petitions WHERE lookup_code = ? AND deleted_at IS NULL', code) : null;
    if (!p) return res.status(404).json({ error: 'Không tìm thấy hồ sơ với mã tra cứu này. Đề nghị kiểm tra lại mã.' });
    const steps = [{ date: p.received_date, label: 'Ban tiếp nhận đơn' }];
    if (p.accepted_date) steps.push({ date: p.accepted_date, label: 'Thụ lý giải quyết' });
    for (const x of ctx.db.all(`SELECT action, created_at FROM ct_history WHERE entity = 'petition' AND entity_id = ? AND action IN ('extend','suspend','resume') ORDER BY id`, p.id)) {
      steps.push({ date: x.created_at.slice(0, 10), label: { extend: 'Gia hạn thời hạn giải quyết', suspend: 'Tạm đình chỉ giải quyết', resume: 'Tiếp tục giải quyết' }[x.action] });
    }
    if (p.closed_at) steps.push({ date: p.closed_at.slice(0, 10), label: PUBLIC_STATUS[p.status] || 'Kết thúc xử lý' });
    const sent = ctx.db.get(`SELECT MAX(delivered_date) AS d FROM ct_deliveries WHERE petition_id = ? AND deleted_at IS NULL AND status = 'done'`, p.id);
    if (sent && sent.d) steps.push({ date: sent.d, label: 'Đã gửi văn bản đến người gửi đơn' });
    steps.sort((a, b) => String(a.date).localeCompare(String(b.date)));
    res.json({
      status: PUBLIC_STATUS[p.status] || C.STATUS[p.status] || '', received_date: p.received_date,
      due_date: C.OPEN_STATUS.includes(p.status) && p.status !== 'suspended' ? s.currentDue(p) : null, steps,
    });
  });
}

module.exports = { publicRoutes, PUBLIC_STATUS };
