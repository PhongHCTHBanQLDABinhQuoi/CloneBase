'use strict';
/**
 * Mở rộng nghiệp vụ Văn bản (đợt 3):
 *  - Văn bản mật: tệp tách sang thực thể "*_mat" (không tải gốc qua API tệp chung), xem/tải qua dấu chìm.
 *  - Hiệu lực văn bản; liên kết thay thế / sửa đổi, bổ sung / bãi bỏ (văn bản bị thay thế, bãi bỏ tự hết hiệu lực).
 *  - Nhãn, trường tùy chỉnh theo loại văn bản.
 *  - Giữ số – duyệt cấp số (văn thư gợi ý số kế tiếp, kiểm trùng) và reserveNumber() cho module khác.
 */
const C = require('./constants');
const { now, today, badRequest, forbidden, notFound, conflict } = require('../../core/http');

const P = C.PERM;
/** Thực thể tệp của văn bản mật: không ai tải được qua /api/files (kể cả quản trị). */
const SECURE = { doc_incoming: 'doc_incoming_mat', doc_outgoing: 'doc_outgoing_mat', doc_outgoing_signed: 'doc_outgoing_signed_mat' };
const SECURE_BASE = Object.fromEntries(Object.entries(SECURE).map(([a, b]) => [b, a]));
const KIND_ENTITIES = { in: ['doc_incoming'], out: ['doc_outgoing', 'doc_outgoing_signed'] };
const ENTITY_KIND = { doc_incoming: 'in', doc_outgoing: 'out', doc_outgoing_signed: 'out', doc_internal: 'internal' };
const ENTITY_LABEL = { doc_incoming: 'Tệp văn bản đến', doc_outgoing: 'Tệp dự thảo, tài liệu kèm theo', doc_outgoing_signed: 'Bản đã ký (phát hành)' };
const LINK = { in: (id) => `/docs/incoming/${id}`, out: (id) => `/docs/outgoing/${id}`, internal: (id) => `/docs/internal/${id}` };
const fmtD = (s) => (s ? `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)}` : '');

