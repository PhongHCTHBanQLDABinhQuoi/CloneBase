'use strict';
/**
 * SINH VĂN BẢN TỪ MẪU WORD (.docx): quản lý tải mẫu (hợp đồng làm việc, HĐLĐ, quyết định…), xem danh sách biến hợp lệ,
 * kiểm tra biến chưa hỗ trợ trong mẫu, tạo văn bản cho một người hoặc hàng loạt (gói .zip), lưu tệp vào hồ sơ (Giấy tờ, Tệp khác),
 * tên tệp theo mã và tên nhân sự. Cú pháp mẫu: {{bien}}, bảng lặp {{#nguoi_phu_thuoc}}…{{/nguoi_phu_thuoc}} trong MỘT dòng bảng.
 * Biến nhạy cảm (CCCD, BHXH, MST, tài khoản) chỉ được điền khi người tạo có ĐÚNG quyền hrm.manage.
 */
const fs = require('fs');
const { ah, validate, badRequest, notFound, toInt, now, today, unaccent } = require('../../core/http');
const { renderDocx, listPlaceholders } = require('../../lib/docx-template');
const { createZip, readZip } = require('../../lib/zip');
const { inList } = require('./service');

const TPL_KINDS = { hdlv: 'Hợp đồng làm việc', hdld: 'Hợp đồng lao động', quyet_dinh: 'Quyết định', xac_nhan: 'Giấy xác nhận', khac: 'Văn bản khác' };
const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

