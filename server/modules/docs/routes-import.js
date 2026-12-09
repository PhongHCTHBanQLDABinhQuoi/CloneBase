'use strict';
/**
 * NHẬP VĂN BẢN HÀNG LOẠT TỪ EXCEL (chuyển đổi dữ liệu cũ): văn bản đến (sổ đến) và văn bản đi đã phát hành.
 *  - Tải mẫu .xlsx → điền → tải lên → XEM TRƯỚC (kiểm dữ liệu, kiểm trùng số trong CSDL và trong tệp) → ghi.
 *  - Văn bản đến: số đến để trống → cấp tiếp theo; có số → kiểm trùng (năm, số đến). Mặc định trạng thái "Lưu".
 *  - Văn bản đi: số lấy từ phần đầu ký hiệu (VD 12/QĐ-BQLDA → 12); kiểm trùng ký hiệu trong năm và số trong dãy số.
 *  - Văn bản mật nhập được nhưng KHÔNG kèm tệp; không phát sự kiện (dữ liệu cũ).
 */
const fs = require('fs');
const crypto = require('crypto');
const C = require('./constants');
const { ah, validate, badRequest, forbidden, notFound, now, today, unaccent } = require('../../core/http');
const { buildXlsx, readXlsx, excelSerialToYmd } = require('../../lib/xlsx');

const MAX_ROWS = 3000;
const norm = (s) => unaccent(String(s ?? '')).replace(/[^a-z0-9]+/g, ' ').trim();
const COLS = {
  in: [
    ['number', 'Số đến', ['so den']], ['received_date', 'Ngày đến', ['ngay den']], ['symbol', 'Số, ký hiệu', ['so ky hieu', 'so va ky hieu', 'ky hieu']],
    ['doc_date', 'Ngày văn bản', ['ngay van ban', 'ngay thang van ban']], ['issuer', 'Cơ quan ban hành', ['co quan ban hanh', 'tac gia', 'noi gui', 'co quan gui']],
    ['type', 'Loại văn bản', ['loai van ban', 'ten loai', 'loai']], ['summary', 'Trích yếu', ['trich yeu', 'trich yeu noi dung', 'noi dung']],
    ['urgency', 'Độ khẩn', ['do khan']], ['secrecy', 'Độ mật', ['do mat']], ['pages', 'Số trang', ['so trang']], ['due_date', 'Hạn xử lý', ['han xu ly', 'han giai quyet']],
    ['state', 'Tình trạng', ['tinh trang', 'trang thai']], ['note', 'Ghi chú', ['ghi chu']],
  ],
  out: [
    ['symbol', 'Số, ký hiệu', ['so ky hieu', 'so va ky hieu', 'ky hieu']], ['issued_date', 'Ngày ban hành', ['ngay ban hanh', 'ngay van ban', 'ngay thang van ban']],
    ['type', 'Loại văn bản', ['loai van ban', 'ten loai', 'loai']], ['summary', 'Trích yếu', ['trich yeu', 'trich yeu noi dung', 'noi dung']],
    ['dept', 'Phòng soạn thảo', ['phong soan thao', 'don vi soan thao', 'don vi']], ['signer', 'Người ký', ['nguoi ky']],
    ['recipients', 'Nơi nhận', ['noi nhan', 'noi nhan van ban']], ['copies', 'Số bản', ['so ban', 'so luong ban']],
    ['urgency', 'Độ khẩn', ['do khan']], ['secrecy', 'Độ mật', ['do mat']], ['note', 'Ghi chú', ['ghi chu']],
  ],
};
const IN_STATE = { 'luu': 'archived', 'de biet': 'archived', 'da xu ly': 'done', 'hoan thanh': 'done', 'cho xu ly': 'registered', 'dang xu ly': 'registered', 'da vao so': 'registered' };

