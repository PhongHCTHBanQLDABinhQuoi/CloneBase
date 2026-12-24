'use strict';
/**
 * BIỂU MẪU CÔNG KHAI của Bảng dữ liệu (không cần đăng nhập) — mount tại /api/public/tables:
 *   GET  /forms/:token   cấu hình biểu mẫu (chỉ các trường được chọn, không trả dữ liệu bảng)
 *   POST /forms/:token   gửi phản hồi (multipart) → tạo bản ghi, báo người quản lý bảng
 * Bảo vệ: toàn hệ thống mặc định TẮT (settings 'tables.public_forms_enabled'); mã đường dẫn bí mật 32 ký tự;
 * header X-Requested-With (chống CSRF, do lõi kiểm); giới hạn tần suất theo IP và theo biểu mẫu (ctx.auth.limiter);
 * ô bẫy chống bot + chữ ký thời điểm mở biểu mẫu (gửi quá nhanh, quá lâu bị từ chối); giới hạn kích thước trường/tệp;
 * tệp ≤ 5 MB, chỉ nhận đuôi trong danh sách cho phép, chặn đuôi nguy hiểm và tệp chạy được (kiểm nội dung thật).
 * Chỉ nên bật khi máy chủ chạy HTTPS (dữ liệu người dân gửi qua Internet).
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const multer = require('multer');
const { ah, badRequest, notFound, HttpError, now } = require('../../core/http');
const { sniffImage } = require('../../core/security');

const MAX_FILE = 5 * 1024 * 1024;
const MAX_FILES_TOTAL = 5;
const ALLOWED_EXT = new Set(['.pdf', '.jpg', '.jpeg', '.png', '.webp', '.gif', '.heic', '.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx',
  '.odt', '.ods', '.txt', '.csv', '.zip', '.rar', '.7z', '.dwg', '.dxf']);
const BLOCKED_EXT = new Set(['.exe', '.bat', '.cmd', '.com', '.scr', '.ps1', '.psm1', '.vbs', '.vbe', '.js', '.jse', '.mjs', '.wsf', '.wsh', '.msi', '.msp',
  '.msix', '.appx', '.dll', '.cpl', '.hta', '.jar', '.lnk', '.reg', '.sh', '.php', '.phtml', '.asp', '.aspx', '.jsp', '.html', '.htm', '.xhtml', '.svg',
  '.svgz', '.xml', '.mht', '.mhtml', '.pif', '.scf', '.url', '.iso', '.img', '.vhd', '.apk', '.chm', '.inf', '.sys', '.docm', '.xlsm', '.pptm',
  '.dotm', '.xlam', '.py', '.pl', '.rb', '.gadget']);
const MAGIC_BAD = [Buffer.from('MZ'), Buffer.from([0x7f, 0x45, 0x4c, 0x46]), Buffer.from('#!'), Buffer.from('<?php')];
const ACCEPT = [...ALLOWED_EXT].join(',');

function buildPublicRoutes(r, ctx, S) {
  const { db, settings, auth, notify, audit, config } = ctx;
  const enabled = () => settings.get('tables.public_forms_enabled', false) === true;
  const notFoundForm = () => notFound('Biểu mẫu không tồn tại hoặc đã ngừng nhận phản hồi');
  const tooMany = () => new HttpError(429, 'Bạn đã gửi quá nhiều lần. Vui lòng thử lại sau ít phút.');
  const secret = () => {
    let s = settings.get('tables.form_secret', null);
    if (!s) { s = crypto.randomBytes(32).toString('hex'); settings.set('tables.form_secret', s); }
    return s;
  };
  const sign = (token, ts) => crypto.createHmac('sha256', secret()).update(`${token}.${ts}`).digest('base64url').slice(0, 32);
  const ipOf = (req) => String(req.ip || (req.socket && req.socket.remoteAddress) || 'unknown').slice(0, 64);

  function loadForm(token) {
    if (!enabled()) throw notFoundForm();
    const tk = String(token || '');
    if (!/^[A-Za-z0-9_-]{20,64}$/.test(tk)) throw notFoundForm();
    const f = db.get('SELECT * FROM tbl_forms WHERE token = ? AND deleted_at IS NULL', tk);
    if (!f || !f.enabled) throw notFoundForm();
    const t = S.getTable(f.table_id);
    if (!t) throw notFoundForm();
    const cols = S.columnsOf(t.id);
    const fields = (S.parseJson(f.fields, []) || []).map((x) => ({ ...x, col: cols.find((c) => c.id === Number(x.col_id)) }))
      .filter((x) => x.col && S.PUBLIC_FORM_TYPES.has(x.col.type));
    if (!fields.length) throw notFoundForm();
    return { f, t, cols, fields };
  }

  r.get('/forms/:token', ah(async (req, res) => {
    if (!auth.limiter.hit(`tables.form.get:${ipOf(req)}`, 120, 10 * 60 * 1000)) throw tooMany();
    const { f, fields } = loadForm(req.params.token);
    const ts = Date.now();
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      name: f.name, intro: f.intro || '', org_name: settings.get('org.name', 'Ban Quản lý dự án đầu tư xây dựng phường Bình Quới'),
      fields: fields.map((x) => ({
        name: `f${x.col.id}`, label: x.label || x.col.name, type: x.col.type, required: !!(x.required || x.col.required), help: x.help || x.col.description || '',
        choices: x.col.type === 'select' || x.col.type === 'multiselect' ? (x.col.options.choices || []).map((c) => c.label) : undefined,
        with_time: x.col.type === 'date' ? !!x.col.options.with_time : undefined,
        decimals: x.col.type === 'number' || x.col.type === 'currency' ? (x.col.options.decimals ?? 0) : undefined,
        max_files: x.col.type === 'file' ? Math.min(MAX_FILES_TOTAL, x.col.options.max_files || 3) : undefined,
        maxlength: x.col.type === 'text' ? S.LIMITS.text : (x.col.type === 'longtext' ? 5000 : undefined),
      })),
      ts, sig: sign(f.token, ts), max_file_mb: MAX_FILE / 1024 / 1024, accept: ACCEPT,
    });
  }));

  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: MAX_FILE, files: MAX_FILES_TOTAL, fields: 150, fieldSize: 30 * 1024, parts: 160, fieldNameSize: 40, headerPairs: 200 },
  }).any();
  const uploadMw = (req, res, next) => upload(req, res, (err) => {
    if (!err) return next();
    if (err.code === 'LIMIT_FILE_SIZE') return next(new HttpError(413, `Mỗi tệp tối đa ${MAX_FILE / 1024 / 1024} MB`));
    if (err.code === 'LIMIT_FILE_COUNT') return next(badRequest(`Tối đa ${MAX_FILES_TOTAL} tệp mỗi lần gửi`));
    if (err.code === 'LIMIT_FIELD_VALUE') return next(badRequest('Nội dung một trường quá dài'));
    if (err.code && String(err.code).startsWith('LIMIT_')) return next(badRequest('Dữ liệu gửi lên vượt giới hạn cho phép'));
    return next(badRequest('Dữ liệu gửi lên không hợp lệ'));
  });

  function checkFile(file) {
    let name = file.originalname || 'tep';
    try { name = Buffer.from(name, 'latin1').toString('utf8'); } catch (_) { /* giữ nguyên */ }
    name = name.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '_').trim().slice(0, 200) || 'tep';
    const ext = path.extname(name).toLowerCase();
    if (!ext || BLOCKED_EXT.has(ext) || !ALLOWED_EXT.has(ext)) throw badRequest(`Không nhận tệp có đuôi ${ext || '(không có đuôi)'}. Chấp nhận: ${[...ALLOWED_EXT].join(', ')}`);
    // Tên kép kiểu "a.exe.pdf" vẫn bị chặn nếu phần giữa là đuôi nguy hiểm
    const inner = name.toLowerCase().split('.').slice(1, -1).map((x) => `.${x}`);
    if (inner.some((x) => BLOCKED_EXT.has(x))) throw badRequest('Tên tệp chứa đuôi không được phép');
    const head = file.buffer.subarray(0, 64);
    if (MAGIC_BAD.some((m) => head.subarray(0, m.length).equals(m))) throw badRequest('Tệp có nội dung chương trình chạy được, không được phép tải lên');
    const lowerHead = head.toString('latin1').toLowerCase().trimStart();
    if (/^(<html|<!doctype|<script|<svg)/.test(lowerHead)) throw badRequest('Tệp có nội dung trang web, không được phép tải lên');
    if (['.jpg', '.jpeg', '.png', '.webp'].includes(ext)) {
      const k = sniffImage(file.buffer);
      if (!k) throw badRequest(`Tệp ${name} không phải ảnh hợp lệ`);
    }
    if (ext === '.pdf' && !file.buffer.subarray(0, 1024).toString('latin1').includes('%PDF')) throw badRequest(`Tệp ${name} không phải PDF hợp lệ`);
    return { name, ext };
  }
  function storeFile(file, name, rid) {
    const d = new Date();
    const dir = path.join(config.uploadDir, String(d.getFullYear()), String(d.getMonth() + 1).padStart(2, '0'));
    fs.mkdirSync(dir, { recursive: true });
    const stored = path.join(dir, `${Date.now()}-${crypto.randomBytes(8).toString('hex')}`);
    fs.writeFileSync(stored, file.buffer);
    const rel = path.relative(config.uploadDir, stored).split(path.sep).join('/');
    const sha = crypto.createHash('sha256').update(file.buffer).digest('hex');
    const mime = /^[\w.+-]+\/[\w.+-]+$/.test(file.mimetype || '') ? file.mimetype : 'application/octet-stream';
    return db.run(`INSERT INTO files (original_name, stored_path, mime, size, sha256, uploaded_by, entity, entity_id, created_at)
                   VALUES (?, ?, ?, ?, ?, NULL, 'tables_record', ?, ?)`, name, rel, mime, file.size, sha, rid, now()).id;
  }

  // Kiểm tra rẻ TRƯỚC khi nhận tệp: đang bật, mã hợp lệ, chưa vượt tần suất
  const precheck = (req, res, next) => {
    try {
      if (!enabled() || !/^[A-Za-z0-9_-]{20,64}$/.test(String(req.params.token || ''))) throw notFoundForm();
      const perIp = Math.max(1, Number(settings.get('tables.public_rate_ip', 5)) || 5);
      if (auth.limiter.count(`tables.form.post:${ipOf(req)}`, 10 * 60 * 1000) >= perIp) throw tooMany();
      const len = Number(req.headers['content-length'] || 0);
      if (len > MAX_FILE * MAX_FILES_TOTAL + 1024 * 1024) throw new HttpError(413, 'Dữ liệu gửi lên quá lớn');
      next();
    } catch (e) { next(e); }
  };
  r.post('/forms/:token', precheck, uploadMw, ah(async (req, res) => {
    const ip = ipOf(req);
    const perIp = Math.max(1, Number(settings.get('tables.public_rate_ip', 5)) || 5);
    if (!auth.limiter.hit(`tables.form.post:${ip}`, perIp, 10 * 60 * 1000)) throw tooMany();
    const { f, t, cols, fields } = loadForm(req.params.token);
    const body = req.body || {};
    // Ô bẫy chống bot: người thật không nhìn thấy ô này
    const thanks = f.thanks || 'Cảm ơn bạn đã gửi thông tin. Ban Quản lý dự án sẽ xem xét và phản hồi theo quy định.';
    if (String(body.website || '').trim() || String(body.fax_number || '').trim()) {
      audit.log({ user: null, ip }, 'tables.form.spam', 'tables_form', f.id, `Chặn phản hồi nghi tự động (ô bẫy) biểu mẫu công khai #${f.id}`);
      return res.json({ ok: true, thanks });
    }
    const ts = Number(body._ts);
    const sig = String(body._sig || '');
    const age = Date.now() - ts;
    const expect = Number.isFinite(ts) ? sign(f.token, ts) : '';
    if (!Number.isFinite(ts) || sig.length !== expect.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expect))) {
      throw badRequest('Phiên biểu mẫu không hợp lệ. Vui lòng tải lại trang rồi gửi lại.');
    }
    if (age < 2500) throw badRequest('Bạn gửi quá nhanh. Vui lòng kiểm tra lại thông tin rồi gửi lại.');
    if (age > 6 * 3600 * 1000) throw badRequest('Biểu mẫu đã mở quá lâu. Vui lòng tải lại trang rồi gửi lại.');
    const perDay = Math.max(10, Number(settings.get('tables.public_rate_form_day', 500)) || 500);
    if (!auth.limiter.hit(`tables.form.total:${f.id}`, perDay, 24 * 3600 * 1000)) throw new HttpError(429, 'Biểu mẫu đã nhận đủ số phản hồi trong ngày. Vui lòng gửi lại vào ngày mai.');

    // Dữ liệu: chỉ nhận các trường của biểu mẫu
    const input = {};
    const pendingFiles = new Map(); // colId → [{file, name}]
    const files = Array.isArray(req.files) ? req.files : [];
    const fieldNames = new Set(fields.map((x) => `f${x.col.id}`));
    for (const fl of files) if (!fieldNames.has(fl.fieldname)) throw badRequest('Tệp gửi lên không thuộc trường nào của biểu mẫu');
    for (const x of fields) {
      const name = `f${x.col.id}`;
      const label = x.label || x.col.name;
      if (x.col.type === 'file') {
        const list = files.filter((fl) => fl.fieldname === name);
        const max = Math.min(MAX_FILES_TOTAL, x.col.options.max_files || 3);
        if (list.length > max) throw badRequest(`"${label}": tối đa ${max} tệp`);
        const ok = list.map((fl) => ({ file: fl, ...checkFile(fl) }));
        if ((x.required || x.col.required) && !ok.length) throw badRequest(`Vui lòng đính kèm "${label}"`);
        if (ok.length) pendingFiles.set(x.col.id, ok);
        continue;
      }
      let v = body[name];
      if (Array.isArray(v) && x.col.type !== 'multiselect') v = v[0];
      if (typeof v === 'string') v = v.trim();
      if (x.col.type === 'longtext' && typeof v === 'string' && v.length > 5000) throw badRequest(`"${label}" tối đa 5.000 ký tự`);
      if ((x.required || x.col.required) && (v === undefined || v === null || v === '' || (Array.isArray(v) && !v.length))) throw badRequest(`Vui lòng nhập "${label}"`);
      if (x.col.type === 'checkbox' && (x.required) && !/^(1|true|on|có)$/i.test(String(v || ''))) throw badRequest(`Vui lòng đánh dấu "${label}"`);
      if (v !== undefined && v !== '') input[S.key(x.col.id)] = v;
    }
    const rid = db.tx(() => {
      S.assertCapacity(t.id);
      const { data } = S.prepare(null, t, cols, input, { lenient: false, skipRequired: new Set(fields.filter((x) => x.col.type === 'file').map((x) => x.col.id)) });
      const id = S.insertRecord(null, t, cols, data, { source: 'form', formId: f.id, note: `Gửi qua biểu mẫu công khai “${f.name}”` });
      if (pendingFiles.size) {
        const d2 = { ...data };
        for (const [cid, list] of pendingFiles) d2[S.key(cid)] = list.map((x) => storeFile(x.file, x.name, id));
        const idx = S.indexOf(cols, d2);
        db.run('UPDATE tbl_records SET data = ?, sdata = ?, search_text = ? WHERE id = ?', JSON.stringify(d2), JSON.stringify(idx.sdata), idx.search_text, id);
      }
      db.run('UPDATE tbl_forms SET submissions = submissions + 1, last_submit_at = ? WHERE id = ?', now(), f.id);
      return id;
    });
    audit.log({ user: null, ip }, 'tables.form.submit', 'tables_record', rid, `Nhận phản hồi biểu mẫu công khai #${f.id} (bản ghi #${rid} của bảng #${t.id})`);
    // Báo người quản lý bảng: gộp — mỗi người chỉ giữ một thông báo chưa đọc cho mỗi biểu mẫu
    try {
      const pending = new Set(db.all(`SELECT user_id FROM notifications WHERE type = 'tables.form' AND entity = 'tables_form' AND entity_id = ? AND is_read = 0`, f.id).map((x) => x.user_id));
      const to = S.managerIds(t).filter((id) => !pending.has(id));
      if (to.length) {
        notify.send(to, {
          type: 'tables.form', title: `Biểu mẫu “${f.name}” có phản hồi mới`, body: `Bảng dữ liệu: ${t.name}. Mở bảng để xem các phản hồi mới.`,
          link: `/tables/${t.id}?record=${rid}`, entity: 'tables_form', entityId: f.id,
        });
      }
    } catch (e) { console.error('[tables] thông báo biểu mẫu:', e.message); }
    const rec = S.getRecordRow(t.id, rid);
    ctx.events.emit('tables.record.created', { id: rid, type: 'tables.record', table_id: t.id, table_name: t.name, title: rec.label || '', actor_id: null, source: 'form', form_id: f.id });
    const d = new Date();
    res.json({ ok: true, thanks, code: `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}-${rid}` });
  }));
}

module.exports = { buildPublicRoutes, ALLOWED_EXT, BLOCKED_EXT };
