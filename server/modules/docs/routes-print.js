'use strict';
/**
 * MẪU IN WORD (.docx) theo loại: Phiếu giải quyết văn bản đến, Phiếu trình ký văn bản đi, Sổ đăng ký văn bản đến / đi / nội bộ.
 * Dùng renderDocx (server/lib/docx-template.js); mẫu mặc định tạo bằng mã (templates.js), văn thư tải mẫu riêng thay thế được.
 * Bản in HTML trên giao diện vẫn giữ nguyên.
 */
const fs = require('fs');
const C = require('./constants');
const { ah, validate, badRequest, forbidden, notFound, toInt, now, today } = require('../../core/http');
const diaDanh = require('../../lib/dia-danh');
const { renderDocx, listPlaceholders } = require('../../lib/docx-template');
const { TEMPLATES } = require('./templates');
const { fmtD } = require('./routes-incoming');

const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const pad = (n) => String(n).padStart(2, '0');
/** “ngày 08 tháng 12 năm 2026” — ngày < 10 và tháng 1, 2 ghi thêm số 0 (Phụ lục I NĐ 30/2020/NĐ-CP). */
function ngayThangNam(ymd) {
  const s = String(ymd || today()).slice(0, 10);
  const [y, m, d] = s.split('-').map(Number);
  return `ngày ${pad(d)} tháng ${m <= 2 ? pad(m) : m} năm ${y}`;
}