function parseDate(v) {
  if (v === null || v === undefined || v === '') return null;
  const s = String(v).trim();
  if (/^\d+(\.\d+)?$/.test(s) && Number(s) > 20000 && Number(s) < 80000) return excelSerialToYmd(Number(s));
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s);
  if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(s);
  if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  return 'invalid';
}
function validYmd(s) {
  if (!s || s === 'invalid' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d;
}
function matchEnum(map, v, def) {
  if (v === null || v === undefined || String(v).trim() === '') return def;
  const n = norm(v);
  for (const [k, label] of Object.entries(map)) if (norm(label) === n || k === String(v).trim()) return k;
  return undefined;
}
function matchType(v, scopeIn) {
  if (!String(v || '').trim()) return scopeIn ? 'CV' : undefined;
  const n = norm(v);
  const t = C.TYPES.find((x) => norm(x.name) === n || norm(x.code) === n || (x.abbr && norm(x.abbr) === n));
  if (!t || (!scopeIn && t.scope !== 'all')) return undefined;
  return t.code;
}

function buildImportRoutes(r, ctx, svc) {
  const { db, rbac, audit, files } = ctx;
  const P = C.PERM;
  const canKind = (u, kind) => (kind === 'in' ? rbac.can(u, P.inManage) : rbac.can(u, P.outIssue));

  r.get('/import/template.xlsx', (req, res) => {
    const kind = req.query.kind === 'out' ? 'out' : 'in';
    const cols = COLS[kind].map(([key, label]) => ({ label, key, width: ['summary', 'recipients', 'issuer'].includes(key) ? 50 : 18 }));
    const sample = kind === 'in'
      ? [{ number: '', received_date: `${today().slice(0, 4)}-01-05`, symbol: '125/UBND-VP', doc_date: `${today().slice(0, 4)}-01-03`, issuer: 'Ủy ban nhân dân phường Bình Quới', type: 'Công văn', summary: 'V/v triển khai kế hoạch năm', urgency: 'Thường', secrecy: 'Thường', pages: 2, due_date: '', state: 'Lưu', note: 'Dòng mẫu — xóa trước khi nhập' }]
      : [{ symbol: '01/QĐ-BQLDA-HCTH', issued_date: `${today().slice(0, 4)}-01-05`, type: 'Quyết định', summary: 'Về việc ban hành quy chế …', dept: 'HCTH', signer: '', recipients: '- Như Điều 3;\n- Lưu: VT.', copies: 5, urgency: 'Thường', secrecy: 'Thường', note: 'Dòng mẫu — xóa trước khi nhập' }];
    const guide = [
      { a: 'Mỗi dòng một văn bản; giữ nguyên dòng tiêu đề. Ngày ghi dạng dd/mm/yyyy hoặc kiểu ngày của Excel.' },
      { a: kind === 'in' ? 'Số đến để trống: hệ thống cấp tiếp theo trong năm của ngày đến. Có số đến: kiểm trùng với sổ.' : 'Số lấy từ phần đầu của ký hiệu (VD 12/QĐ-BQLDA → số 12). Ký hiệu không được trùng trong năm.' },
      { a: `Loại văn bản: ${C.TYPES.filter((t) => kind === 'in' || t.scope === 'all').map((t) => t.name).join(', ')}.` },
      { a: `Độ khẩn: ${Object.values(C.URGENCY).join(', ')}. Độ mật: ${Object.values(C.SECRECY).join(', ')}.` },
      kind === 'in' ? { a: 'Tình trạng: Lưu (mặc định), Đã xử lý, Chờ xử lý.' } : { a: 'Phòng soạn thảo: mã phòng (VD HCTH) hoặc tên phòng. Người ký: họ tên đầy đủ (không bắt buộc).' },
    ];
    const buf = buildXlsx([{ name: kind === 'in' ? 'Van ban den' : 'Van ban di', columns: cols, rows: sample }, { name: 'Huong dan', columns: [{ label: 'Hướng dẫn', key: 'a', width: 120 }], rows: guide }]);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(`mau-nhap-van-ban-${kind === 'in' ? 'den' : 'di'}.xlsx`)}`);
    res.end(buf);
  });

  function readRows(user, fileId) {
    const f = db.get('SELECT * FROM files WHERE id = ? AND deleted_at IS NULL', fileId);
    if (!f || f.uploaded_by !== user.id || f.entity) throw notFound('Không tìm thấy tệp Excel đã tải lên');
    if (!/\.xlsx$/i.test(f.original_name)) throw badRequest('Chỉ nhận tệp Excel .xlsx');
    let sheets;
    try { sheets = readXlsx(fs.readFileSync(files.absPath(f))); } catch (e) { throw badRequest('Không đọc được tệp Excel (.xlsx)'); }
    const sheet = sheets.find((s) => s.rows.length > 1) || sheets[0];
    if (!sheet || sheet.rows.length < 2) throw badRequest('Tệp không có dữ liệu (cần dòng tiêu đề và ít nhất một dòng văn bản)');
    return { f, sheet };
  }
  function mapHeader(kind, header) {
    const idx = {};
    header.forEach((h, i) => {
      const n = norm(h);
      for (const [key, label, alias] of COLS[kind]) if (idx[key] === undefined && (n === norm(label) || alias.includes(n))) idx[key] = i;
    });
    return idx;
  }
  const deptByText = (v) => {
    const s = String(v || '').trim();
    if (!s) return null;
    const n = norm(s);
    const all = db.all('SELECT id, code, name FROM departments WHERE deleted_at IS NULL');
    const d = all.find((x) => x.code && norm(x.code) === n) || all.find((x) => norm(x.name) === n) || all.find((x) => norm(x.name).includes(n));
    return d ? d.id : undefined;
  };
  const userByName = (v) => {
    const s = String(v || '').trim();
    if (!s) return null;
    const u = db.all('SELECT id, full_name FROM users WHERE deleted_at IS NULL').find((x) => norm(x.full_name) === norm(s));
    return u ? u.id : undefined;
  };

  /** Phân tích & kiểm từng dòng → [{ row, data, errors, warnings, duplicate }]. */
  function analyse(kind, sheet) {
    const idx = mapHeader(kind, sheet.rows[0]);
    const need = kind === 'in' ? ['received_date', 'issuer', 'summary'] : ['symbol', 'issued_date', 'summary'];
    const miss = need.filter((k) => idx[k] === undefined);
    if (miss.length) throw badRequest(`Thiếu cột bắt buộc: ${miss.map((k) => COLS[kind].find((c) => c[0] === k)[1]).join(', ')}`);
    const body = sheet.rows.slice(1).filter((row) => row.some((c) => String(c ?? '').trim() !== ''));
    if (body.length > MAX_ROWS) throw badRequest(`Tối đa ${MAX_ROWS} dòng mỗi lần nhập`);
    const get = (row, k) => (idx[k] === undefined ? '' : row[idx[k]]);
    const seenKey = new Map();
    const td = today();
    const nextIn = new Map();
    return body.map((row, i) => {
      const errors = []; const warnings = []; let duplicate = false;
      const str = (k, max) => { const v = String(get(row, k) ?? '').trim(); return v ? v.slice(0, max) : null; };
      const data = {};
      data.summary = str('summary', 3000);
      if (!data.summary) errors.push('Thiếu trích yếu');
      data.urgency = matchEnum(C.URGENCY, get(row, 'urgency'), 'normal');
      if (data.urgency === undefined) { errors.push('Độ khẩn không hợp lệ'); data.urgency = 'normal'; }
      data.secrecy = matchEnum(C.SECRECY, get(row, 'secrecy'), 'normal');
      if (data.secrecy === undefined) { errors.push('Độ mật không hợp lệ'); data.secrecy = 'normal'; }
      data.type_code = matchType(get(row, 'type'), kind === 'in');
      if (!data.type_code) { if (kind === 'in') { warnings.push('Không nhận ra loại văn bản — ghi là Văn bản khác'); data.type_code = 'KHAC'; } else errors.push('Loại văn bản không hợp lệ'); }
      data.note = str('note', 3000);
      if (kind === 'in') {
        data.received_date = parseDate(get(row, 'received_date'));
        if (!validYmd(data.received_date)) errors.push('Ngày đến không hợp lệ');
        else if (data.received_date > td) errors.push('Ngày đến sau ngày hôm nay');
        data.doc_date = parseDate(get(row, 'doc_date'));
        if (data.doc_date && !validYmd(data.doc_date)) { errors.push('Ngày văn bản không hợp lệ'); data.doc_date = null; }
        if (data.doc_date && data.received_date && validYmd(data.received_date) && data.doc_date > data.received_date) warnings.push('Ngày văn bản sau ngày đến');
        data.due_date = parseDate(get(row, 'due_date'));
        if (data.due_date && !validYmd(data.due_date)) { errors.push('Hạn xử lý không hợp lệ'); data.due_date = null; }
        data.symbol = str('symbol', 120);
        data.issuer = str('issuer', 300);
        if (!data.issuer) errors.push('Thiếu cơ quan ban hành');
        const pg = String(get(row, 'pages') ?? '').trim();
        data.pages = pg ? Number(pg) : null;
        if (pg && (!Number.isInteger(data.pages) || data.pages < 0)) { errors.push('Số trang không hợp lệ'); data.pages = null; }
        const st = norm(get(row, 'state'));
        data.status = st ? IN_STATE[st] : 'archived';
        if (!data.status) { warnings.push('Không nhận ra tình trạng — ghi là Lưu'); data.status = 'archived'; }
        const year = validYmd(data.received_date) ? Number(data.received_date.slice(0, 4)) : null;
        data.year = year;
        const nRaw = String(get(row, 'number') ?? '').trim();
        if (nRaw) {
          const n = Number(nRaw.split('/')[0]);
          if (!Number.isInteger(n) || n < 1) errors.push('Số đến không hợp lệ');
          else {
            data.number = n;
            if (year && db.get('SELECT 1 FROM doc_incoming WHERE year = ? AND number = ?', year, n)) { duplicate = true; errors.push(`Trùng số đến ${n}/${year} đã có trong sổ`); }
            const k = `n:${year}:${n}`;
            if (seenKey.has(k)) { duplicate = true; errors.push(`Trùng số đến với dòng ${seenKey.get(k)} trong tệp`); } else seenKey.set(k, i + 2);
          }
        } else if (year) {
          if (!nextIn.has(year)) nextIn.set(year, svc.nextInNumber(year));
          data.number = null; data.auto_number = nextIn.get(year); nextIn.set(year, nextIn.get(year) + 1);
        }
        if (data.symbol && data.issuer) {
          const ex = db.get(`SELECT number, year FROM doc_incoming WHERE deleted_at IS NULL AND symbol = ? AND issuer = ? AND COALESCE(doc_date, '') = ?`, data.symbol, data.issuer, data.doc_date || '');
          if (ex) { duplicate = true; warnings.push(`Có thể trùng văn bản đến số ${ex.number}/${ex.year} (cùng số ký hiệu, cơ quan, ngày)`); }
          const k = `s:${norm(data.symbol)}:${norm(data.issuer)}:${data.doc_date || ''}`;
          if (seenKey.has(k)) { duplicate = true; warnings.push(`Trùng văn bản ở dòng ${seenKey.get(k)} trong tệp`); } else seenKey.set(k, i + 2);
        }
      } else {
        data.symbol = str('symbol', 120);
        if (!data.symbol) errors.push('Thiếu số, ký hiệu');
        data.issued_date = parseDate(get(row, 'issued_date'));
        if (!validYmd(data.issued_date)) errors.push('Ngày ban hành không hợp lệ');
        else if (data.issued_date > td) errors.push('Ngày ban hành sau ngày hôm nay');
        const m = /^(\d{1,6})\s*\//.exec(data.symbol || '');
        if (data.symbol && !m) errors.push('Ký hiệu phải bắt đầu bằng số (VD 12/QĐ-BQLDA)');
        data.number = m ? Number(m[1]) : null;
        data.year = validYmd(data.issued_date) ? Number(data.issued_date.slice(0, 4)) : null;
        data.series = data.type_code ? svc.seriesFor({ type_code: data.type_code, secrecy: data.secrecy }) : 'CHUNG';
        const dv = get(row, 'dept');
        data.dept_id = deptByText(dv);
        if (data.dept_id === undefined) { warnings.push(`Không tìm thấy phòng “${dv}” — để trống`); data.dept_id = null; }
        const sv = get(row, 'signer');
        data.signer_id = userByName(sv);
        if (data.signer_id === undefined) { warnings.push(`Không tìm thấy người ký “${sv}” — ghi vào ghi chú`); data.signer_id = null; data.note = [data.note, `Người ký: ${sv}`].filter(Boolean).join('; '); }
        data.recipients = str('recipients', 5000);
        const cp = String(get(row, 'copies') ?? '').trim();
        data.copies = cp ? Number(cp) : null;
        if (cp && (!Number.isInteger(data.copies) || data.copies < 1)) { errors.push('Số bản không hợp lệ'); data.copies = null; }
        if (data.year && data.symbol) {
          if (db.get('SELECT 1 FROM doc_outgoing WHERE year = ? AND symbol = ?', data.year, data.symbol) || svc.symbolUsedInternal(data.year, data.symbol)) { duplicate = true; errors.push(`Trùng ký hiệu ${data.symbol} năm ${data.year} đã có`); }
          else if (data.number && db.get('SELECT 1 FROM doc_outgoing WHERE year = ? AND series = ? AND number = ?', data.year, data.series, data.number)) { duplicate = true; errors.push(`Số ${data.number} năm ${data.year} đã cấp cho văn bản khác (cùng dãy số)`); }
          const k = `o:${data.year}:${norm(data.symbol)}`; const k2 = `on:${data.year}:${data.series}:${data.number}`;
          if (seenKey.has(k)) { duplicate = true; errors.push(`Trùng ký hiệu với dòng ${seenKey.get(k)} trong tệp`); } else seenKey.set(k, i + 2);
          if (data.number && seenKey.has(k2) && seenKey.get(k2) !== i + 2) { duplicate = true; errors.push(`Trùng số với dòng ${seenKey.get(k2)} trong tệp`); } else if (data.number) seenKey.set(k2, i + 2);
        }
      }
      return { row: i + 2, data, errors, warnings, duplicate };
    });
  }

  r.post('/import/preview', ah(async (req, res) => {
    const b = validate(req.body, { kind: { type: 'enum', values: ['in', 'out'], required: true }, file_id: { type: 'int', required: true, label: 'Tệp Excel' } });
    if (!canKind(req.user, b.kind)) throw forbidden(b.kind === 'in' ? 'Chỉ văn thư vào sổ văn bản đến được nhập' : 'Chỉ văn thư cấp số văn bản đi được nhập');
    const { sheet } = readRows(req.user, b.file_id);
    const rows = analyse(b.kind, sheet);
    res.json({
      sheet: sheet.name, total: rows.length, ok: rows.filter((x) => !x.errors.length).length, errors: rows.filter((x) => x.errors.length).length,
      duplicates: rows.filter((x) => x.duplicate).length, rows,
    });
  }));
  r.post('/import/commit', ah(async (req, res) => {
    const b = validate(req.body, { kind: { type: 'enum', values: ['in', 'out'], required: true }, file_id: { type: 'int', required: true, label: 'Tệp Excel' }, skip_warnings: { type: 'bool' } });
    if (!canKind(req.user, b.kind)) throw forbidden('Bạn không có quyền nhập văn bản');
    const { f, sheet } = readRows(req.user, b.file_id);
    const rows = analyse(b.kind, sheet);
    const batch = `${now().slice(0, 10)}-${crypto.randomBytes(3).toString('hex')}`;
    const t = now();
    let created = 0; let skipped = 0;
    const createdIds = [];
    db.tx(() => {
      for (const x of rows) {
        if (x.errors.length || (x.duplicate && b.skip_warnings !== false)) { skipped++; continue; }
        const d = x.data;
        if (b.kind === 'in') {
          const number = d.number || svc.nextInNumber(d.year);
          if (db.get('SELECT 1 FROM doc_incoming WHERE year = ? AND number = ?', d.year, number)) { skipped++; continue; }
          const id = db.insert('doc_incoming', {
            year: d.year, number, received_date: d.received_date, symbol: d.symbol, doc_date: d.doc_date, issuer: d.issuer, type_code: d.type_code,
            summary: d.summary, urgency: d.urgency, secrecy: d.secrecy, pages: d.pages, channel: null, due_date: d.due_date, note: d.note,
            status: d.status, archived_note: d.status === 'archived' ? 'Nhập từ dữ liệu cũ (Excel)' : null, completed_at: d.status === 'done' ? t : null,
            result: d.status === 'done' ? 'Đã xử lý (dữ liệu chuyển đổi)' : null, import_batch: batch, created_by: req.user.id, created_at: t, updated_at: t,
          });
          svc.refreshSearchIn(id);
          svc.hist('in', id, req.user.id, 'import', `nhập từ Excel (lô ${batch}, dòng ${x.row}) — số đến ${number}/${d.year}`);
          createdIds.push(id);
        } else {
          const id = db.insert('doc_outgoing', {
            type_code: d.type_code, summary: d.summary, dept_id: d.dept_id, drafter_id: req.user.id, signer_id: d.signer_id, sign_mode: 'gd',
            recipients: d.recipients, copies: d.copies, urgency: d.urgency, secrecy: d.secrecy, note: d.note, status: 'issued',
            year: d.year, series: d.series, number: d.number, symbol: d.symbol, issued_date: d.issued_date, numbered_by: req.user.id, numbered_at: t,
            issued_at: t, issued_by: req.user.id, import_batch: batch, created_by: req.user.id, created_at: t, updated_at: t,
          });
          db.run(`INSERT INTO doc_number_seq (year, series, last_number, updated_at) VALUES (?, ?, ?, ?)
                  ON CONFLICT(year, series) DO UPDATE SET last_number = MAX(last_number, excluded.last_number), updated_at = excluded.updated_at`, d.year, d.series, d.number, t);
          svc.refreshSearchOut(id);
          svc.hist('out', id, req.user.id, 'import', `nhập từ Excel (lô ${batch}, dòng ${x.row}) — ${d.symbol}`);
          createdIds.push(id);
        }
        created++;
      }
      db.run('UPDATE files SET deleted_at = ? WHERE id = ?', t, f.id);
    });
    audit.log(req, b.kind === 'in' ? 'doc_incoming.import' : 'doc_outgoing.import', b.kind === 'in' ? 'doc_incoming' : 'doc_outgoing', null,
      `Nhập ${created} văn bản ${b.kind === 'in' ? 'đến' : 'đi'} từ Excel (lô ${batch}), bỏ qua ${skipped} dòng`, { batch, file: f.original_name });
    res.json({ ok: true, created, skipped, batch, ids: createdIds.slice(0, 50) });
  }));
}

module.exports = { buildImportRoutes };