function extendService(ctx, svc) {
  const { db, rbac, settings, notify } = ctx;
  const hasTable = (t) => !!db.get(`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?`, t);

  // ================================================================== Văn bản mật: tệp & quyền
  const getDoc = (kind, id) => (kind === 'in' ? svc.getIn(id) : kind === 'out' ? svc.getOut(id) : kind === 'internal' ? svc.getInt(id) : null);
  const canViewDoc = (user, kind, d) => (kind === 'in' ? svc.canViewIn(user, d) : kind === 'out' ? svc.canViewOut(user, d) : svc.canViewInt(user, d));
  /** Chuyển tệp giữa thực thể thường và "*_mat" theo độ mật hiện tại của văn bản. */
  function syncSecureFiles(kind, id) {
    if (!KIND_ENTITIES[kind]) return;
    const d = getDoc(kind, id);
    if (!d) return;
    const secret = svc.isSecret(d);
    for (const base of KIND_ENTITIES[kind]) {
      const [from, to] = secret ? [base, SECURE[base]] : [SECURE[base], base];
      db.run('UPDATE files SET entity = ? WHERE entity = ? AND entity_id = ?', to, from, id);
    }
  }
  /** Đếm tệp còn hiệu lực của một nhóm tệp (gồm cả bản "*_mat"). */
  const countFiles = (base, id) => db.value(`SELECT COUNT(*) FROM files WHERE entity IN (?, ?) AND entity_id = ? AND deleted_at IS NULL`, base, SECURE[base] || base, id) || 0;
  function secureFileList(kind, id) {
    const ents = (KIND_ENTITIES[kind] || []).map((b) => SECURE[b]);
    if (!ents.length) return [];
    return db.all(`SELECT f.id, f.original_name, f.mime, f.size, f.created_at, f.entity, f.uploaded_by, u.full_name AS uploaded_by_name
                   FROM files f LEFT JOIN users u ON u.id = f.uploaded_by
                   WHERE f.entity IN (${ents.map(() => '?').join(',')}) AND f.entity_id = ? AND f.deleted_at IS NULL ORDER BY f.id`, ...ents, id)
      .map((f) => ({ ...f, group: SECURE_BASE[f.entity], group_label: ENTITY_LABEL[SECURE_BASE[f.entity]] }));
  }
  /** Tệp thuộc văn bản mật → { file, kind, doc } hoặc lỗi. */
  function secureFileOf(user, fileId) {
    const f = db.get('SELECT * FROM files WHERE id = ? AND deleted_at IS NULL', fileId);
    if (!f) throw notFound('Tệp không tồn tại');
    const base = SECURE_BASE[f.entity] || (ENTITY_KIND[f.entity] ? f.entity : null);
    if (!base) throw forbidden('Tệp không thuộc văn bản');
    const kind = ENTITY_KIND[base];
    const d = getDoc(kind, f.entity_id);
    if (!d || !canViewDoc(user, kind, d)) throw forbidden('Bạn không có quyền xem văn bản này');
    return { file: f, kind, doc: d, secret: !!SECURE_BASE[f.entity] };
  }
  /** Tải bản gốc văn bản mật: chỉ người có quyền docs.secret.original (kiểm trực tiếp, quản trị không tự có). */
  const canSecretOriginal = (user) => !!(user && user.perms && user.perms.has(P.secretOriginal));

  /** Quản lý danh mục dùng chung (nhãn, trường tùy chỉnh, danh bạ nơi nhận, mẫu in): văn thư hoặc quản trị cấu hình. */
  const canSetup = (user) => !!user && (rbac.can(user, 'admin.settings.manage') || rbac.can(user, P.inManage) || rbac.can(user, P.outIssue) || rbac.can(user, P.intIssue));
  /** Thời hạn bảo vệ bí mật nhà nước theo độ mật (năm) — cấu hình docs.secret_term_years. */
  function secretTerms() {
    const v = settings.get('docs.secret_term_years', null);
    const out = { ...C.SECRET_TERM_YEARS };
    if (v && typeof v === 'object') for (const k of Object.keys(out)) if (Number(v[k]) > 0) out[k] = Number(v[k]);
    return out;
  }
  /** Ngày hết thời hạn bảo vệ mặc định: ngày văn bản + số năm theo độ mật. */
  function defaultSecretUntil(secrecy, fromDate) {
    const y = secretTerms()[secrecy];
    if (!y || !fromDate) return null;
    const d = new Date(`${String(fromDate).slice(0, 10)}T00:00:00`);
    if (Number.isNaN(d.getTime())) return null;
    d.setFullYear(d.getFullYear() + y);
    return today(d);
  }
  const marksOf = (d) => { try { const a = JSON.parse(d.secret_marks || '[]'); return Array.isArray(a) ? a.filter((k) => C.SECRET_MARK[k]) : []; } catch { return []; } };
  const normMarks = (v) => (Array.isArray(v) ? JSON.stringify([...new Set(v.map(String).filter((k) => C.SECRET_MARK[k]))]) : undefined);

  // ================================================================== Hiệu lực
  /** Trạng thái hiệu lực (null nếu văn bản chưa ban hành / chưa khai báo). */
  function validityOf(kind, d, td = today()) {
    if (!d) return null;
    if (kind !== 'in' && d.status !== 'issued') return null;
    if (d.expiry_date && d.expiry_date <= td) return 'expired';
    if (d.effective_date && d.effective_date > td) return 'pending';
    return 'active';
  }
  /** Điều kiện SQL lọc theo hiệu lực. */
  function validityWhere(kind, a, which, td = today()) {
    const issued = kind === 'in' ? '' : `${a}.status = 'issued' AND `;
    if (which === 'active') return { sql: `(${issued}(${a}.expiry_date IS NULL OR ${a}.expiry_date > ?) AND (${a}.effective_date IS NULL OR ${a}.effective_date <= ?))`, params: [td, td] };
    if (which === 'expired') return { sql: `(${a}.expiry_date IS NOT NULL AND ${a}.expiry_date <= ?)`, params: [td] };
    if (which === 'pending') return { sql: `(${issued}${a}.effective_date IS NOT NULL AND ${a}.effective_date > ?)`, params: [td] };
    return null;
  }

  // ================================================================== Liên kết văn bản
  /** Nhãn ngắn của một văn bản (ẩn trích yếu văn bản mật nếu không có quyền xem). */
  function docRef(user, kind, id) {
    const d = getDoc(kind, id);
    if (!d) return null;
    const can = !!user && canViewDoc(user, kind, d);
    const t = (C.TYPE[d.type_code] || {}).name || '';
    let label;
    if (kind === 'in') label = `${t} số ${d.symbol || '(không số)'}${d.doc_date ? ` ngày ${fmtD(d.doc_date)}` : ''} của ${d.issuer} (số đến ${d.number}/${d.year})`;
    else if (kind === 'out') label = d.symbol ? `${t} số ${d.symbol}${d.issued_date ? ` ngày ${fmtD(d.issued_date)}` : ''}` : `Dự thảo ${t.toLowerCase()} #${d.id}`;
    else label = d.symbol ? `${t} số ${d.symbol}${d.issued_date ? ` ngày ${fmtD(d.issued_date)}` : ''} (nội bộ)` : `Dự thảo nội bộ #${d.id}`;
    return {
      kind, id: d.id, label, summary: can && !svc.isSecret(d) ? d.summary : null, can_view: can, link: LINK[kind](d.id),
      effective_date: d.effective_date || null, expiry_date: d.expiry_date || null, validity: validityOf(kind, d), status: d.status,
    };
  }
  function relationsOf(user, kind, id) {
    if (!hasTable('doc_relations')) return [];
    const rows = db.all(`SELECT * FROM doc_relations WHERE deleted_at IS NULL AND ((from_kind = ? AND from_id = ?) OR (to_kind = ? AND to_id = ?)) ORDER BY id`, kind, id, kind, id);
    return rows.map((r) => {
      const outward = r.from_kind === kind && r.from_id === id;
      const other = outward ? docRef(user, r.to_kind, r.to_id) : docRef(user, r.from_kind, r.from_id);
      return {
        id: r.id, rel_type: r.rel_type, direction: outward ? 'from' : 'to',
        label: outward ? C.REL_TYPE[r.rel_type] : C.REL_INVERSE[r.rel_type], note: r.note, effective_date: r.effective_date,
        created_at: r.created_at, created_by: r.created_by, other,
      };
    }).filter((x) => x.other);
  }
  /** Người được quản lý hiệu lực, liên kết của văn bản: văn thư phụ trách loại sổ tương ứng. */
  function canManageLinks(user, kind, d) {
    if (!d) return false;
    if (kind === 'in') return rbac.can(user, P.inManage);
    if (kind === 'out') return rbac.can(user, P.outIssue) || (svc.isDrafter(user, d) && ['draft', 'returned'].includes(d.status));
    return svc.canIssueInt(user) || (svc.isIntDrafter(user, d) && ['draft', 'returned'].includes(d.status));
  }
  /** Áp dụng hệ quả liên kết: văn bản cũ hết hiệu lực từ ngày văn bản mới có hiệu lực (thay thế, bãi bỏ). */
  function applyRelation(rel, userId) {
    if (!['replace', 'repeal'].includes(rel.rel_type)) return null;
    const fromDoc = getDoc(rel.from_kind, rel.from_id);
    const toDoc = getDoc(rel.to_kind, rel.to_id);
    if (!fromDoc || !toDoc) return null;
    const eff = rel.effective_date || fromDoc.effective_date || fromDoc.issued_date || fromDoc.doc_date || today();
    const ref = docRef(null, rel.from_kind, rel.from_id);
    const note = `${C.REL_INVERSE[rel.rel_type]} ${ref ? ref.label : `văn bản #${rel.from_id}`}`;
    const table = C.KIND_TABLE[rel.to_kind];
    if (toDoc.expiry_date && toDoc.expiry_date <= eff) {
      db.run(`UPDATE ${table} SET validity_note = ?, updated_at = ? WHERE id = ?`, note.slice(0, 500), now(), toDoc.id);
      db.run('UPDATE doc_relations SET prev_expiry = ?, applied_expiry = ? WHERE id = ?', toDoc.expiry_date, toDoc.expiry_date, rel.id);
    } else {
      db.run(`UPDATE ${table} SET expiry_date = ?, validity_note = ?, updated_at = ? WHERE id = ?`, eff, note.slice(0, 500), now(), toDoc.id);
      db.run('UPDATE doc_relations SET prev_expiry = ?, applied_expiry = ? WHERE id = ?', toDoc.expiry_date || null, eff, rel.id);
    }
    svc.hist(rel.to_kind, toDoc.id, userId, 'validity', `hết hiệu lực từ ngày ${fmtD(eff)}: ${note}`);
    return eff;
  }
  function addRelation(user, from, to, relType, { note = null, effectiveDate = null } = {}) {
    if (!C.REL_TYPE[relType]) throw badRequest('Loại liên kết không hợp lệ');
    if (from.kind === to.kind && from.id === to.id) throw badRequest('Không liên kết văn bản với chính nó');
    const a = getDoc(from.kind, from.id); const b = getDoc(to.kind, to.id);
    if (!a || !b) throw notFound('Không tìm thấy văn bản cần liên kết');
    if (!canViewDoc(user, to.kind, b)) throw forbidden('Bạn không có quyền xem văn bản được liên kết');
    if (db.get(`SELECT 1 FROM doc_relations WHERE deleted_at IS NULL AND from_kind = ? AND from_id = ? AND to_kind = ? AND to_id = ? AND rel_type = ?`, from.kind, from.id, to.kind, to.id, relType)) {
      throw conflict('Liên kết này đã có');
    }
    if (db.get(`SELECT 1 FROM doc_relations WHERE deleted_at IS NULL AND from_kind = ? AND from_id = ? AND to_kind = ? AND to_id = ?`, to.kind, to.id, from.kind, from.id)) {
      throw badRequest('Hai văn bản đã liên kết theo chiều ngược lại');
    }
    const t = now();
    return db.tx(() => {
      const id = db.insert('doc_relations', {
        from_kind: from.kind, from_id: from.id, to_kind: to.kind, to_id: to.id, rel_type: relType,
        note: note ? String(note).slice(0, 1000) : null, effective_date: effectiveDate || null, created_by: user.id, created_at: t,
      });
      const ra = docRef(null, to.kind, to.id); const rb = docRef(null, from.kind, from.id);
      svc.hist(from.kind, from.id, user.id, 'relation', `${C.REL_TYPE[relType].toLowerCase()} ${ra ? ra.label : ''}`);
      svc.hist(to.kind, to.id, user.id, 'relation', `${C.REL_INVERSE[relType].toLowerCase()} ${rb ? rb.label : ''}`);
      // Văn bản mới chưa ban hành (dự thảo) → hệ quả áp dụng khi ban hành
      const issued = from.kind === 'in' || a.status === 'issued';
      const eff = issued ? applyRelation(db.get('SELECT * FROM doc_relations WHERE id = ?', id), user.id) : null;
      return { id, expiry_applied: eff };
    });
  }
  /** Gỡ liên kết; khôi phục ngày hết hiệu lực nếu chính liên kết này đã đặt. */
  function removeRelation(user, relId) {
    const r = db.get('SELECT * FROM doc_relations WHERE id = ? AND deleted_at IS NULL', relId);
    if (!r) throw notFound('Không tìm thấy liên kết');
    db.tx(() => {
      db.run('UPDATE doc_relations SET deleted_at = ?, deleted_by = ? WHERE id = ?', now(), user.id, r.id);
      const toDoc = getDoc(r.to_kind, r.to_id);
      if (toDoc && r.applied_expiry && toDoc.expiry_date === r.applied_expiry) {
        db.run(`UPDATE ${C.KIND_TABLE[r.to_kind]} SET expiry_date = ?, validity_note = NULL, updated_at = ? WHERE id = ?`, r.prev_expiry || null, now(), toDoc.id);
      }
      const ra = docRef(null, r.to_kind, r.to_id); const rb = docRef(null, r.from_kind, r.from_id);
      svc.hist(r.from_kind, r.from_id, user.id, 'relation', `gỡ liên kết “${C.REL_TYPE[r.rel_type].toLowerCase()}” với ${ra ? ra.label : ''}`);
      svc.hist(r.to_kind, r.to_id, user.id, 'relation', `gỡ liên kết “${C.REL_INVERSE[r.rel_type].toLowerCase()}” ${rb ? rb.label : ''}`);
    });
    return r;
  }
  /** Khi văn bản đi / nội bộ được ban hành: áp dụng các liên kết thay thế, bãi bỏ đang chờ. */
  function applyPendingRelations(kind, id, userId) {
    if (!hasTable('doc_relations')) return;
    for (const r of db.all(`SELECT * FROM doc_relations WHERE deleted_at IS NULL AND from_kind = ? AND from_id = ? AND rel_type IN ('replace','repeal')`, kind, id)) applyRelation(r, userId);
  }
  /** Mọi văn bản người dùng có thể chọn để liên kết (rút gọn). */
  function linkOptions(user, q) {
    const out = [];
    const like = q ? `%${String(q).trim()}%` : null;
    const vi = svc.inVisibleWhere(user, 'i');
    out.push(...db.all(`SELECT i.id FROM doc_incoming i WHERE i.deleted_at IS NULL AND ${vi.where} ${like ? 'AND (i.symbol LIKE ? OR i.summary LIKE ? OR i.issuer LIKE ?)' : ''} ORDER BY i.id DESC LIMIT 150`,
      ...vi.params, ...(like ? [like, like, like] : [])).map((r) => docRef(user, 'in', r.id)));
    const vo = svc.outVisibleWhere(user, 'o');
    out.push(...db.all(`SELECT o.id FROM doc_outgoing o WHERE o.deleted_at IS NULL AND o.status = 'issued' AND ${vo.where} ${like ? 'AND (o.symbol LIKE ? OR o.summary LIKE ?)' : ''} ORDER BY o.id DESC LIMIT 150`,
      ...vo.params, ...(like ? [like, like] : [])).map((r) => docRef(user, 'out', r.id)));
    const vn = svc.intVisibleWhere(user, 'n');
    out.push(...db.all(`SELECT n.id FROM doc_internal n WHERE n.deleted_at IS NULL AND n.status = 'issued' AND ${vn.where} ${like ? 'AND (n.symbol LIKE ? OR n.summary LIKE ?)' : ''} ORDER BY n.id DESC LIMIT 150`,
      ...vn.params, ...(like ? [like, like] : [])).map((r) => docRef(user, 'internal', r.id)));
    return out.filter(Boolean);
  }

  // ================================================================== Nhãn
  const tags = () => (hasTable('doc_tags') ? db.all('SELECT id, name, color, sort_order FROM doc_tags WHERE deleted_at IS NULL ORDER BY sort_order, name') : []);
  const tagsOf = (kind, id) => (hasTable('doc_tag_links') ? db.all(`SELECT t.id, t.name, t.color FROM doc_tag_links l JOIN doc_tags t ON t.id = l.tag_id AND t.deleted_at IS NULL
                                                                      WHERE l.doc_kind = ? AND l.doc_id = ? ORDER BY t.sort_order, t.name`, kind, id) : []);
  function setTags(kind, id, tagIds) {
    if (tagIds === undefined || tagIds === null) return false;
    const ids = svc.uniq(tagIds).filter((t) => db.get('SELECT 1 FROM doc_tags WHERE id = ? AND deleted_at IS NULL', t));
    db.run('DELETE FROM doc_tag_links WHERE doc_kind = ? AND doc_id = ?', kind, id);
    for (const t of ids) db.run('INSERT OR IGNORE INTO doc_tag_links (tag_id, doc_kind, doc_id) VALUES (?, ?, ?)', t, kind, id);
    return true;
  }
  const tagWhere = (kind, a, tagId) => ({ sql: `EXISTS (SELECT 1 FROM doc_tag_links tl WHERE tl.doc_kind = '${kind}' AND tl.doc_id = ${a}.id AND tl.tag_id = ?)`, params: [tagId] });

  // ================================================================== Trường tùy chỉnh
  const parseOpts = (s) => { try { const a = JSON.parse(s || '[]'); return Array.isArray(a) ? a.map(String) : []; } catch { return []; } };
  const fieldRow = (f) => ({ ...f, options: parseOpts(f.options), required: !!f.required, active: !!f.active });
  function customFields(kind, { typeCode = null, all = false } = {}) {
    if (!hasTable('doc_custom_fields')) return [];
    const rows = db.all(`SELECT * FROM doc_custom_fields WHERE deleted_at IS NULL AND kind = ? ${all ? '' : 'AND active = 1'} ORDER BY sort_order, id`, kind).map(fieldRow);
    return typeCode ? rows.filter((f) => !f.type_code || f.type_code === typeCode) : rows;
  }
  /** Kiểm & chuẩn hóa giá trị trường tùy chỉnh → chuỗi JSON (hoặc null). */
  function normCustom(kind, typeCode, input, prevJson = null) {
    let prev = {};
    try { prev = JSON.parse(prevJson || '{}') || {}; } catch { prev = {}; }
    if (input === undefined) return prevJson;
    if (input === null || typeof input !== 'object' || Array.isArray(input)) throw badRequest('Trường tùy chỉnh không hợp lệ');
    const out = {};
    for (const f of customFields(kind, { typeCode })) {
      let v = input[f.code] !== undefined ? input[f.code] : prev[f.code];
      if (v === undefined || v === null || v === '') {
        if (f.required) throw badRequest(`Vui lòng nhập “${f.label}”`);
        continue;
      }
      if (f.field_type === 'number') { const n = Number(String(v).replace(',', '.')); if (!Number.isFinite(n)) throw badRequest(`“${f.label}” phải là số`); v = n; }
      else if (f.field_type === 'date') { v = String(v).slice(0, 10); if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) throw badRequest(`“${f.label}” phải là ngày`); }
      else if (f.field_type === 'select') { v = String(v); if (f.options.length && !f.options.includes(v)) throw badRequest(`“${f.label}” phải chọn trong danh sách`); }
      else v = String(v).slice(0, f.field_type === 'textarea' ? 5000 : 500);
      out[f.code] = v;
    }
    return Object.keys(out).length ? JSON.stringify(out) : null;
  }
  const customOf = (d) => { try { return JSON.parse(d.custom_json || '{}') || {}; } catch { return {}; } };
  /** Chuỗi tìm kiếm thêm từ trường tùy chỉnh và nhãn (ghép vào search_text). */
  const extraSearch = (kind, d) => [...Object.values(customOf(d)).map(String), ...tagsOf(kind, d.id).map((t) => t.name)].join(' | ');

  // ================================================================== Bộ lọc nâng cao dùng chung cho danh sách
  /** Thêm điều kiện: hiệu lực (validity), nhãn (tag), trường tùy chỉnh (cf_<mã>=giá trị). */
  function advFilters(kind, a, q, where, params) {
    if (q.validity && C.VALIDITY[q.validity]) { const v = validityWhere(kind, a, q.validity); where.push(v.sql); params.push(...v.params); }
    if (q.tag) { const t = tagWhere(kind, a, Number(q.tag) || 0); where.push(t.sql); params.push(...t.params); }
    for (const f of customFields(kind, { all: true })) {
      const v = q[`cf_${f.code}`];
      if (v === undefined || v === null || String(v).trim() === '') continue;
      if (['text', 'textarea'].includes(f.field_type)) { where.push(`json_extract(${a}.custom_json, ?) LIKE ?`); params.push(`$.${f.code}`, `%${String(v).trim()}%`); }
      else if (f.field_type === 'number') { where.push(`CAST(json_extract(${a}.custom_json, ?) AS REAL) = ?`); params.push(`$.${f.code}`, Number(v)); }
      else { where.push(`json_extract(${a}.custom_json, ?) = ?`); params.push(`$.${f.code}`, String(v).trim()); }
    }
  }
  const tagNamesSql = (kind, a) => `(SELECT group_concat(tg.name, '|') FROM doc_tag_links tl JOIN doc_tags tg ON tg.id = tl.tag_id AND tg.deleted_at IS NULL WHERE tl.doc_kind = '${kind}' AND tl.doc_id = ${a}.id) AS tag_names`;
  /** Bổ sung trường hiển thị cho dòng danh sách. */
  function decorateExt(kind, d, td = today()) {
    d.validity = validityOf(kind, d, td);
    d.tags = d.tag_names ? String(d.tag_names).split('|') : [];
    delete d.tag_names;
    d.custom = customOf(d);
    delete d.custom_json;
    return d;
  }

  // ================================================================== Giữ số – duyệt cấp số
  const canIssueKind = (user, kind) => (kind === 'out' ? rbac.can(user, P.outIssue) : rbac.can(user, P.intIssue));
  /**
   * Văn thư được XỬ LÝ một phiếu giữ số (xem đủ, duyệt, từ chối, hủy, dùng số). Phiếu của văn bản MẬT (độ mật khác
   * `normal`) áp quy tắc văn bản mật: phải có ĐÚNG quyền cấp số của loại sổ đó — quyền `*` của quản trị KHÔNG thỏa.
   */
  const resIssuer = (user, r) => !!r && (svc.isSecret(r) ? svc.hasExactPerm(user, r.kind === 'out' ? P.outIssue : P.intIssue) : canIssueKind(user, r.kind));
  /** Xem được phiếu giữ số: người yêu cầu, hoặc văn thư được xử lý phiếu đó. */
  const canSeeRes = (user, r) => !!r && !!user && (r.requested_by === user.id || resIssuer(user, r));
  const getRes = (id) => (id ? db.get('SELECT * FROM doc_number_reservations WHERE id = ? AND deleted_at IS NULL', id) : null);
  function resSymbol(r, number) {
    if (r.kind === 'out') return svc.makeSymbol({ type_code: r.type_code, dept_id: r.dept_id, secrecy: r.secrecy }, number);
    const b = svc.getBook(r.book_id);
    if (!b) throw badRequest('Sổ văn bản nội bộ không tồn tại');
    return svc.makeIntSymbol(b, { type_code: r.type_code, dept_id: r.dept_id }, number);
  }
  /** Số kế tiếp gợi ý cho yêu cầu giữ số (không ghi CSDL). */
  function suggestNumber(r, year) {
    if (r.kind === 'out') {
      const series = svc.seriesFor({ type_code: r.type_code, secrecy: r.secrecy });
      const seq = db.get('SELECT last_number FROM doc_number_seq WHERE year = ? AND series = ?', year, series);
      const used = db.value('SELECT MAX(number) FROM doc_outgoing WHERE year = ? AND series = ?', year, series) || 0;
      const resd = db.value(`SELECT MAX(number) FROM doc_number_reservations WHERE kind = 'out' AND year = ? AND series = ? AND status IN ('approved','used') AND deleted_at IS NULL`, year, series) || 0;
      let n = Math.max(seq ? seq.last_number : 0, used, resd) + 1;
      while (numberTaken(r, year, series, n)) n += 1;
      return { series, number: n, symbol: resSymbol(r, n) };
    }
    const seq = db.get('SELECT last_number FROM doc_internal_seq WHERE book_id = ? AND year = ?', r.book_id, year);
    const used = db.value('SELECT MAX(number) FROM doc_internal WHERE book_id = ? AND year = ?', r.book_id, year) || 0;
    const resd = db.value(`SELECT MAX(number) FROM doc_number_reservations WHERE kind = 'internal' AND book_id = ? AND year = ? AND status IN ('approved','used') AND deleted_at IS NULL`, r.book_id, year) || 0;
    let n = Math.max(seq ? seq.last_number : 0, used, resd) + 1;
    while (numberTaken(r, year, null, n)) n += 1;
    return { series: null, number: n, symbol: resSymbol(r, n) };
  }
  /** Kiểm trùng số và ký hiệu (văn bản đi, văn bản nội bộ, số đã giữ). Trả về lý do trùng hoặc null. */
  function numberTaken(r, year, series, n, exceptResId = 0) {
    const symbol = resSymbol(r, n);
    if (r.kind === 'out') {
      if (db.get('SELECT 1 FROM doc_outgoing WHERE year = ? AND series = ? AND number = ?', year, series, n)) return `Số ${n} đã cấp cho văn bản đi khác trong năm ${year}`;
      if (db.get(`SELECT 1 FROM doc_number_reservations WHERE kind = 'out' AND year = ? AND series = ? AND number = ? AND status IN ('approved','used') AND deleted_at IS NULL AND id <> ?`, year, series, n, exceptResId)) return `Số ${n} đã được giữ cho yêu cầu khác`;
    } else {
      if (db.get('SELECT 1 FROM doc_internal WHERE book_id = ? AND year = ? AND number = ?', r.book_id, year, n)) return `Số ${n} đã cấp trong sổ này năm ${year}`;
      if (db.get(`SELECT 1 FROM doc_number_reservations WHERE kind = 'internal' AND book_id = ? AND year = ? AND number = ? AND status IN ('approved','used') AND deleted_at IS NULL AND id <> ?`, r.book_id, year, n, exceptResId)) return `Số ${n} đã được giữ cho yêu cầu khác`;
    }
    if (db.get('SELECT 1 FROM doc_outgoing WHERE year = ? AND symbol = ?', year, symbol) || svc.symbolUsedInternal(year, symbol)) return `Ký hiệu ${symbol} đã tồn tại trong năm ${year}`;
    if (db.get(`SELECT 1 FROM doc_number_reservations WHERE year = ? AND symbol = ? AND status IN ('approved','used') AND deleted_at IS NULL AND id <> ?`, year, symbol, exceptResId)) return `Ký hiệu ${symbol} đã được giữ`;
    return null;
  }
  /** Ký hiệu đã được giữ (dùng khi cấp số thường để không trùng số giữ trước). */
  const symbolReserved = (year, symbol) => hasTable('doc_number_reservations')
    && !!db.get(`SELECT 1 FROM doc_number_reservations WHERE year = ? AND symbol = ? AND status IN ('approved','used') AND deleted_at IS NULL`, year, symbol);

  function normResInput(data) {
    const kind = data.kind === 'internal' ? 'internal' : 'out';
    const type = String(data.type_code || '');
    if (!C.TYPE[type] || C.TYPE[type].scope !== 'all') throw badRequest('Loại văn bản không hợp lệ');
    const deptId = Number(data.dept_id) || null;
    if (!deptId || !svc.dept(deptId)) throw badRequest('Đơn vị soạn thảo không hợp lệ');
    const summary = String(data.summary || '').trim();
    if (!summary) throw badRequest('Vui lòng nhập trích yếu văn bản cần giữ số');
    const r = {
      kind, type_code: type, dept_id: deptId, summary: summary.slice(0, 1000),
      secrecy: kind === 'out' && C.SECRECY[data.secrecy] ? data.secrecy : 'normal',
      book_id: null, expected_date: data.expected_date ? String(data.expected_date).slice(0, 10) : null,
      note: data.note ? String(data.note).slice(0, 1000) : null,
    };
    if (r.expected_date && !/^\d{4}-\d{2}-\d{2}$/.test(r.expected_date)) throw badRequest('Ngày dự kiến ban hành không hợp lệ');
    if (kind === 'internal') {
      const b = svc.getBook(Number(data.book_id));
      if (!b || !b.active) throw badRequest('Sổ văn bản nội bộ không hợp lệ');
      const types = svc.bookTypes(b);
      if (types.length && !types.includes(type)) throw badRequest(`“${C.TYPE[type].name}” không thuộc ${b.name}`);
      r.book_id = b.id;
    }
    return r;
  }
  /** Cấp số cho yêu cầu giữ số — PHẢI gọi trong db.tx. number tùy chọn (văn thư chọn số khác gợi ý). */
  function allocateReservation(r, user, { number = null, year = null } = {}) {
    const y = year || Number((r.expected_date || today()).slice(0, 4));
    const sug = suggestNumber(r, y);
    let n = sug.number;
    if (number) {
      n = Number(number);
      if (!Number.isInteger(n) || n < 1 || n > 999999) throw badRequest('Số không hợp lệ');
      const why = numberTaken(r, y, sug.series, n, r.id || 0);
      if (why) throw conflict(`Trùng số: ${why}`);
    }
    const symbol = resSymbol(r, n);
    const t = now();
    db.update('doc_number_reservations', r.id, {
      status: 'approved', year: y, series: sug.series, number: n, symbol, decided_by: user.id, decided_at: t, updated_at: t,
    });
    if (r.kind === 'out') {
      db.run(`INSERT INTO doc_number_seq (year, series, last_number, updated_at) VALUES (?, ?, ?, ?)
              ON CONFLICT(year, series) DO UPDATE SET last_number = MAX(last_number, excluded.last_number), updated_at = excluded.updated_at`, y, sug.series, n, t);
    } else {
      db.run(`INSERT INTO doc_internal_seq (book_id, year, last_number, updated_at) VALUES (?, ?, ?, ?)
              ON CONFLICT(book_id, year) DO UPDATE SET last_number = MAX(last_number, excluded.last_number), updated_at = excluded.updated_at`, r.book_id, y, n, t);
    }
    return getRes(r.id);
  }
  /** Nhãn phiếu giữ số dùng trong thông báo, nhật ký — phiếu của văn bản mật KHÔNG kèm trích yếu. */
  const resLabel = (r) => `${r.kind === 'out' ? 'văn bản đi' : 'văn bản nội bộ'} ${(C.TYPE[r.type_code] || {}).name || ''}${svc.isSecret(r) ? ' (văn bản mật)' : `: ${r.summary}`}`.slice(0, 200);
  const issuersOf = (kind) => (kind === 'out' ? svc.issuers() : svc.intIssuers());
  /**
   * Xin số theo sổ (dùng cho module khác: đề xuất, quy trình…).
   *   reserveNumber(user, { kind: 'out'|'internal', type_code, dept_id, book_id?, secrecy?, summary, expected_date?, note?,
   *                          source_module?, source_type?, source_id?, immediate? })
   *   → { id, status: 'pending'|'approved', number, symbol, year, series, book_id }
   * immediate = true và người gọi có quyền cấp số (văn thư) → cấp số ngay; ngược lại tạo yêu cầu chờ văn thư duyệt.
   */
  function reserveNumber(user, data = {}) {
    if (!user || !user.id) throw forbidden('Thiếu người yêu cầu');
    const r0 = normResInput(data);
    const t = now();
    const immediate = !!data.immediate && canIssueKind(user, r0.kind);
    const res = db.tx(() => {
      const id = db.insert('doc_number_reservations', {
        ...r0, status: 'pending', requested_by: user.id, requested_at: t,
        source_module: data.source_module ? String(data.source_module).slice(0, 40) : null,
        source_type: data.source_type ? String(data.source_type).slice(0, 60) : null, source_id: Number(data.source_id) || null,
        created_at: t, updated_at: t,
      });
      let r = getRes(id);
      if (immediate) r = allocateReservation(r, user, { number: data.number || null });
      return r;
    });
    if (res.status === 'pending') {
      notify.send(issuersOf(res.kind), {
        type: 'doc.number_request', title: `${user.full_name || svc.nameOf(user.id)} đề nghị giữ số ${resLabel(res)}`.slice(0, 300),
        link: '/docs/numbers?scope=pending', entity: null, entityId: null, actorId: user.id,
      });
    } else if (ctx.events) ctx.events.emit('docs.number.approved', { id: res.id, type: 'doc_number', kind: res.kind, symbol: res.symbol, actor_id: user.id, source_type: res.source_type, source_id: res.source_id });
    return pubRes(res);
  }
  const pubRes = (r) => (r ? {
    id: r.id, kind: r.kind, status: r.status, status_label: C.RES_STATUS[r.status], number: r.number, symbol: r.symbol, year: r.year, series: r.series,
    book_id: r.book_id, type_code: r.type_code, dept_id: r.dept_id, summary: r.summary, used_kind: r.used_kind, used_id: r.used_id,
    source_module: r.source_module, source_type: r.source_type, source_id: r.source_id, decided_at: r.decided_at,
  } : null);
  /** Đọc trạng thái một yêu cầu giữ số (module khác dùng để chờ văn thư duyệt). */
  const getReservation = (id) => pubRes(getRes(Number(id)));
  /** Đánh dấu số đã dùng cho một văn bản/mục của module khác. */
  function markReservationUsed(id, { kind = null, docId = null, source_type = null, source_id = null } = {}) {
    const r = getRes(Number(id));
    if (!r) throw notFound('Không tìm thấy yêu cầu giữ số');
    if (r.status !== 'approved') throw badRequest('Số chưa được cấp hoặc đã dùng');
    db.update('doc_number_reservations', r.id, {
      status: 'used', used_kind: kind || r.used_kind, used_id: docId || r.used_id, used_at: now(),
      source_type: source_type || r.source_type, source_id: source_id || r.source_id, updated_at: now(),
    });
    return getReservation(r.id);
  }
  function cancelReservation(user, id, reason) {
    const r = getRes(Number(id));
    if (!r) throw notFound('Không tìm thấy yêu cầu giữ số');
    if (!canSeeRes(user, r)) throw forbidden('Chỉ người yêu cầu hoặc văn thư được hủy');
    if (!['pending', 'approved'].includes(r.status)) throw badRequest('Yêu cầu đã dùng số hoặc đã kết thúc');
    db.update('doc_number_reservations', r.id, { status: 'cancelled', decision_note: reason ? String(reason).slice(0, 1000) : r.decision_note, updated_at: now() });
    return getReservation(r.id);
  }

  // ================================================================== Cấp số văn bản đi cho luồng ký điện tử
  /**
   * Văn thư cấp số văn bản đi (dùng khi điền số vào PDF trong luồng ký điện tử).
   *   numberOutgoing(user, outId, issuedDate) → { number, symbol, year, issued_date }
   * Văn bản phải đang chờ ký / đã ký, chưa phát hành. Đã có số → trả lại số cũ.
   */
  function numberOutgoing(user, outId, issuedDate = today()) {
    if (!rbac.can(user, P.outIssue)) throw forbidden('Chỉ văn thư được cấp số văn bản đi');
    const d = svc.getOut(outId);
    if (!d) throw notFound('Không tìm thấy văn bản đi');
    if (d.status === 'issued' && d.number) return { number: d.number, symbol: d.symbol, year: d.year, issued_date: d.issued_date };
    if (!['signing', 'signed', 'reviewing'].includes(d.status)) throw badRequest('Văn bản đi chưa được trình ký');
    if (issuedDate > today()) throw badRequest('Ngày ban hành không được sau ngày hôm nay');
    return db.tx(() => {
      const cur = svc.getOut(outId);
      if (cur.number) {
        if (!cur.issued_date) db.update('doc_outgoing', cur.id, { issued_date: issuedDate, updated_at: now() });
        const f = svc.getOut(outId);
        return { number: f.number, symbol: f.symbol, year: f.year, issued_date: f.issued_date };
      }
      const year = Number(issuedDate.slice(0, 4));
      const a = svc.allocateOutNumber(cur, year);
      db.update('doc_outgoing', cur.id, { year, series: a.series, number: a.number, symbol: a.symbol, issued_date: issuedDate, numbered_by: user.id, numbered_at: now(), updated_at: now() });
      svc.refreshSearchOut(cur.id);
      svc.hist('out', cur.id, user.id, 'number', `cấp số ${a.symbol} ngày ${fmtD(issuedDate)} (trong luồng ký điện tử)`);
      return { number: a.number, symbol: a.symbol, year, issued_date: issuedDate };
    });
  }

  // ================================================================== Bàn giao công việc
  /**
   * Chuyển mục ĐANG MỞ của người `from` sang `to`:
   *  - văn bản đến đang xử lý (chủ trì / phối hợp / cá nhân giải quyết), văn bản chờ chỉ đạo (khi `to` có quyền chỉ đạo);
   *  - dự thảo văn bản đi đang soạn / đang trình (người soạn, người ký nháy; người ký khi `to` đúng thẩm quyền ký);
   *  - dự thảo văn bản nội bộ (người soạn), yêu cầu giữ số đang chờ.
   */
  function handover({ from, to, dryRun, actorId }) {
    const toUser = db.get(`SELECT id, full_name FROM users WHERE id = ? AND deleted_at IS NULL AND status = 'active'`, to);
    if (!toUser) throw badRequest('Người nhận bàn giao không hợp lệ');
    const toCanDirect = svc.leaders().includes(to);
    const items = { inMain: [], inAsg: [], inLead: [], outDraft: [], outReview: [], outSign: [], intDraft: [], res: [] };
    items.inMain = db.all(`SELECT id FROM doc_incoming WHERE deleted_at IS NULL AND status = 'processing' AND main_user_id = ?`, from).map((x) => x.id);
    items.inAsg = db.all(`SELECT x.id, x.doc_id FROM doc_incoming_assignees x JOIN doc_incoming i ON i.id = x.doc_id
                          WHERE i.deleted_at IS NULL AND i.status = 'processing' AND x.user_id = ? AND x.role IN ('main','collab','handler')
                            AND NOT EXISTS (SELECT 1 FROM doc_incoming_assignees y WHERE y.doc_id = x.doc_id AND y.user_id = ? AND y.role = x.role)`, from, to);
    if (toCanDirect) items.inLead = db.all(`SELECT id FROM doc_incoming WHERE deleted_at IS NULL AND status = 'pending_direction' AND leader_id = ?`, from).map((x) => x.id);
    items.outDraft = db.all(`SELECT id FROM doc_outgoing WHERE deleted_at IS NULL AND status IN ('draft','returned','reviewing','signing') AND drafter_id = ?`, from).map((x) => x.id);
    items.outReview = db.all(`SELECT id FROM doc_outgoing WHERE deleted_at IS NULL AND status IN ('draft','returned','reviewing') AND reviewer_id = ?`, from).map((x) => x.id);
    for (const o of db.all(`SELECT * FROM doc_outgoing WHERE deleted_at IS NULL AND status IN ('draft','returned','reviewing','signing') AND signer_id = ?`, from)) {
      try { svc.checkSigner(o.type_code, o.sign_mode, to); items.outSign.push(o.id); } catch (_) { /* người nhận không đúng thẩm quyền ký → bỏ qua */ }
    }
    items.intDraft = db.all(`SELECT id FROM doc_internal WHERE deleted_at IS NULL AND status IN ('draft','returned','pending') AND drafter_id = ?`, from).map((x) => x.id);
    if (hasTable('doc_number_reservations')) items.res = db.all(`SELECT id FROM doc_number_reservations WHERE deleted_at IS NULL AND status IN ('pending','approved') AND requested_by = ?`, from).map((x) => x.id);
    const inDocs = new Set([...items.inMain, ...items.inAsg.map((x) => x.doc_id), ...items.inLead]);
    const outDocs = new Set([...items.outDraft, ...items.outReview, ...items.outSign]);
    const count = inDocs.size + outDocs.size + items.intDraft.length + items.res.length;
    const label = `Văn bản: ${inDocs.size} văn bản đến đang xử lý/chờ chỉ đạo, ${outDocs.size} dự thảo văn bản đi, ${items.intDraft.length} dự thảo nội bộ, ${items.res.length} yêu cầu giữ số`;
    if (dryRun || !count) return { label, count };
    const t = now();
    const fromName = svc.nameOf(from);
    db.tx(() => {
      for (const id of items.inMain) db.run('UPDATE doc_incoming SET main_user_id = ?, updated_at = ? WHERE id = ?', to, t, id);
      for (const x of items.inAsg) db.run('UPDATE doc_incoming_assignees SET user_id = ? WHERE id = ?', to, x.id);
      for (const id of items.inLead) db.run('UPDATE doc_incoming SET leader_id = ?, updated_at = ? WHERE id = ?', to, t, id);
      for (const id of inDocs) svc.hist('in', id, actorId || null, 'handover', `bàn giao từ ${fromName} sang ${toUser.full_name}`);
      for (const id of items.outDraft) db.run('UPDATE doc_outgoing SET drafter_id = ?, updated_at = ? WHERE id = ?', to, t, id);
      for (const id of items.outReview) db.run('UPDATE doc_outgoing SET reviewer_id = CASE WHEN ? = drafter_id OR ? = signer_id THEN NULL ELSE ? END, updated_at = ? WHERE id = ?', to, to, to, t, id);
      for (const id of items.outSign) db.run('UPDATE doc_outgoing SET signer_id = ?, updated_at = ? WHERE id = ?', to, t, id);
      for (const id of outDocs) svc.hist('out', id, actorId || null, 'handover', `bàn giao từ ${fromName} sang ${toUser.full_name}`);
      for (const id of items.intDraft) { db.run('UPDATE doc_internal SET drafter_id = ?, updated_at = ? WHERE id = ?', to, t, id); svc.hist('internal', id, actorId || null, 'handover', `bàn giao từ ${fromName} sang ${toUser.full_name}`); }
      for (const id of items.res) db.run('UPDATE doc_number_reservations SET requested_by = ?, updated_at = ? WHERE id = ?', to, t, id);
    });
    notify.send([to], { type: 'doc.handover', title: `Bạn được bàn giao ${count} mục văn bản của ${fromName}`, body: label, link: '/docs/incoming?scope=todo', actorId: actorId || null });
    return { label, count };
  }

  Object.assign(svc, {
    SECURE, SECURE_BASE, canSetup, secretTerms, defaultSecretUntil, marksOf, normMarks, getDoc, canViewDoc, syncSecureFiles, countFiles, secureFileList, secureFileOf, canSecretOriginal,
    validityOf, validityWhere, docRef, relationsOf, canManageLinks, addRelation, removeRelation, applyPendingRelations, linkOptions,
    tags, tagsOf, setTags, tagWhere, customFields, normCustom, customOf, extraSearch, advFilters, tagNamesSql, decorateExt,
    getRes, suggestNumber, numberTaken, symbolReserved, normResInput, allocateReservation, reserveNumber, getReservation,
    markReservationUsed, cancelReservation, pubRes, resLabel, canIssueKind, resIssuer, canSeeRes, issuersOf, numberOutgoing, handover,
  });
  return svc;
}

module.exports = { extendService, SECURE, SECURE_BASE, ENTITY_KIND };