/** [biến, mô tả, nhóm, nhạy cảm] */
const VARS = [
  ['ho_ten', 'Họ và tên', 'Cá nhân'], ['ho_ten_hoa', 'Họ và tên (chữ in hoa)', 'Cá nhân'], ['ma_nv', 'Mã nhân sự (mã nhân viên hoặc tên đăng nhập)', 'Cá nhân'],
  ['ngay_sinh', 'Ngày sinh (dd/mm/yyyy)', 'Cá nhân'], ['gioi_tinh', 'Giới tính', 'Cá nhân'], ['ong_ba', 'Ông / Bà (theo giới tính)', 'Cá nhân'],
  ['noi_sinh', 'Nơi sinh', 'Cá nhân'], ['que_quan', 'Quê quán', 'Cá nhân'], ['dan_toc', 'Dân tộc', 'Cá nhân'], ['ton_giao', 'Tôn giáo', 'Cá nhân'],
  ['dia_chi', 'Nơi thường trú', 'Cá nhân'], ['cho_o', 'Chỗ ở hiện nay', 'Cá nhân'], ['dien_thoai', 'Điện thoại', 'Cá nhân'], ['email', 'Thư điện tử', 'Cá nhân'],
  ['cccd', 'Số CCCD', 'Giấy tờ (nhạy cảm)', true], ['ngay_cap', 'Ngày cấp CCCD', 'Giấy tờ (nhạy cảm)', true], ['noi_cap', 'Nơi cấp CCCD', 'Giấy tờ (nhạy cảm)', true],
  ['so_bhxh', 'Mã số BHXH', 'Giấy tờ (nhạy cảm)', true], ['mst', 'Mã số thuế cá nhân', 'Giấy tờ (nhạy cảm)', true],
  ['so_tai_khoan', 'Số tài khoản ngân hàng', 'Giấy tờ (nhạy cảm)', true], ['ngan_hang', 'Ngân hàng, chi nhánh', 'Giấy tờ (nhạy cảm)', true],
  ['phong', 'Phòng', 'Công việc'], ['chuc_vu', 'Chức vụ', 'Công việc'], ['chuc_danh', 'Chức danh', 'Công việc'],
  ['vi_tri', 'Vị trí việc làm', 'Công việc'], ['ma_vi_tri', 'Mã vị trí việc làm', 'Công việc'], ['loai_nhan_su', 'Loại nhân sự', 'Công việc'],
  ['chuc_danh_nghe_nghiep', 'Chức danh nghề nghiệp / ngạch', 'Công việc'], ['hang', 'Hạng chức danh nghề nghiệp (theo vị trí)', 'Công việc'], ['ma_ngach', 'Mã ngạch / mã CDNN', 'Công việc'],
  ['bac', 'Bậc lương', 'Công việc'], ['he_so', 'Hệ số lương', 'Công việc'], ['ngay_huong_bac', 'Ngày hưởng bậc hiện tại', 'Công việc'],
  ['phu_cap_chuc_vu', 'Phụ cấp chức vụ (hệ số)', 'Công việc'], ['tnvk', 'Phụ cấp thâm niên vượt khung (%)', 'Công việc'],
  ['trinh_do', 'Trình độ chuyên môn', 'Công việc'], ['chuyen_nganh', 'Chuyên ngành', 'Công việc'], ['ngay_tuyen_dung', 'Ngày tuyển dụng', 'Công việc'], ['ngay_vao_lam', 'Ngày vào làm', 'Công việc'],
  ['so_hop_dong', 'Số hợp đồng hiện hành', 'Hợp đồng'], ['loai_hop_dong', 'Loại hợp đồng hiện hành', 'Hợp đồng'], ['hd_tu_ngay', 'Hợp đồng từ ngày', 'Hợp đồng'], ['hd_den_ngay', 'Hợp đồng đến ngày', 'Hợp đồng'],
  ['so_quyet_dinh', 'Số quyết định (nhập khi tạo hoặc lấy từ quyết định)', 'Văn bản'], ['ngay_ky', 'Ngày ký', 'Văn bản'], ['ngay_hieu_luc', 'Ngày hiệu lực', 'Văn bản'],
  ['den_ngay', 'Đến ngày', 'Văn bản'], ['noi_dung', 'Nội dung', 'Văn bản'], ['loai_quyet_dinh', 'Loại quyết định', 'Văn bản'],
  ['phong_moi', 'Phòng mới (theo quyết định)', 'Văn bản'], ['chuc_vu_moi', 'Chức vụ mới', 'Văn bản'], ['vi_tri_moi', 'Vị trí việc làm mới', 'Văn bản'],
  ['bac_moi', 'Bậc lương mới', 'Văn bản'], ['he_so_moi', 'Hệ số lương mới', 'Văn bản'], ['tnvk_moi', '% thâm niên vượt khung mới', 'Văn bản'],
  ['hinh_thuc', 'Hình thức khen thưởng / kỷ luật', 'Văn bản'], ['ly_do', 'Lý do / thành tích', 'Văn bản'],
  ['co_quan', 'Tên cơ quan', 'Chung'], ['co_quan_cap_tren', 'Cơ quan cấp trên', 'Chung'], ['dia_chi_co_quan', 'Địa chỉ cơ quan', 'Chung'], ['dien_thoai_co_quan', 'Điện thoại cơ quan', 'Chung'],
  ['giam_doc', 'Họ tên Giám đốc', 'Chung'], ['ngay_hom_nay', 'Ngày lập văn bản (dd/mm/yyyy)', 'Chung'], ['ngay', 'Ngày (số)', 'Chung'], ['thang', 'Tháng (số)', 'Chung'], ['nam', 'Năm', 'Chung'],
];
const LOOPS = [
  ['nguoi_phu_thuoc', 'Bảng người phụ thuộc: {{stt}}, {{ho_ten}}, {{quan_he}}, {{ngay_sinh}}, {{giam_tru}}'],
  ['qua_trinh', 'Bảng quá trình công tác: {{stt}}, {{tu_ngay}}, {{den_ngay}}, {{don_vi}}, {{chuc_vu}}, {{so_quyet_dinh}}'],
  ['dien_bien_luong', 'Bảng diễn biến lương: {{stt}}, {{ngay_huong}}, {{ngach}}, {{bac}}, {{he_so}}, {{so_quyet_dinh}}'],
];
const LOOP_KEYS = { nguoi_phu_thuoc: ['stt', 'ho_ten', 'quan_he', 'ngay_sinh', 'giam_tru'], qua_trinh: ['stt', 'tu_ngay', 'den_ngay', 'don_vi', 'chuc_vu', 'so_quyet_dinh'], dien_bien_luong: ['stt', 'ngay_huong', 'ngach', 'bac', 'he_so', 'so_quyet_dinh'] };
const SENSITIVE_VARS = VARS.filter((v) => v[3]).map((v) => v[0]);

const slug = (s) => unaccent(String(s || '')).replace(/[^a-z0-9]+/gi, ' ').trim().split(/\s+/).filter(Boolean).map((w) => w[0].toUpperCase() + w.slice(1)).join('_');
const fmtNum = (n, d = 2) => (n === null || n === undefined || n === '' ? '' : Number(n).toLocaleString('vi-VN', { minimumFractionDigits: 0, maximumFractionDigits: d }));

