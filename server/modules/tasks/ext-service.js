'use strict';
/**
 * Dịch vụ mở rộng phân hệ Công việc: mã công việc dễ đọc, trường tùy chỉnh theo dự án, phụ thuộc công việc
 * (FS/SS/FF/SF, trễ, chặn hoặc cảnh báo, tự dời ngày, phát hiện vòng lặp), nhãn, cấu hình chung, phát sự kiện.
 */
const { badRequest, forbidden, normDateTime, now, today } = require('../../core/http');

const FIELD_TYPES = {
  text: 'Văn bản ngắn', textarea: 'Văn bản dài', int: 'Số nguyên', decimal: 'Số thập phân', money: 'Tiền (đồng)',
  date: 'Ngày', datetime: 'Ngày giờ', select: 'Chọn một', multiselect: 'Chọn nhiều', checkbox: 'Ô đánh dấu',
  user: 'Người dùng', file: 'Tệp', heading: 'Tiêu đề nhóm',
};
/** Loại trường dùng làm điều kiện hiển thị / lọc danh sách. */
const CHOICE_TYPES = ['select', 'multiselect', 'checkbox'];
const DEP_TYPES = { FS: 'Kết thúc, rồi bắt đầu', SS: 'Cùng bắt đầu', FF: 'Cùng kết thúc', SF: 'Bắt đầu, rồi kết thúc' };
const LABEL_TONES = ['blue', 'green', 'orange', 'red', 'violet', 'cyan', 'gray'];
const STATUS_TEXT = { todo: 'Chưa thực hiện', doing: 'Đang thực hiện', review: 'Chờ duyệt kết quả', done: 'Hoàn thành', cancelled: 'Đã hủy' };

/** Cấu hình chung của phân hệ (lưu trong settings, có giá trị mặc định). */
const CONFIG_DEFAULTS = {
  code_prefix: 'CV',          // Tiền tố mã công việc: CV-000123
  require_due: false,         // Bắt buộc nhập hạn khi giao việc (mọi công việc giao trên giao diện, nhập Excel)
  require_description: false, // Bắt buộc nhập mô tả khi giao việc
  // Số giờ làm việc tiêu chuẩn một ngày (Bộ luật Lao động 2019, Điều 105: không quá 08 giờ/ngày) — dùng tính mức tải
  hours_per_day: 8,
  // Ngưỡng chỉ số tiến độ SPI: dưới ngưỡng này coi là chậm tiến độ (báo cáo tiến độ dự án)
  spi_warn: 0.9,
};

const pad = (n) => String(n).padStart(2, '0');
const ymdOf = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parseYmd = (s) => { const [y, m, d] = String(s).slice(0, 10).split('-').map(Number); return new Date(y, m - 1, d); };
/** Cộng n ngày lịch (giữ phần giờ nếu có). */
function shiftDate(s, n) {
  if (!s || !n) return s;
  const d = parseYmd(s); d.setDate(d.getDate() + n);
  return `${ymdOf(d)}${String(s).slice(10)}`;
}
const dayDiff = (a, b) => Math.round((parseYmd(b) - parseYmd(a)) / 86400000);
const isYmd = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''));
const parseJson = (s, def) => { if (s === null || s === undefined || s === '') return def; try { return JSON.parse(s); } catch { return def; } };

