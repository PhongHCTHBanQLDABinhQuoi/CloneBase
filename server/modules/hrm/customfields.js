'use strict';
/**
 * TRƯỜNG TÙY CHỈNH CỦA HỒ SƠ: người quản lý nhân sự định nghĩa nhóm, kiểu (văn bản, số, ngày, chọn một, chọn nhiều, có/không),
 * bắt buộc, cờ nhạy cảm (chỉ HR có đúng quyền và chính chủ xem). Giá trị hiển thị trong hồ sơ, dùng để lọc danh sách và xuất trích ngang.
 */
const { ah, validate, badRequest, notFound, toInt } = require('../../core/http');

const SCHEMA = {
  label: { type: 'string', required: true, max: 200, label: 'Tên trường' },
  group_name: { type: 'string', max: 120, label: 'Nhóm' },
  field_type: { type: 'enum', values: ['text', 'number', 'date', 'select', 'multiselect', 'bool'], required: true, label: 'Kiểu dữ liệu' },
  options: { type: 'array', label: 'Danh sách lựa chọn' },
  required: { type: 'bool', label: 'Bắt buộc' },
  sensitive: { type: 'bool', label: 'Nhạy cảm' },
  help: { type: 'string', max: 500, label: 'Hướng dẫn' },
  sort_order: { type: 'int', min: 0, max: 9999, label: 'Thứ tự' },
  active: { type: 'bool', label: 'Đang dùng' },
};

function cleanOptions(d, type) {
  if (!['select', 'multiselect'].includes(type)) return null;
  const opts = [...new Set((d.options || []).map((x) => String(x).trim()).filter(Boolean))].slice(0, 200);
  if (!opts.length) throw badRequest('Kiểu chọn cần có ít nhất một lựa chọn');
  return JSON.stringify(opts);
}

function routes(r, ctx, H) {
  const { db, audit } = ctx;
  const { svc, needManage, T } = H;

  r.get('/custom-fields', (req, res) => {
    const all = req.query.all === '1' && svc.canManage(req.user);
    const rows = svc.customFields({ all }).map((f) => ({
      ...f, value_count: db.value('SELECT COUNT(*) FROM hrm_custom_values WHERE field_id = ?', f.id),
    }));
    res.json({ rows, types: svc.CF_TYPES });
  });
  r.post('/custom-fields', ah(async (req, res) => {
    needManage(req);
    const d = validate(req.body, SCHEMA);
    const options = cleanOptions(d, d.field_type);
    const id = db.insert('hrm_custom_fields', {
      label: d.label, group_name: d.group_name || null, field_type: d.field_type, options, required: d.required ? 1 : 0, sensitive: d.sensitive ? 1 : 0,
      help: d.help || null, sort_order: d.sort_order || 0, active: d.active === 0 ? 0 : 1, created_by: req.user.id, created_at: T(), updated_at: T(),
    });
    audit.log(req, 'hrm.custom_field.create', 'hrm_custom_field', id, `Thêm trường tùy chỉnh: ${d.label}`);
    res.json({ id });
  }));
  r.put('/custom-fields/:rid', ah(async (req, res) => {
    needManage(req);
    const f = svc.customField(toInt(req.params.rid));
    if (!f) throw notFound('Không tìm thấy trường tùy chỉnh');
    const d = validate(req.body, SCHEMA, { partial: true });
    const type = d.field_type || f.field_type;
    if (d.field_type && d.field_type !== f.field_type && db.value('SELECT COUNT(*) FROM hrm_custom_values WHERE field_id = ?', f.id)) {
      throw badRequest('Trường đã có dữ liệu: không đổi được kiểu dữ liệu. Hãy tạo trường mới.');
    }
    const upd = { ...d, updated_at: T() };
    if (d.options !== undefined || d.field_type) upd.options = cleanOptions({ options: d.options !== undefined ? d.options : f.options }, type);
    else delete upd.options;
    db.update('hrm_custom_fields', f.id, upd);
    audit.log(req, 'hrm.custom_field.update', 'hrm_custom_field', f.id, `Sửa trường tùy chỉnh: ${d.label || f.label}`);
    res.json({ ok: true });
  }));
  r.delete('/custom-fields/:rid', ah(async (req, res) => {
    needManage(req);
    const f = svc.customField(toInt(req.params.rid));
    if (!f) throw notFound('Không tìm thấy trường tùy chỉnh');
    db.tx(() => {
      db.update('hrm_custom_fields', f.id, { deleted_at: T(), active: 0, updated_at: T() });
    });
    audit.log(req, 'hrm.custom_field.delete', 'hrm_custom_field', f.id, `Xóa trường tùy chỉnh: ${f.label}`);
    res.json({ ok: true });
  }));
}

module.exports = { routes };