function extend(ctx, svc) {
  const { db, settings } = ctx;

  /** Dữ liệu điền mẫu cho một nhân sự. withSensitive: điền biến nhạy cảm. dec: quyết định (nếu sinh từ quyết định). extra: biến nhập tay. */
  function buildData(uid, { withSensitive = false, dec = null, extra = {} } = {}) {
    const u = svc.userRow(uid);
    if (!u) throw notFound('Không tìm thấy nhân sự');
    const p = svc.profileRow(uid);
    const jp = svc.jobPosition(p.job_position_id);
    const c = svc.currentContract(uid);
    const td = today();
    const D = svc.fmtD;
    const data = {
      ho_ten: u.full_name, ho_ten_hoa: String(u.full_name || '').toLocaleUpperCase('vi-VN'), ma_nv: svc.codeOf(u),
      ngay_sinh: D(u.birth_date), gioi_tinh: u.gender || '', ong_ba: u.gender === 'Nữ' ? 'Bà' : u.gender === 'Nam' ? 'Ông' : 'Ông/Bà',
      noi_sinh: p.birth_place, que_quan: p.hometown, dan_toc: p.ethnicity, ton_giao: p.religion, dia_chi: p.permanent_address, cho_o: p.current_address,
      dien_thoai: u.phone, email: u.email,
      phong: u.department_name, chuc_vu: u.title, chuc_danh: u.position_name, vi_tri: jp ? jp.name : p.job_position, ma_vi_tri: jp ? jp.code : '',
      loai_nhan_su: svc.STAFF_TYPES[p.staff_type] || '', chuc_danh_nghe_nghiep: p.rank_title || (jp && jp.rank_title) || '', hang: jp ? jp.rank_grade || '' : '',
      ma_ngach: p.rank_code || (jp && jp.rank_code) || '', bac: p.salary_step ?? '', he_so: fmtNum(p.salary_coef), ngay_huong_bac: D(p.step_date),
      phu_cap_chuc_vu: fmtNum(p.position_allowance), tnvk: p.seniority_pct ? fmtNum(p.seniority_pct, 0) : '',
      trinh_do: p.education_level, chuyen_nganh: p.major, ngay_tuyen_dung: D(p.recruited_at), ngay_vao_lam: D(u.joined_at),
      so_hop_dong: c ? c.contract_no : '', loai_hop_dong: c ? c.contract_type : '', hd_tu_ngay: c ? D(c.start_date) : '', hd_den_ngay: c ? D(c.end_date) : '',
      co_quan: settings.get('org.name', ''), co_quan_cap_tren: settings.get('org.parent', ''), dia_chi_co_quan: settings.get('org.address', ''), dien_thoai_co_quan: settings.get('org.phone', ''),
      giam_doc: (() => { const g = ctx.rbac.directorId(); return g ? (db.get('SELECT full_name FROM users WHERE id = ?', g) || {}).full_name || '' : ''; })(),
      ngay_hom_nay: D(td), ngay: td.slice(8, 10), thang: td.slice(5, 7), nam: td.slice(0, 4),
      so_quyet_dinh: '', ngay_ky: '', ngay_hieu_luc: '', den_ngay: '', noi_dung: '', loai_quyet_dinh: '',
      phong_moi: '', chuc_vu_moi: '', vi_tri_moi: '', bac_moi: '', he_so_moi: '', tnvk_moi: '', hinh_thuc: '', ly_do: '',
      qua_trinh: db.all('SELECT * FROM hrm_work_history WHERE user_id = ? AND deleted_at IS NULL ORDER BY from_date, id', uid)
        .map((w) => ({ tu_ngay: D(w.from_date), den_ngay: w.to_date ? D(w.to_date) : 'nay', don_vi: w.unit, chuc_vu: w.position, so_quyet_dinh: w.decision_no })),
      dien_bien_luong: db.all('SELECT * FROM hrm_salary_history WHERE user_id = ? AND deleted_at IS NULL ORDER BY effective_date, id', uid)
        .map((s) => ({ ngay_huong: D(s.effective_date), ngach: s.rank_title, bac: s.step ?? '', he_so: fmtNum(s.coef), so_quyet_dinh: s.decision_no })),
      // Thông tin gia đình là dữ liệu nhạy cảm: chỉ nạp khi người tạo văn bản có ĐÚNG quyền hrm.manage (như 7 biến nhạy cảm bên dưới).
      nguoi_phu_thuoc: withSensitive ? db.all('SELECT * FROM hrm_dependents WHERE user_id = ? AND deleted_at IS NULL ORDER BY dob, id', uid)
        .map((x) => ({ ho_ten: x.full_name, quan_he: x.relation, ngay_sinh: D(x.dob), giam_tru: x.is_tax_dependent ? 'Có' : 'Không' })) : [],
    };
    for (const k of SENSITIVE_VARS) data[k] = '';
    if (withSensitive) {
      Object.assign(data, { cccd: p.id_number, ngay_cap: D(p.id_issue_date), noi_cap: p.id_issue_place, so_bhxh: p.social_insurance_no, mst: p.tax_code, so_tai_khoan: p.bank_account, ngan_hang: p.bank_name });
    }
    // Trường tùy chỉnh: {{tt_<id>}} (trường nhạy cảm chỉ khi có quyền)
    for (const f of svc.customValues(uid, { withSensitive })) {
      let v = f.value;
      if (Array.isArray(v)) v = v.join(', ');
      else if (f.field_type === 'bool') v = v === 1 ? 'Có' : v === 0 ? 'Không' : '';
      else if (f.field_type === 'date') v = D(v);
      data[`tt_${f.id}`] = v ?? '';
    }
    if (dec) {
      const ch = svc.parseJson(dec.changes, {});
      const k = (svc.DECISION_KINDS || {})[dec.kind] || {};
      Object.assign(data, {
        so_quyet_dinh: dec.decision_no || '', ngay_ky: D(dec.signed_date), ngay_hieu_luc: D(dec.effective_date), den_ngay: D(dec.end_date), noi_dung: dec.content || '',
        loai_quyet_dinh: k.label || '',
        phong_moi: ch.department_id ? (db.get('SELECT name FROM departments WHERE id = ?', ch.department_id) || {}).name || '' : '',
        chuc_vu_moi: ch.title || (ch.position_id ? (db.get('SELECT name FROM positions WHERE id = ?', ch.position_id) || {}).name || '' : ''),
        vi_tri_moi: ch.job_position_id ? (svc.jobPosition(ch.job_position_id) || {}).name || '' : '',
        bac_moi: ch.salary_step ?? '', he_so_moi: fmtNum(ch.salary_coef), tnvk_moi: ch.seniority_pct !== undefined ? fmtNum(ch.seniority_pct, 0) : '',
        hinh_thuc: ch.reward_form || '', ly_do: ch.reward_reason || '',
      });
    }
    for (const [k, v] of Object.entries(extra || {})) {
      if (!/^[a-z_][a-z0-9_]{0,40}$/.test(k) || SENSITIVE_VARS.includes(k) || Array.isArray(data[k])) continue;
      if (v === null || v === undefined || v === '') continue;
      data[k] = /^\d{4}-\d{2}-\d{2}$/.test(String(v)) ? D(v) : String(v).slice(0, 2000);
    }
    for (const [k, v] of Object.entries(data)) if (v === null || v === undefined) data[k] = '';
    return { data, user: u };
  }

  const validKeys = () => {
    const s = new Set(VARS.map((v) => v[0]));
    for (const f of svc.customFields({ all: true })) s.add(`tt_${f.id}`);
    for (const [loop, keys] of Object.entries(LOOP_KEYS)) { s.add(`#${loop}`); for (const k of keys) s.add(k); }
    return s;
  };
  /** Biến trong mẫu chưa được hỗ trợ (sẽ để trống khi tạo văn bản). */
  const unknownVars = (placeholders) => { const ok = validKeys(); return (placeholders || []).filter((k) => !ok.has(k)); };

  Object.assign(svc, { templateData: buildData, templateUnknownVars: unknownVars, TEMPLATE_VARS: VARS, TEMPLATE_LOOPS: LOOPS });
}