function makeExt(ctx, svc) {
  const { db, settings, files } = ctx;

  // ------------------------------------------------------------ Cấu hình, mã công việc
  function config() {
    const out = {};
    for (const [k, v] of Object.entries(CONFIG_DEFAULTS)) out[k] = settings.get(`tasks.${k}`, v);
    out.code_prefix = String(out.code_prefix || 'CV').replace(/[^A-Za-z0-9]/g, '').slice(0, 6) || 'CV';
    out.hours_per_day = Number(out.hours_per_day) > 0 ? Number(out.hours_per_day) : 8;
    out.spi_warn = Number(out.spi_warn) > 0 && Number(out.spi_warn) <= 1 ? Number(out.spi_warn) : 0.9;
    out.require_due = !!out.require_due; out.require_description = !!out.require_description;
    return out;
  }
  const codeOf = (id) => `${config().code_prefix}-${String(id).padStart(6, '0')}`;
  /** Nhận diện chuỗi tìm kiếm là mã công việc: "CV-000123", "cv123", "#123". Trả id hoặc null. */
  function parseCode(q) {
    const s = String(q || '').trim();
    let m = /^#\s*(\d{1,9})$/.exec(s);
    if (m) return Number(m[1]);
    m = /^([A-Za-z]{1,6})\s*-?\s*0*(\d{1,9})$/.exec(s);
    if (m && m[1].toUpperCase() === config().code_prefix.toUpperCase()) return Number(m[2]);
    return null;
  }

  // ------------------------------------------------------------ Sự kiện liên module
  /** Payload sự kiện tối thiểu, không chứa nội dung (mô tả, kết quả). */
  function eventPayload(t, actorId) {
    return {
      id: t.id, type: 'task', code: codeOf(t.id), title: t.title, actor_id: actorId || null, status: t.status,
      assignee_id: t.assignee_id, assigner_id: t.assigner_id, project_id: t.project_id || null, parent_id: t.parent_id || null,
      source_type: t.source_type || null, source_id: t.source_id || null, due_date: t.due_date || null, completed_at: t.completed_at || null,
    };
  }
  /**
   * Phát sự kiện SAU khi ghi CSDL thành công: hoãn sang vòng lặp kế tiếp (giao dịch db.tx đồng bộ đã COMMIT hoặc ROLLBACK),
   * đọc lại công việc; chỉ phát khi bản ghi còn tồn tại và thỏa điều kiện (VD trạng thái đã là 'done').
   */
  function emitLater(name, taskId, actorId, check = () => true) {
    if (!ctx.events) return;
    setImmediate(() => {
      try {
        const t = db.get('SELECT * FROM tasks WHERE id = ? AND deleted_at IS NULL', taskId);
        if (t && check(t)) ctx.events.emit(name, eventPayload(t, actorId));
      } catch (e) { console.error(`[tasks] phát sự kiện ${name}:`, e.message); }
    });
  }

  // ------------------------------------------------------------ Nhãn
  const labels = () => db.all('SELECT id, name, tone, description, created_by FROM task_labels WHERE deleted_at IS NULL ORDER BY name COLLATE NOCASE');
  const labelIdsOf = (taskId) => db.all('SELECT label_id FROM task_label_links WHERE task_id = ? ORDER BY label_id', taskId).map((r) => r.label_id);
  function setLabels(taskId, ids) {
    const valid = new Set(labels().map((l) => l.id));
    const want = [...new Set((ids || []).map(Number).filter((x) => valid.has(x)))];
    db.run('DELETE FROM task_label_links WHERE task_id = ?', taskId);
    for (const id of want) db.run('INSERT OR IGNORE INTO task_label_links (task_id, label_id) VALUES (?, ?)', taskId, id);
    return want;
  }

  // ------------------------------------------------------------ Trường tùy chỉnh
  function fieldRow(f) {
    return { ...f, options: parseJson(f.options, []), cond_values: parseJson(f.cond_values, []), required: !!f.required, show_in_list: !!f.show_in_list };
  }
  const fieldsOf = (projectId) => (projectId
    ? db.all('SELECT * FROM task_fields WHERE project_id = ? AND deleted_at IS NULL ORDER BY sort_order, id', projectId).map(fieldRow) : []);

  /** Chuẩn hóa giá trị một trường; '' / null / [] → null (xóa). Ném lỗi 400 khi sai kiểu. */
  function normFieldValue(f, v) {
    if (f.type === 'heading') return null;
    if (v === undefined || v === null || v === '' || (Array.isArray(v) && !v.length)) return null;
    const bad = (msg) => badRequest(`Trường "${f.name}": ${msg}`);
    switch (f.type) {
      case 'text': { const s = String(v).trim(); if (s.length > 500) throw bad('tối đa 500 ký tự'); return s || null; }
      case 'textarea': { const s = String(v).trim(); if (s.length > 20000) throw bad('quá dài'); return s || null; }
      case 'int': { const n = Number(String(v).replace(/\s/g, '')); if (!Number.isInteger(n)) throw bad('phải là số nguyên'); return String(n); }
      case 'decimal': case 'money': {
        const n = Number(String(v).replace(/\s/g, '').replace(/,(\d+)$/, '.$1'));
        if (!Number.isFinite(n)) throw bad('phải là số');
        if (f.type === 'money' && Math.abs(n) > 1e15) throw bad('giá trị quá lớn');
        return String(f.type === 'money' ? Math.round(n * 100) / 100 : n);
      }
      case 'date': { const s = String(v).slice(0, 10); if (!isYmd(s)) throw bad('ngày không hợp lệ'); return s; }
      case 'datetime': { try { const s = normDateTime(v); if (!/^\d{4}-\d{2}-\d{2}/.test(s)) throw new Error(); return s.length === 10 ? `${s} 00:00:00` : s; } catch { throw bad('ngày giờ không hợp lệ'); } }
      case 'select': { const s = String(v); if (!f.options.includes(s)) throw bad(`giá trị "${s}" không có trong danh sách`); return s; }
      case 'multiselect': {
        const arr = (Array.isArray(v) ? v : String(v).split(/[;,\n]/)).map((x) => String(x).trim()).filter(Boolean);
        for (const s of arr) if (!f.options.includes(s)) throw bad(`giá trị "${s}" không có trong danh sách`);
        const keep = f.options.filter((o) => arr.includes(o));
        return keep.length ? JSON.stringify(keep) : null;
      }
      case 'checkbox': return v === true || v === 1 || v === '1' || v === 'true' || v === 'on' ? '1' : '0';
      case 'user': {
        const id = Number(v);
        if (!Number.isInteger(id) || !db.get('SELECT 1 FROM users WHERE id = ? AND deleted_at IS NULL', id)) throw bad('người dùng không hợp lệ');
        return String(id);
      }
      case 'file': {
        const ids = (Array.isArray(v) ? v : [v]).map(Number).filter(Number.isInteger);
        return ids.length ? JSON.stringify([...new Set(ids)]) : null;
      }
      default: return null;
    }
  }
  /** Giá trị lưu (chuỗi) → giá trị trả về giao diện. */
  function parseFieldValue(f, s) {
    if (s === null || s === undefined) return null;
    switch (f.type) {
      case 'int': case 'decimal': case 'money': return Number(s);
      case 'checkbox': return s === '1';
      case 'user': return Number(s);
      case 'multiselect': case 'file': return parseJson(s, []);
      default: return s;
    }
  }
  /** Văn bản hiển thị (xuất Excel). */
  function fieldText(f, s) {
    if (s === null || s === undefined) return '';
    switch (f.type) {
      case 'checkbox': return s === '1' ? 'Có' : 'Không';
      case 'user': return svc.nameOf(Number(s));
      case 'multiselect': return parseJson(s, []).join(', ');
      case 'file': {
        const ids = parseJson(s, []);
        if (!ids.length) return '';
        return db.all(`SELECT original_name FROM files WHERE id IN (${ids.map(() => '?').join(',')}) AND deleted_at IS NULL`, ...ids).map((r) => r.original_name).join(', ');
      }
      case 'int': case 'decimal': case 'money': return Number(s);
      default: return s;
    }
  }
  /** Trường hiển thị theo điều kiện: values = { fieldId: chuỗi lưu }. Trả Set id trường đang hiển thị. */
  function visibleSet(fields, values) {
    const byId = new Map(fields.map((f) => [f.id, f]));
    const memo = new Map();
    const vis = (f, depth = 0) => {
      if (memo.has(f.id)) return memo.get(f.id);
      let ok = true;
      if (f.cond_field_id && depth < 20) {
        const parent = byId.get(f.cond_field_id);
        if (parent) {
          const pv = values[parent.id];
          let cur = [];
          if (parent.type === 'multiselect') cur = parseJson(pv, []);
          else if (parent.type === 'checkbox') cur = [pv === '1' ? '1' : '0'];
          else if (pv !== null && pv !== undefined) cur = [String(pv)];
          ok = vis(parent, depth + 1) && (f.cond_values || []).some((c) => cur.includes(String(c)));
        }
      }
      memo.set(f.id, ok);
      return ok;
    };
    return new Set(fields.filter((f) => vis(f)).map((f) => f.id));
  }
  const storedValues = (taskId) => Object.fromEntries(db.all('SELECT field_id, value FROM task_field_values WHERE task_id = ?', taskId).map((r) => [r.field_id, r.value]));

  /**
   * Kiểm tra giá trị trường tùy chỉnh trước khi ghi (dùng cho tạo mới, nhập Excel).
   * input: { fieldId: giáTrị }. Trả { values: {fieldId: chuỗi lưu}, missing: [tên trường bắt buộc còn trống] }.
   */
  function prepareFieldValues(projectId, input, base = {}) {
    const fields = fieldsOf(projectId);
    const values = { ...base };
    for (const f of fields) {
      if (f.type === 'heading') continue;
      const key = String(f.id);
      if (input && Object.prototype.hasOwnProperty.call(input, key)) values[f.id] = normFieldValue(f, input[key]);
    }
    const vis = visibleSet(fields, values);
    const missing = fields.filter((f) => f.required && f.type !== 'heading' && vis.has(f.id) && (values[f.id] === null || values[f.id] === undefined)).map((f) => f.name);
    for (const f of fields) if (!vis.has(f.id)) values[f.id] = null; // trường bị ẩn theo điều kiện: bỏ giá trị
    return { fields, values, missing };
  }

  /**
   * Ghi giá trị trường tùy chỉnh cho công việc. Tệp mới (do người dùng tải lên, chưa gắn) gắn vào thực thể 'task_cf'.
   * Trả danh sách tên trường thay đổi. enforceRequired=false khi chuyển dự án / thao tác hàng loạt.
   */
  function saveFieldValues(user, task, input, { enforceRequired = true } = {}) {
    if (!task.project_id) return [];
    const before = storedValues(task.id);
    const { fields, values, missing } = prepareFieldValues(task.project_id, input || {}, before);
    if (enforceRequired && missing.length) throw badRequest(`Chưa nhập trường bắt buộc: ${missing.join(', ')}`);
    const changed = [];
    for (const f of fields) {
      if (f.type === 'heading') continue;
      let v = values[f.id] ?? null;
      if (f.type === 'file' && v) {
        const ids = parseJson(v, []);
        const fresh = ids.filter((id) => !db.get(`SELECT 1 FROM files WHERE id = ? AND entity = 'task_cf' AND entity_id = ? AND deleted_at IS NULL`, id, task.id));
        if (fresh.length) files.attach(user, fresh, 'task_cf', task.id);
        const ok = ids.filter((id) => db.get(`SELECT 1 FROM files WHERE id = ? AND entity = 'task_cf' AND entity_id = ? AND deleted_at IS NULL`, id, task.id));
        v = ok.length ? JSON.stringify(ok) : null;
      }
      const old = before[f.id] ?? null;
      if (v === old) continue;
      if (v === null) db.run('DELETE FROM task_field_values WHERE task_id = ? AND field_id = ?', task.id, f.id);
      else {
        db.run(`INSERT INTO task_field_values (task_id, field_id, value, updated_at) VALUES (?, ?, ?, ?)
                ON CONFLICT(task_id, field_id) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`, task.id, f.id, v, now());
      }
      changed.push(f.name);
    }
    return changed;
  }
  /** Giá trị trường của nhiều công việc: Map taskId → { fieldId: giáTrịĐãParse }. */
  function valuesFor(taskIds, projectFields) {
    const out = new Map();
    if (!taskIds.length) return out;
    const byId = new Map(projectFields.map((f) => [f.id, f]));
    for (let i = 0; i < taskIds.length; i += 400) {
      const chunk = taskIds.slice(i, i + 400);
      for (const r of db.all(`SELECT task_id, field_id, value FROM task_field_values WHERE task_id IN (${chunk.map(() => '?').join(',')})`, ...chunk)) {
        const f = byId.get(r.field_id);
        if (!f) continue;
        if (!out.has(r.task_id)) out.set(r.task_id, {});
        out.get(r.task_id)[f.id] = parseFieldValue(f, r.value);
      }
    }
    return out;
  }
  /** Bỏ giá trị trường của dự án cũ khi công việc chuyển dự án. */
  function clearFieldValues(taskId) { db.run('DELETE FROM task_field_values WHERE task_id = ?', taskId); }

  // ------------------------------------------------------------ Phụ thuộc công việc
  const depRows = (where, ...p) => db.all(`SELECT d.*, a.title AS predecessor_title, a.status AS predecessor_status, a.start_date AS predecessor_start, a.due_date AS predecessor_due,
      b.title AS successor_title, b.status AS successor_status, b.start_date AS successor_start, b.due_date AS successor_due
    FROM task_dependencies d JOIN tasks a ON a.id = d.predecessor_id AND a.deleted_at IS NULL JOIN tasks b ON b.id = d.successor_id AND b.deleted_at IS NULL
    WHERE ${where} ORDER BY d.id`, ...p).map((d) => ({ ...d, predecessor_code: codeOf(d.predecessor_id), successor_code: codeOf(d.successor_id) }));
  const predecessorsOf = (taskId) => depRows('d.successor_id = ?', taskId);
  const successorsOf = (taskId) => depRows('d.predecessor_id = ?', taskId);
  const depsForIds = (ids) => {
    if (!ids.length) return [];
    const out = [];
    for (let i = 0; i < ids.length; i += 400) {
      const c = ids.slice(i, i + 400); const ph = c.map(() => '?').join(',');
      out.push(...depRows(`d.successor_id IN (${ph}) AND d.predecessor_id IN (${ph})`, ...c, ...c));
    }
    return out;
  };
  /** Thêm cạnh pred → succ có tạo vòng lặp không (đã có đường succ ⇒ pred). */
  function wouldCycle(predId, succId) {
    if (predId === succId) return true;
    const seen = new Set([succId]); const queue = [succId];
    while (queue.length) {
      const cur = queue.shift();
      for (const r of db.all('SELECT successor_id FROM task_dependencies WHERE predecessor_id = ?', cur)) {
        if (r.successor_id === predId) return true;
        if (!seen.has(r.successor_id)) { seen.add(r.successor_id); queue.push(r.successor_id); }
      }
      if (seen.size > 5000) return true;
    }
    return false;
  }
  const started = (s) => ['doing', 'review', 'done'].includes(s);
  /**
   * Kiểm tra thứ tự thực hiện khi bắt đầu (phase 'start') hoặc hoàn thành ('finish').
   * FS: việc trước phải hoàn thành mới được bắt đầu; SS: việc trước phải bắt đầu; FF: việc trước hoàn thành mới được hoàn thành;
   * SF: việc trước bắt đầu mới được hoàn thành. Việc trước đã hủy coi như thỏa mãn. Trả danh sách lỗi.
   */
  function orderViolations(t, phase) {
    const out = [];
    for (const d of predecessorsOf(t.id)) {
      const ps = d.predecessor_status;
      if (ps === 'cancelled') continue;
      const name = `${d.predecessor_code} "${d.predecessor_title}"`;
      if (d.type === 'FS' && ps !== 'done') out.push(`${name} chưa hoàn thành`);
      if (d.type === 'SS' && !started(ps)) out.push(`${name} chưa bắt đầu`);
      if (phase === 'finish') {
        if (d.type === 'FF' && ps !== 'done') out.push(`${name} chưa hoàn thành`);
        if (d.type === 'SF' && !started(ps)) out.push(`${name} chưa bắt đầu`);
      }
    }
    return [...new Set(out)];
  }
  /**
   * Áp dụng quy tắc phụ thuộc của dự án: chế độ 'block' → ném lỗi 400; 'warn' → trả danh sách cảnh báo (và ghi lịch sử).
   */
  function enforceOrder(user, t, phase) {
    if (!t.project_id) return [];
    const msgs = orderViolations(t, phase);
    if (!msgs.length) return [];
    const p = svc.getProject(t.project_id);
    const verb = phase === 'start' ? 'bắt đầu' : 'hoàn thành';
    if (p && p.dep_mode === 'block') throw badRequest(`Chưa thể ${verb} công việc theo thứ tự phụ thuộc: ${msgs.join('; ')}`);
    svc.hist(t.id, user.id, 'dep.warn', `${verb} khi chưa đúng thứ tự phụ thuộc: ${msgs.join('; ')}`);
    return msgs.map((m) => `Lưu ý thứ tự phụ thuộc: ${m}`);
  }
  /** Ngày sớm nhất mà việc sau phải tuân theo một phụ thuộc: { field: 'start'|'due', date: 'YYYY-MM-DD' } hoặc null. */
  function constraintOf(d, pred) {
    const lag = Number(d.lag_days) || 0;
    const pStart = pred.start_date ? String(pred.start_date).slice(0, 10) : null;
    const pDue = pred.due_date ? String(pred.due_date).slice(0, 10) : null;
    if (d.type === 'FS' && pDue) return { field: 'start', date: shiftDate(pDue, lag) };
    if (d.type === 'SS' && pStart) return { field: 'start', date: shiftDate(pStart, lag) };
    if (d.type === 'FF' && pDue) return { field: 'due', date: shiftDate(pDue, lag) };
    if (d.type === 'SF' && pStart) return { field: 'due', date: shiftDate(pStart, lag) };
    return null;
  }
  /** Cảnh báo ngày của một việc so với các việc trước (không chặn). */
  function dateViolations(t) {
    const out = [];
    for (const d of predecessorsOf(t.id)) {
      const pred = svc.get(d.predecessor_id);
      if (!pred) continue;
      const c = constraintOf(d, pred);
      if (!c) continue;
      const cur = c.field === 'start' ? (t.start_date || '').slice(0, 10) : (t.due_date || '').slice(0, 10);
      if (cur && cur < c.date) out.push(`${c.field === 'start' ? 'Ngày bắt đầu' : 'Hạn hoàn thành'} sớm hơn ${c.date.split('-').reverse().join('/')} theo phụ thuộc với ${d.predecessor_code}`);
    }
    return out;
  }
  /**
   * Tự dời ngày các việc sau (theo chuỗi phụ thuộc) khi dự án bật tùy chọn: chỉ dời về sau khi vi phạm ràng buộc,
   * giữ nguyên thời lượng; bỏ qua việc đã hoàn thành/đã hủy. Trả danh sách { id, code, title, days }.
   */
  function autoShift(user, taskId) {
    const t0 = svc.get(taskId);
    if (!t0 || !t0.project_id) return [];
    const p = svc.getProject(t0.project_id);
    if (!p || !p.dep_auto_shift) return [];
    const shifted = []; const queue = [taskId]; let guard = 0;
    while (queue.length && guard++ < 2000) {
      const pred = svc.get(queue.shift());
      if (!pred) continue;
      for (const d of db.all('SELECT * FROM task_dependencies WHERE predecessor_id = ?', pred.id)) {
        const succ = svc.get(d.successor_id);
        if (!succ || ['done', 'cancelled'].includes(succ.status)) continue;
        const c = constraintOf(d, pred);
        if (!c) continue;
        const cur = c.field === 'start' ? (succ.start_date || (succ.due_date || '').slice(0, 10)) : (succ.due_date || '').slice(0, 10);
        if (!cur || cur.slice(0, 10) >= c.date) continue;
        const days = dayDiff(cur, c.date);
        const upd = { updated_at: now() };
        if (succ.start_date) upd.start_date = shiftDate(succ.start_date, days);
        if (succ.due_date) { upd.due_date = shiftDate(succ.due_date, days); upd.reminded_at = null; }
        db.update('tasks', succ.id, upd);
        svc.hist(succ.id, user.id, 'auto_shift', `tự dời ${days} ngày theo công việc trước ${codeOf(pred.id)}`);
        shifted.push({ id: succ.id, code: codeOf(succ.id), title: succ.title, days });
        queue.push(succ.id);
      }
    }
    return shifted;
  }

  // ------------------------------------------------------------ Kiểm soát
  /** Công việc đã hoàn thành trong dự án bật "khóa kết quả" → chỉ quản lý dự án (và quản trị) được thay đổi. */
  function lockedFor(user, t) {
    if (!t || t.status !== 'done' || !t.project_id) return false;
    const p = svc.getProject(t.project_id);
    if (!p || !p.lock_result) return false;
    return !svc.canManageProject(user, p);
  }
  /** Bắt buộc hạn / mô tả theo cấu hình chung và theo dự án. */
  function checkRequired(data, projectId) {
    const cfg = config();
    const p = projectId ? svc.getProject(projectId) : null;
    const needDue = cfg.require_due || (p && p.require_due);
    const needDesc = cfg.require_description || (p && p.require_description);
    if (needDue && !data.due_date) throw badRequest('Cần nhập hạn hoàn thành (theo quy định của dự án/cơ quan)');
    if (needDesc && !String(data.description || '').trim()) throw badRequest('Cần nhập mô tả, yêu cầu công việc (theo quy định của dự án/cơ quan)');
  }

  // ------------------------------------------------------------ Lịch sử dự án
  function projHist(projectId, userId, action, text) {
    db.run('INSERT INTO task_project_history (project_id, user_id, action, text, created_at) VALUES (?, ?, ?, ?, ?)', projectId, userId || null, action, String(text || '').slice(0, 1000), now());
  }

  /** Người dùng có thể xem/giao việc của nhân viên mình (quản lý trực tiếp). */
  const directReports = (userId) => db.all(`SELECT id FROM users WHERE manager_id = ? AND deleted_at IS NULL AND id <> ?`, userId, userId).map((r) => r.id);

  return {
    config, codeOf, parseCode, eventPayload, emitLater,
    labels, labelIdsOf, setLabels,
    fieldsOf, fieldRow, normFieldValue, parseFieldValue, fieldText, visibleSet, storedValues, prepareFieldValues, saveFieldValues, valuesFor, clearFieldValues,
    predecessorsOf, successorsOf, depsForIds, wouldCycle, orderViolations, enforceOrder, constraintOf, dateViolations, autoShift,
    lockedFor, checkRequired, projHist, directReports,
    shiftDate, dayDiff, today,
  };
}

module.exports = { makeExt, FIELD_TYPES, CHOICE_TYPES, DEP_TYPES, LABEL_TONES, STATUS_TEXT, CONFIG_DEFAULTS, shiftDate, dayDiff, parseJson, forbidden };
