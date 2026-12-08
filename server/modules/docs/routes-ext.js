'use strict';
/**
 * API mở rộng (đợt 3): hiệu lực & liên kết văn bản, nhãn, trường tùy chỉnh, tệp văn bản mật (chỉ xem, dấu chìm).
 */
const fs = require('fs');
const C = require('./constants');
const { ah, validate, badRequest, forbidden, notFound, conflict, toInt, now, today } = require('../../core/http');
const W = require('./watermark');

const KINDS = ['in', 'out', 'internal'];
const pad = (n) => String(n).padStart(2, '0');
const stamp = (d = new Date()) => `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())} ${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;
const slug = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D')
  .replace(/[^\w.-]+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '').slice(0, 80) || 'van-ban';

function buildExtRoutes(r, ctx, svc) {
  const { db, rbac, audit, files, settings } = ctx;
  r.param('rid', (req, res, next, id) => (/^\d+$/.test(id) ? next() : next('route')));
  r.param('tid', (req, res, next, id) => (/^\d+$/.test(id) ? next() : next('route')));
  r.param('fid', (req, res, next, id) => (/^\d+$/.test(id) ? next() : next('route')));

  const kindOf = (req) => {
    const k = String(req.params.kind || '');
    if (!KINDS.includes(k)) throw notFound('Loại văn bản không hợp lệ');
    return k;
  };
  const loadDoc = (req) => {
    const kind = kindOf(req);
    const d = svc.getDoc(kind, toInt(req.params.id));
    if (!d) throw notFound('Không tìm thấy văn bản');
    if (!svc.canViewDoc(req.user, kind, d)) throw forbidden('Bạn không có quyền xem văn bản này');
    return { kind, d };
  };
  const refresh = (kind, id) => (kind === 'in' ? svc.refreshSearchIn(id) : kind === 'out' ? svc.refreshSearchOut(id) : svc.refreshSearchInt(id));
  const requireSetup = (req) => { if (!svc.canSetup(req.user)) throw forbidden('Chỉ văn thư hoặc quản trị được quản lý danh mục văn bản'); };

  // ------------------------------------------------------------ Hiệu lực & liên kết
  r.get('/links/options', (req, res) => {
    res.json(svc.linkOptions(req.user, req.query.q ? String(req.query.q).slice(0, 100) : '').map((x) => ({
      kind: x.kind, id: x.id, label: `${x.label}${x.summary ? ` – ${String(x.summary).slice(0, 90)}` : ''}`, validity: x.validity,
    })));
  });
  r.get('/links/:kind/:id', (req, res) => {
    const { kind, d } = loadDoc(req);
    res.json({
      effective_date: d.effective_date || null, expiry_date: d.expiry_date || null, validity_note: d.validity_note || null,
      validity: svc.validityOf(kind, d), relations: svc.relationsOf(req.user, kind, d.id), can_manage: svc.canManageLinks(req.user, kind, d),
      tags: svc.tagsOf(kind, d.id), custom: svc.customOf(d), fields: svc.customFields(kind, { typeCode: d.type_code }),
      can_tag: svc.canManageLinks(req.user, kind, d) || (kind === 'in' && svc.isMainOrHead(req.user, d)),
    });
  });
  r.post('/links/:kind/:id', ah(async (req, res) => {
    const { kind, d } = loadDoc(req);
    if (!svc.canManageLinks(req.user, kind, d)) throw forbidden('Bạn không được quản lý liên kết của văn bản này');
    const b = validate(req.body, {
      to_kind: { type: 'enum', values: KINDS, required: true, label: 'Loại văn bản liên kết' },
      to_id: { type: 'int', required: true, label: 'Văn bản liên kết' },
      rel_type: { type: 'enum', values: Object.keys(C.REL_TYPE), required: true, label: 'Kiểu liên kết' },
      note: { type: 'string', max: 1000 }, effective_date: { type: 'date', label: 'Ngày có hiệu lực của văn bản mới' },
    });
    const out = svc.addRelation(req.user, { kind, id: d.id }, { kind: b.to_kind, id: b.to_id }, b.rel_type, { note: b.note, effectiveDate: b.effective_date });
    audit.log(req, 'doc.relation.add', C.KIND_TABLE[kind], d.id, `Liên kết văn bản: ${C.REL_TYPE[b.rel_type]} ${b.to_kind} #${b.to_id}`, { relation: out.id, expiry: out.expiry_applied });
    res.json({ ok: true, ...out });
  }));
  r.delete('/links/:kind/:id/:rid', ah(async (req, res) => {
    const { kind, d } = loadDoc(req);
    if (!svc.canManageLinks(req.user, kind, d)) throw forbidden('Bạn không được quản lý liên kết của văn bản này');
    const rel = db.get('SELECT * FROM doc_relations WHERE id = ? AND deleted_at IS NULL', toInt(req.params.rid));
    if (!rel || !((rel.from_kind === kind && rel.from_id === d.id) || (rel.to_kind === kind && rel.to_id === d.id))) throw notFound('Không tìm thấy liên kết');
    svc.removeRelation(req.user, rel.id);
    audit.log(req, 'doc.relation.remove', C.KIND_TABLE[kind], d.id, `Gỡ liên kết văn bản #${rel.id}`);
    res.json({ ok: true });
  }));
  r.put('/links/:kind/:id/validity', ah(async (req, res) => {
    const { kind, d } = loadDoc(req);
    if (!svc.canManageLinks(req.user, kind, d)) throw forbidden('Bạn không được sửa hiệu lực của văn bản này');
    const b = validate(req.body, {
      effective_date: { type: 'date', label: 'Ngày có hiệu lực' }, expiry_date: { type: 'date', label: 'Ngày hết hiệu lực' },
      validity_note: { type: 'string', max: 500, label: 'Ghi chú hiệu lực' },
    }, { partial: true });
    const eff = b.effective_date !== undefined ? b.effective_date : d.effective_date;
    const exp = b.expiry_date !== undefined ? b.expiry_date : d.expiry_date;
    if (eff && exp && exp <= eff) throw badRequest('Ngày hết hiệu lực phải sau ngày có hiệu lực');
    const upd = { updated_at: now() };
    for (const k of ['effective_date', 'expiry_date', 'validity_note']) if (b[k] !== undefined) upd[k] = b[k] || null;
    db.tx(() => {
      db.update(C.KIND_TABLE[kind], d.id, upd);
      svc.hist(kind, d.id, req.user.id, 'validity', `cập nhật hiệu lực: ${eff ? `có hiệu lực từ ${eff.split('-').reverse().join('/')}` : 'không ghi ngày hiệu lực'}${exp ? `, hết hiệu lực từ ${exp.split('-').reverse().join('/')}` : ''}`);
    });
    audit.log(req, 'doc.validity', C.KIND_TABLE[kind], d.id, 'Cập nhật hiệu lực văn bản', upd);
    res.json({ ok: true, validity: svc.validityOf(kind, svc.getDoc(kind, d.id)) });
  }));

  // ------------------------------------------------------------ Nhãn
  r.get('/tags', (req, res) => {
    const counts = new Map(db.all('SELECT tag_id, COUNT(*) AS n FROM doc_tag_links GROUP BY tag_id').map((x) => [x.tag_id, x.n]));
    res.json(svc.tags().map((t) => ({ ...t, count: counts.get(t.id) || 0 })));
  });
  const tagSchema = { name: { type: 'string', required: true, max: 60, label: 'Tên nhãn' }, color: { type: 'enum', values: ['blue', 'green', 'orange', 'red', 'violet', 'cyan', 'gray'] }, sort_order: { type: 'int', min: 0, max: 9999 } };
  r.post('/tags', ah(async (req, res) => {
    requireSetup(req);
    const b = validate(req.body, tagSchema);
    if (db.get('SELECT 1 FROM doc_tags WHERE name = ? AND deleted_at IS NULL', b.name)) throw conflict('Nhãn đã có');
    const t = now();
    const id = db.insert('doc_tags', { name: b.name, color: b.color || 'blue', sort_order: b.sort_order || 0, created_by: req.user.id, created_at: t, updated_at: t });
    audit.log(req, 'doc.tag.create', 'doc_tag', id, `Thêm nhãn văn bản: ${b.name}`);
    res.json({ id });
  }));
  r.put('/tags/:tid', ah(async (req, res) => {
    requireSetup(req);
    const tag = db.get('SELECT * FROM doc_tags WHERE id = ? AND deleted_at IS NULL', toInt(req.params.tid));
    if (!tag) throw notFound('Không tìm thấy nhãn');
    const b = validate(req.body, tagSchema, { partial: true });
    if (b.name && db.get('SELECT 1 FROM doc_tags WHERE name = ? AND deleted_at IS NULL AND id <> ?', b.name, tag.id)) throw conflict('Nhãn đã có');
    db.update('doc_tags', tag.id, { ...b, updated_at: now() });
    audit.log(req, 'doc.tag.update', 'doc_tag', tag.id, `Sửa nhãn văn bản: ${tag.name}`, b);
    res.json({ ok: true });
  }));
  r.delete('/tags/:tid', ah(async (req, res) => {
    requireSetup(req);
    const tag = db.get('SELECT * FROM doc_tags WHERE id = ? AND deleted_at IS NULL', toInt(req.params.tid));
    if (!tag) throw notFound('Không tìm thấy nhãn');
    db.tx(() => { db.update('doc_tags', tag.id, { deleted_at: now() }); db.run('DELETE FROM doc_tag_links WHERE tag_id = ?', tag.id); });
    audit.log(req, 'doc.tag.delete', 'doc_tag', tag.id, `Xóa nhãn văn bản: ${tag.name}`);
    res.json({ ok: true });
  }));
  r.put('/tags-of/:kind/:id', ah(async (req, res) => {
    const { kind, d } = loadDoc(req);
    if (!(svc.canManageLinks(req.user, kind, d) || (kind === 'in' && svc.isMainOrHead(req.user, d)))) throw forbidden('Bạn không được gắn nhãn văn bản này');
    db.tx(() => { svc.setTags(kind, d.id, req.body && req.body.tag_ids ? req.body.tag_ids : []); refresh(kind, d.id); });
    audit.log(req, 'doc.tags', C.KIND_TABLE[kind], d.id, 'Gắn nhãn văn bản', { tags: req.body && req.body.tag_ids });
    res.json({ ok: true, tags: svc.tagsOf(kind, d.id) });
  }));

  // ------------------------------------------------------------ Trường tùy chỉnh theo loại văn bản
  r.get('/custom-fields', (req, res) => {
    const kind = KINDS.includes(req.query.kind) ? req.query.kind : null;
    const all = req.query.all === '1' && svc.canSetup(req.user);
    res.json(kind ? svc.customFields(kind, { all, typeCode: req.query.type_code || null }) : KINDS.flatMap((k) => svc.customFields(k, { all })));
  });
  const cfSchema = {
    kind: { type: 'enum', values: KINDS, required: true, label: 'Sổ văn bản' },
    type_code: { type: 'string', max: 20, label: 'Loại văn bản' },
    label: { type: 'string', required: true, max: 100, label: 'Tên trường' },
    field_type: { type: 'enum', values: Object.keys(C.CF_TYPES), required: true, label: 'Kiểu dữ liệu' },
    options: { type: 'array' }, required: { type: 'bool' }, help: { type: 'string', max: 300 },
    sort_order: { type: 'int', min: 0, max: 9999 }, active: { type: 'bool' },
  };
  const codeOf = (label) => slug(label).toLowerCase().replace(/[^a-z0-9_]/g, '_').replace(/_+/g, '_').slice(0, 40) || 'truong';
  const normCf = (b) => {
    if (b.type_code && !C.TYPE[b.type_code]) throw badRequest('Loại văn bản không hợp lệ');
    if (b.options !== undefined) b.options = JSON.stringify([...new Set((b.options || []).map((x) => String(x).trim()).filter(Boolean))].slice(0, 100));
    if (b.field_type === 'select' && b.options !== undefined && b.options === '[]') throw badRequest('Danh sách chọn cần ít nhất một lựa chọn');
    if (b.required !== undefined) b.required = b.required ? 1 : 0;
    if (b.active !== undefined) b.active = b.active ? 1 : 0;
    if (b.type_code === '') b.type_code = null;
    return b;
  };
  r.post('/custom-fields', ah(async (req, res) => {
    requireSetup(req);
    const b = normCf(validate(req.body, cfSchema));
    let code = codeOf(b.label); let i = 1;
    while (db.get('SELECT 1 FROM doc_custom_fields WHERE kind = ? AND code = ? AND deleted_at IS NULL', b.kind, code)) code = `${codeOf(b.label).slice(0, 36)}_${++i}`;
    const t = now();
    const id = db.insert('doc_custom_fields', { ...b, code, active: b.active === undefined ? 1 : b.active, required: b.required || 0, created_by: req.user.id, created_at: t, updated_at: t });
    audit.log(req, 'doc.custom_field.create', 'doc_custom_field', id, `Thêm trường tùy chỉnh: ${b.label}`, { kind: b.kind, type: b.type_code });
    res.json({ id, code });
  }));
  r.put('/custom-fields/:tid', ah(async (req, res) => {
    requireSetup(req);
    const f = db.get('SELECT * FROM doc_custom_fields WHERE id = ? AND deleted_at IS NULL', toInt(req.params.tid));
    if (!f) throw notFound('Không tìm thấy trường');
    const b = normCf(validate(req.body, { ...cfSchema, kind: { ...cfSchema.kind, required: false } }, { partial: true }));
    delete b.kind;
    db.update('doc_custom_fields', f.id, { ...b, updated_at: now() });
    audit.log(req, 'doc.custom_field.update', 'doc_custom_field', f.id, `Sửa trường tùy chỉnh: ${f.label}`, b);
    res.json({ ok: true });
  }));
  r.delete('/custom-fields/:tid', ah(async (req, res) => {
    requireSetup(req);
    const f = db.get('SELECT * FROM doc_custom_fields WHERE id = ? AND deleted_at IS NULL', toInt(req.params.tid));
    if (!f) throw notFound('Không tìm thấy trường');
    db.update('doc_custom_fields', f.id, { deleted_at: now(), active: 0 });
    audit.log(req, 'doc.custom_field.delete', 'doc_custom_field', f.id, `Xóa trường tùy chỉnh: ${f.label} (dữ liệu đã nhập được giữ trong văn bản)`);
    res.json({ ok: true });
  }));
  r.put('/custom/:kind/:id', ah(async (req, res) => {
    const { kind, d } = loadDoc(req);
    if (!svc.canManageLinks(req.user, kind, d)) throw forbidden('Bạn không được sửa thông tin bổ sung của văn bản này');
    const json = svc.normCustom(kind, d.type_code, (req.body || {}).custom || {}, d.custom_json);
    db.tx(() => { db.update(C.KIND_TABLE[kind], d.id, { custom_json: json, updated_at: now() }); refresh(kind, d.id); svc.hist(kind, d.id, req.user.id, 'custom', 'cập nhật thông tin bổ sung (trường tùy chỉnh)'); });
    audit.log(req, 'doc.custom', C.KIND_TABLE[kind], d.id, 'Cập nhật trường tùy chỉnh');
    res.json({ ok: true, custom: svc.customOf(svc.getDoc(kind, d.id)) });
  }));

  // ------------------------------------------------------------ Văn bản mật: chỉ xem (dấu chìm), chặn tải gốc
  r.get('/secure/:kind/:id/files', (req, res) => {
    const { kind, d } = loadDoc(req);
    if (kind === 'internal') throw badRequest('Văn bản nội bộ không có độ mật');
    svc.syncSecureFiles(kind, d.id);
    const font = W.resolveFont(settings);
    const list = svc.secureFileList(kind, d.id).map((f) => ({ ...f, viewable: /pdf|image\/(png|jpe?g)/i.test(f.mime || '') || /\.(pdf|png|jpe?g)$/i.test(f.original_name) }));
    res.json({ files: list, can_original: svc.canSecretOriginal(req.user), font_ok: font.unicode, secrecy: d.secrecy, secrecy_label: C.SECRECY[d.secrecy] });
  });
  /** Bản có dấu chìm (xem trong trình duyệt hoặc tải xuống với ?download=1). */
  r.get('/secure/file/:fid', ah(async (req, res) => {
    const { file, kind, doc } = svc.secureFileOf(req.user, toInt(req.params.fid));
    const p = files.absPath(file);
    if (!fs.existsSync(p)) throw notFound('Tệp đã bị mất trên máy chủ');
    const bytes = fs.readFileSync(p);
    if (!W.canWatermark(bytes)) throw badRequest('Tệp không phải PDF hoặc ảnh JPG/PNG nên không xem trực tiếp được. Liên hệ văn thư để được cấp bản phù hợp.');
    const u = req.user;
    const t = stamp();
    let out;
    try {
      out = await W.watermarkPdf(bytes, { name: u.full_name, username: u.username, time: t, ip: req.ip, label: svc.isSecret(doc) ? `Văn bản ${String(C.SECRECY[doc.secrecy]).toLowerCase()}` : 'Bản xem có dấu chìm' }, W.resolveFont(settings));
    } catch (e) { throw badRequest(e.message); }
    const dl = req.query.download === '1';
    audit.log(req, dl ? 'doc.secure.download' : 'doc.secure.view', C.KIND_TABLE[kind], doc.id,
      `${dl ? 'Tải' : 'Xem'} bản có dấu chìm tệp #${file.id} của ${kind === 'in' ? svc.inLabel(doc) : svc.outLabel(doc)}`, { file_id: file.id, secrecy: doc.secrecy });
    const name = `${slug(file.original_name.replace(/\.[^.]+$/, ''))}-dau-chim.pdf`;
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Length', out.length);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Security-Policy', "frame-ancestors 'self'");
    res.setHeader('Content-Disposition', `${dl ? 'attachment' : 'inline'}; filename*=UTF-8''${encodeURIComponent(name)}`);
    res.end(out);
  }));
  /** Bản gốc văn bản mật — chỉ người có quyền docs.secret.original (kiểm trực tiếp), luôn ghi nhật ký. */
  r.get('/secure/file/:fid/original', ah(async (req, res) => {
    const { file, kind, doc } = svc.secureFileOf(req.user, toInt(req.params.fid));
    if (!svc.canSecretOriginal(req.user)) throw forbidden('Văn bản mật chỉ được xem ở chế độ có dấu chìm. Bạn không có quyền tải bản gốc.');
    const p = files.absPath(file);
    if (!fs.existsSync(p)) throw notFound('Tệp đã bị mất trên máy chủ');
    audit.log(req, 'doc.secure.original', C.KIND_TABLE[kind], doc.id, `Tải bản gốc tệp #${file.id} của văn bản mật`, { file_id: file.id, secrecy: doc.secrecy });
    res.setHeader('Content-Type', file.mime || 'application/octet-stream');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
    res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(file.original_name)}`);
    fs.createReadStream(p).pipe(res);
  }));

  void rbac; void today;
}

module.exports = { buildExtRoutes };