function routes(r, ctx, H) {
  const { db, audit } = ctx;
  const { svc, needManage, T } = H;

  const readFileBuf = (fileId) => {
    const f = db.get('SELECT * FROM files WHERE id = ? AND deleted_at IS NULL', fileId);
    if (!f) throw notFound('Không tìm thấy tệp mẫu');
    return { f, buf: fs.readFileSync(ctx.files.absPath(f)) };
  };
  const checkDocx = (buf) => {
    let files;
    try { files = readZip(buf); } catch (e) { throw badRequest('Tệp không phải tài liệu Word (.docx) hợp lệ'); }
    if (!files.has('word/document.xml')) throw badRequest('Tệp không phải tài liệu Word (.docx) hợp lệ');
    return listPlaceholders(buf);
  };
  const getTpl = (id) => db.get('SELECT * FROM hrm_doc_templates WHERE id = ? AND deleted_at IS NULL', id);
  const present = (t) => {
    const ph = svc.parseJson(t.placeholders, []);
    const f = t.file_id ? db.get('SELECT id, original_name, size FROM files WHERE id = ? AND deleted_at IS NULL', t.file_id) : null;
    return { ...t, placeholders: ph, unknown: svc.templateUnknownVars(ph), kind_label: TPL_KINDS[t.kind] || t.kind, file: f };
  };

  r.get('/templates/variables', (req, res) => {
    needManage(req);
    res.json({
      vars: [...VARS.map(([key, label, group, sensitive]) => ({ key, label, group, sensitive: !!sensitive })),
        ...svc.customFields().map((f) => ({ key: `tt_${f.id}`, label: f.label, group: 'Trường tùy chỉnh', sensitive: !!f.sensitive }))],
      loops: LOOPS.map(([key, label]) => ({ key, label })), kinds: TPL_KINDS,
      syntax: 'Gõ {{ten_bien}} vào mẫu Word. Bảng lặp: đặt {{#nguoi_phu_thuoc}} ở ô đầu và {{/nguoi_phu_thuoc}} ở ô cuối của MỘT dòng bảng.',
    });
  });
  r.get('/templates', (req, res) => {
    needManage(req);
    const all = req.query.all === '1';
    res.json(db.all(`SELECT * FROM hrm_doc_templates WHERE deleted_at IS NULL ${all ? '' : 'AND active = 1'} ORDER BY kind, name`).map(present));
  });
  r.get('/templates/:rid', (req, res) => {
    needManage(req);
    const t = getTpl(toInt(req.params.rid));
    if (!t) throw notFound('Không tìm thấy mẫu văn bản');
    res.json(present(t));
  });
  const SCHEMA = {
    name: { type: 'string', required: true, max: 200, label: 'Tên mẫu' },
    kind: { type: 'enum', values: Object.keys(TPL_KINDS), required: true, label: 'Loại văn bản' },
    description: { type: 'string', max: 2000, label: 'Mô tả' },
    file_id: { type: 'int', min: 1, label: 'Tệp mẫu .docx' },
    active: { type: 'bool' },
  };
  r.post('/templates', ah(async (req, res) => {
    needManage(req);
    const d = validate(req.body, { ...SCHEMA, file_id: { ...SCHEMA.file_id, required: true } });
    const { f, buf } = readFileBuf(d.file_id);
    if (f.uploaded_by !== req.user.id || f.entity) throw badRequest('Tệp mẫu không hợp lệ (hãy tải tệp lên lại)');
    const ph = checkDocx(buf);
    const id = db.tx(() => {
      const nid = db.insert('hrm_doc_templates', { name: d.name, kind: d.kind, description: d.description || null, file_id: f.id, placeholders: JSON.stringify(ph), active: d.active === 0 ? 0 : 1, created_by: req.user.id, created_at: T(), updated_at: T() });
      svc.attachOwn(req.user, [f.id], 'hrm_template', nid);
      return nid;
    });
    audit.log(req, 'hrm.template.create', 'hrm_template', id, `Thêm mẫu văn bản: ${d.name}`);
    res.json({ id, placeholders: ph, unknown: svc.templateUnknownVars(ph) });
  }));
  r.put('/templates/:rid', ah(async (req, res) => {
    needManage(req);
    const t = getTpl(toInt(req.params.rid));
    if (!t) throw notFound('Không tìm thấy mẫu văn bản');
    const d = validate(req.body, SCHEMA, { partial: true });
    const upd = { ...d, updated_at: T() };
    if (d.file_id && d.file_id !== t.file_id) {
      const { f, buf } = readFileBuf(d.file_id);
      if (f.uploaded_by !== req.user.id || f.entity) throw badRequest('Tệp mẫu không hợp lệ (hãy tải tệp lên lại)');
      upd.placeholders = JSON.stringify(checkDocx(buf));
      db.tx(() => {
        if (t.file_id) db.run(`UPDATE files SET deleted_at = ?, deleted_by = ? WHERE id = ? AND entity = 'hrm_template'`, T(), req.user.id, t.file_id);
        svc.attachOwn(req.user, [f.id], 'hrm_template', t.id);
      });
    } else delete upd.file_id;
    db.update('hrm_doc_templates', t.id, upd);
    audit.log(req, 'hrm.template.update', 'hrm_template', t.id, `Sửa mẫu văn bản: ${d.name || t.name}`);
    res.json({ ok: true });
  }));
  r.delete('/templates/:rid', ah(async (req, res) => {
    needManage(req);
    const t = getTpl(toInt(req.params.rid));
    if (!t) throw notFound('Không tìm thấy mẫu văn bản');
    db.update('hrm_doc_templates', t.id, { deleted_at: T(), updated_at: T() });
    audit.log(req, 'hrm.template.delete', 'hrm_template', t.id, `Xóa mẫu văn bản: ${t.name}`);
    res.json({ ok: true });
  }));

  /**
   * Tạo văn bản: { user_ids: [...] | decision_id, extra: { bien: giá trị }, save: true/false }.
   * Một người → tệp .docx; nhiều người → gói .zip (mỗi người một tệp). save → lưu từng tệp vào hồ sơ (Giấy tờ, Tệp khác).
   * Trả { file_id, name } — tải về qua /api/files/:id (tệp không lưu hồ sơ chỉ người tạo tải được, tự dọn sau 2 ngày).
   */
  r.post('/templates/:rid/generate', ah(async (req, res) => {
    needManage(req);
    const t = getTpl(toInt(req.params.rid));
    if (!t || !t.active) throw notFound('Không tìm thấy mẫu văn bản đang dùng');
    const d = validate(req.body, {
      user_ids: { type: 'array', of: 'int', label: 'Nhân sự' }, decision_id: { type: 'int', min: 1, label: 'Quyết định' },
      extra: { type: 'json', label: 'Biến nhập thêm' }, save: { type: 'bool' },
    });
    let dec = null; let ids = d.user_ids || [];
    if (d.decision_id) {
      dec = svc.getDecision(d.decision_id);
      if (!dec) throw notFound('Không tìm thấy quyết định');
      ids = [dec.user_id];
    }
    ids = [...new Set(ids)];
    if (!ids.length) throw badRequest('Chưa chọn nhân sự');
    if (ids.length > 200) throw badRequest('Tối đa 200 người mỗi lần');
    const valid = db.all(`SELECT id FROM users WHERE deleted_at IS NULL AND id IN (${inList(ids)})`, ...ids).map((x) => x.id);
    if (valid.length !== ids.length) throw badRequest('Có nhân sự không tồn tại');
    const { buf: tplBuf } = readFileBuf(t.file_id);
    const withSensitive = svc.hasSensitive(req.user);
    const extra = d.extra && typeof d.extra === 'object' ? d.extra : {};
    const outs = [];
    const used = new Set();
    for (const uid of ids) {
      const { data, user } = svc.templateData(uid, { withSensitive, dec, extra });
      let doc;
      try { doc = renderDocx(tplBuf, data); } catch (e) { throw badRequest(`Không tạo được văn bản từ mẫu: ${e.message}`); }
      let name = `${slug(svc.codeOf(user)) || user.id}_${slug(user.full_name)}_${slug(t.name)}.docx`;
      let n = 2; while (used.has(name)) name = name.replace(/(_\d+)?\.docx$/, `_${n++}.docx`);
      used.add(name);
      outs.push({ uid, name, buf: doc, full_name: user.full_name });
    }
    let saved = 0;
    if (d.save) {
      db.tx(() => { for (const o of outs) { svc.storeBuffer(req.user, o.buf, o.name, DOCX_MIME, 'hrm_profile', o.uid); saved++; } });
    }
    let result;
    if (outs.length === 1) {
      const f = svc.storeBuffer(req.user, outs[0].buf, outs[0].name, DOCX_MIME);
      result = { file_id: f.id, name: f.original_name, count: 1 };
    } else {
      const zip = createZip(outs.map((o) => ({ name: o.name, data: o.buf })));
      const zname = `${slug(t.name)}_${today()}_${outs.length}_nguoi.zip`;
      const f = svc.storeBuffer(req.user, zip, zname, 'application/zip');
      result = { file_id: f.id, name: zname, count: outs.length };
    }
    audit.log(req, 'hrm.template.generate', 'hrm_template', t.id, `Tạo văn bản từ mẫu “${t.name}” cho ${outs.length} người${saved ? ', lưu vào hồ sơ' : ''}${dec ? ` (quyết định #${dec.id})` : ''}`, { user_ids: ids });
    res.json({ ...result, saved });
  }));
}

module.exports = { extend, routes, VARS, LOOPS, TPL_KINDS };