function buildPrintRoutes(r, ctx, svc) {
  const { db, audit, files, settings, rbac } = ctx;
  const P = C.PERM;
  const org = () => ({
    co_quan_chu_quan: String(settings.get('org.parent', 'Ủy ban nhân dân phường Bình Quới') || '').toUpperCase(),
    co_quan: String(settings.get('org.name', 'Ban Quản lý dự án đầu tư xây dựng phường Bình Quới') || '').toUpperCase(),
    dia_danh: diaDanh(settings, settings.get('docs.place_name', '')),
  });
  const tplKey = (req) => {
    const k = String(req.params.tpl || '');
    if (!TEMPLATES[k]) throw notFound('Mẫu in không tồn tại');
    return k;
  };
  const customTpl = (k) => db.get(`SELECT t.*, f.original_name FROM doc_templates t LEFT JOIN files f ON f.id = t.file_id
                                    WHERE t.tpl = ? AND t.deleted_at IS NULL ORDER BY t.id DESC LIMIT 1`, k);
  function templateBuf(k) {
    const c = customTpl(k);
    if (c) {
      const f = db.get('SELECT * FROM files WHERE id = ? AND deleted_at IS NULL', c.file_id);
      if (f) { try { return fs.readFileSync(files.absPath(f)); } catch (_) { /* dùng mẫu mặc định */ } }
    }
    return TEMPLATES[k].build();
  }
  const send = (res, buf, name) => {
    res.setHeader('Content-Type', DOCX);
    res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(name)}`);
    res.setHeader('Cache-Control', 'no-store');
    res.end(buf);
  };
  const render = (k, data) => {
    try { return renderDocx(templateBuf(k), data); } catch (e) { throw badRequest(`Không điền được mẫu in: ${e.message}`); }
  };

  // ------------------------------------------------------------ Quản lý mẫu
  r.get('/print/templates', (req, res) => {
    res.json(Object.entries(TEMPLATES).map(([k, t]) => {
      const c = customTpl(k);
      return { key: k, name: t.name, scope: t.scope, vars: t.vars, custom: c ? { id: c.id, name: c.name || c.original_name, created_at: c.created_at, placeholders: JSON.parse(c.placeholders || '[]') } : null };
    }));
  });
  r.get('/print/templates/:tpl/default.docx', (req, res) => {
    const k = tplKey(req);
    send(res, TEMPLATES[k].build(), `mau-${k}-mac-dinh.docx`);
  });
  r.get('/print/templates/:tpl/current.docx', (req, res) => {
    const k = tplKey(req);
    send(res, templateBuf(k), `mau-${k}.docx`);
  });
  r.post('/print/templates/:tpl', ah(async (req, res) => {
    const k = tplKey(req);
    if (!svc.canSetup(req.user)) throw forbidden('Chỉ văn thư hoặc quản trị được thay mẫu in');
    const { file_id: fileId } = validate(req.body, { file_id: { type: 'int', required: true, label: 'Tệp mẫu' } });
    const f = db.get('SELECT * FROM files WHERE id = ? AND deleted_at IS NULL', fileId);
    if (!f || f.uploaded_by !== req.user.id || f.entity) throw badRequest('Tệp mẫu không hợp lệ (tải tệp .docx lên trước)');
    if (!/\.docx$/i.test(f.original_name)) throw badRequest('Mẫu in phải là tệp Word .docx');
    let ph;
    try { ph = listPlaceholders(fs.readFileSync(files.absPath(f))); renderDocx(fs.readFileSync(files.absPath(f)), {}); } catch (e) { throw badRequest(`Tệp không phải mẫu Word hợp lệ: ${e.message}`); }
    if (!ph.length) throw badRequest('Mẫu chưa có biến nào dạng {{ten_bien}} — tải mẫu mặc định để xem tên biến');
    const t = now();
    const id = db.tx(() => {
      db.run('UPDATE doc_templates SET deleted_at = ? WHERE tpl = ? AND deleted_at IS NULL', t, k);
      const nid = db.insert('doc_templates', { tpl: k, name: f.original_name, file_id: f.id, placeholders: JSON.stringify(ph), created_by: req.user.id, created_at: t });
      db.run(`UPDATE files SET entity = 'doc_template', entity_id = ? WHERE id = ?`, nid, f.id);
      return nid;
    });
    audit.log(req, 'doc.template.set', 'doc_template', id, `Thay mẫu in: ${TEMPLATES[k].name}`, { file: f.original_name, placeholders: ph });
    res.json({ ok: true, id, placeholders: ph, unknown: ph.filter((x) => !TEMPLATES[k].vars.some((v) => v === x || v.startsWith(`${x}:`) || v.split(/[:,]\s*/).includes(x.replace(/^#/, '')))) });
  }));
  r.delete('/print/templates/:tpl', ah(async (req, res) => {
    const k = tplKey(req);
    if (!svc.canSetup(req.user)) throw forbidden('Chỉ văn thư hoặc quản trị được thay mẫu in');
    db.run('UPDATE doc_templates SET deleted_at = ? WHERE tpl = ? AND deleted_at IS NULL', now(), k);
    audit.log(req, 'doc.template.reset', 'doc_template', null, `Dùng lại mẫu in mặc định: ${TEMPLATES[k].name}`);
    res.json({ ok: true });
  }));

  // ------------------------------------------------------------ Phiếu giải quyết văn bản đến
  r.get('/incoming/:id/print.docx', (req, res) => {
    const d = svc.getIn(toInt(req.params.id));
    if (!d || !svc.canViewIn(req.user, d)) throw notFound('Không tìm thấy văn bản đến');
    const asg = svc.assigneeRows(d.id);
    const names = (role) => asg.filter((x) => x.role === role).map((x) => (x.role === 'main' && x.dept_name ? `${x.dept_name} (${x.user_name || ''})` : x.user_name || x.dept_name)).join('; ');
    const secret = svc.isSecret(d);
    const data = {
      ...org(), ngay_thang_nam: ngayThangNam((d.directed_at || d.created_at || today()).slice(0, 10)),
      loai_van_ban: (C.TYPE[d.type_code] || {}).name || 'Văn bản', so_ky_hieu: d.symbol || '…', ngay_van_ban: fmtD(d.doc_date) || '…', co_quan_ban_hanh: d.issuer,
      trich_yeu: secret ? '(văn bản mật)' : d.summary, so_den: `${d.number}/${d.year}`, ngay_den: fmtD(d.received_date),
      do_khan_mat: [d.urgency !== 'normal' ? `, ${C.URGENCY[d.urgency]}` : '', secret ? `, ${C.SECRECY[d.secrecy]}` : ''].join(''),
      y_kien_chi_dao: d.direction || '', chu_tri: names('main'), phoi_hop: names('collab'), han_xu_ly: d.directed_at ? fmtD(d.due_date) : '',
      ngay_chi_dao: d.directed_at ? fmtD(d.directed_at.slice(0, 10)) : '', lanh_dao: svc.nameOf(d.directed_by),
      y_kien_phong: d.dept_note || '', ca_nhan_giai_quyet: names('handler'), ngay_y_kien_phong: d.dept_note_at ? fmtD(d.dept_note_at.slice(0, 10)) : '',
      lanh_dao_phong: svc.nameOf(d.dept_note_by), de_xuat: d.handler_note || '', ngay_de_xuat: d.handler_note_at ? fmtD(d.handler_note_at.slice(0, 10)) : '',
      nguoi_giai_quyet: svc.nameOf(d.handler_note_by), ket_qua: d.result || '',
    };
    const buf = render('phieu_giai_quyet', data);
    audit.log(req, 'doc_incoming.print', 'doc_incoming', d.id, `In phiếu giải quyết văn bản đến số ${d.number}/${d.year} (.docx)`);
    send(res, buf, `phieu-giai-quyet-van-ban-den-${d.number}-${d.year}.docx`);
  });

  // ------------------------------------------------------------ Phiếu trình ký văn bản đi
  r.get('/outgoing/:id/print.docx', (req, res) => {
    const d = svc.getOut(toInt(req.params.id));
    if (!d || !svc.canViewOut(req.user, d)) throw notFound('Không tìm thấy văn bản đi');
    const dept = svc.dept(d.dept_id);
    // Chỉ nêu văn bản đến được trả lời khi người in được xem nó (khớp Rust `docs/print.rs`).
    const inc0 = d.reply_to_incoming_id ? svc.getIn(d.reply_to_incoming_id) : null;
    const inc = inc0 && svc.canViewIn(req.user, inc0) ? inc0 : null;
    const fileNames = db.all(`SELECT original_name FROM files WHERE entity IN ('doc_outgoing','doc_outgoing_mat') AND entity_id = ? AND deleted_at IS NULL ORDER BY id`, d.id).map((f) => f.original_name);
    const signerTitle = (id) => { const u = db.get('SELECT title FROM users WHERE id = ?', id); return u && u.title ? u.title : ''; };
    const data = {
      ...org(), ngay_thang_nam: ngayThangNam((d.submitted_at || d.created_at || today()).slice(0, 10)),
      kinh_gui: `${d.sign_mode === 'gd' ? 'Giám đốc' : d.sign_mode === 'kt' ? 'Phó Giám đốc' : 'Trưởng phòng Hành chính - Tổng hợp'} ${svc.nameOf(d.signer_id)}`.trim(),
      trich_yeu: svc.isSecret(d) ? '(văn bản mật)' : d.summary, loai_van_ban: (C.TYPE[d.type_code] || {}).name || '',
      so_ky_hieu: d.symbol || svc.makeSymbol(d, 0).replace(/^00/, '…'), don_vi_soan: dept ? dept.name : '', nguoi_soan: svc.nameOf(d.drafter_id),
      nguoi_ky_nhay: d.reviewer_id ? svc.nameOf(d.reviewer_id) : 'Không qua ký nháy', nguoi_ky: `${svc.nameOf(d.signer_id)}${signerTitle(d.signer_id) ? ` – ${signerTitle(d.signer_id)}` : ''}`,
      hinh_thuc_ky: C.SIGN_MODE[d.sign_mode] || '', do_khan: C.URGENCY[d.urgency], do_mat: C.SECRECY[d.secrecy], noi_nhan: d.recipients || '',
      so_ban: d.copies || '', tra_loi_van_ban: inc ? `Văn bản đến số ${inc.number}/${inc.year}${inc.symbol ? ` (${inc.symbol} của ${inc.issuer})` : ''}` : 'Không',
      tai_lieu_kem: fileNames.join('; ') || 'Không', noi_dung_trinh: d.note || `Kính trình ${svc.nameOf(d.signer_id)} xem xét, ký ban hành ${((C.TYPE[d.type_code] || {}).name || 'văn bản').toLowerCase()} nêu trên.`,
      y_kien_ky_nhay: d.review_note || (d.reviewed_at ? `Đã ký nháy ${fmtD(d.reviewed_at.slice(0, 10))}` : ''), y_kien_ky: d.sign_note || (d.signed_at ? `Đã ký ${fmtD(d.signed_at.slice(0, 10))}` : ''),
    };
    const buf = render('phieu_trinh', data);
    audit.log(req, 'doc_outgoing.print', 'doc_outgoing', d.id, `In phiếu trình văn bản đi #${d.id} (.docx)`);
    send(res, buf, `phieu-trinh-van-ban-di-${d.id}.docx`);
  });

  // ------------------------------------------------------------ Sổ đăng ký (.docx)
  r.get('/registers/:book/print.docx', (req, res) => {
    const book = String(req.params.book || '');
    const map = { incoming: 'so_den', outgoing: 'so_di', internal: 'so_noi_bo' };
    if (!map[book]) throw notFound('Sổ không hợp lệ');
    const u = req.user;
    if (!(rbac.can(u, P.viewAll) || rbac.can(u, P.inManage) || rbac.can(u, P.outIssue) || rbac.can(u, P.intIssue))) throw forbidden('Chỉ văn thư, lãnh đạo được in sổ đăng ký văn bản');
    if (!svc.registerRows || !svc.registerRows[book]) throw badRequest('Sổ chưa sẵn sàng');
    const y = today().slice(0, 4);
    const from = String(req.query.from || `${y}-01-01`).slice(0, 10);
    const to = String(req.query.to || today()).slice(0, 10);
    if (from > to) throw badRequest('Khoảng thời gian không hợp lệ');
    const bookId = toInt(req.query.book_id);
    const rows = svc.registerRows[book](u, from, to, bookId);
    const ib = book === 'internal' && bookId ? svc.getBook(bookId) : null;
    const ds = rows.map((x) => (book === 'incoming' ? {
      ngay_den: fmtD(x.received_date), so_den: x.number, tac_gia: x.issuer, so_ky_hieu: x.symbol || '', ngay_van_ban: fmtD(x.doc_date), trich_yeu: x.type_summary,
      noi_nhan: x.recipients, ngay_chuyen: fmtD(x.transfer_date), ky_nhan: '', ghi_chu: x.note,
    } : {
      so_ky_hieu: x.symbol, ngay_van_ban: fmtD(x.issued_date), trich_yeu: x.type_summary, nguoi_ky: x.signer, noi_nhan: x.recipients, ban_luu: x.archive,
      so_ban: x.copies, ngay_chuyen: fmtD(x.transfer_date), ky_nhan: '', ghi_chu: [book === 'internal' && !bookId ? x.book_name : '', x.note].filter(Boolean).join('; '),
    }));
    const data = {
      ...org(), ten_so: ib ? ib.name : `Năm ${from.slice(0, 4)}${to.slice(0, 4) !== from.slice(0, 4) ? `–${to.slice(0, 4)}` : ''}`,
      tu_ngay: fmtD(from), den_ngay: fmtD(to), tong_so: ds.length, ngay_in: fmtD(today()), ds,
    };
    const buf = render(map[book], data);
    audit.log(req, 'docs.register.print', 'settings', null, `In ${TEMPLATES[map[book]].name} từ ${fmtD(from)} đến ${fmtD(to)} (.docx)`);
    send(res, buf, `${map[book].replace(/_/g, '-')}-${from}-${to}.docx`);
  });
}

module.exports = { buildPrintRoutes, ngayThangNam };
