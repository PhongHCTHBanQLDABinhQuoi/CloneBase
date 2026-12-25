'use strict';
/**
 * Biến động tài sản — mỗi nghiệp vụ là một biên bản (in được, ký giao/nhận, lưu lịch sử):
 *  - allocate  : cấp phát, bàn giao cho người/phòng → người nhận xác nhận (hoặc từ chối)
 *  - revoke    : thu hồi về kho
 *  - transfer  : điều chuyển giữa phòng/người/địa điểm → người nhận xác nhận
 *  - repair    : sửa chữa, bảo dưỡng (đơn vị sửa, chi phí, kết quả) → hoàn thành
 *  - dispose   : thanh lý (quyết định, giá trị thu hồi) → ghi giảm
 *  - report    : người dùng báo hỏng/mất → quản lý xác nhận (ghi nhận Hỏng / ghi giảm do Mất) hoặc từ chối
 */
const { ah, validate, badRequest, forbidden, notFound, toInt, now, today, sendCsv } = require('../../core/http');
const { STATUS, ON_BOOK, MOVE_TYPE, MOVE_STATUS, ASSET_SELECT, fmtMoney, fmtDate, addMonths } = require('./service');

const OUTCOME = { fixed: 'Đã sửa xong, sử dụng bình thường', maintained: 'Đã bảo dưỡng', unfixable: 'Không sửa được' };

module.exports = function moveRoutes(r, ctx) {
  const { db, audit, notify, files, settings } = ctx;
  const svc = ctx.assetsService;
  const T = () => now();
  r.param('mid', (req, res, next, id) => (/^\d+$/.test(id) ? next() : next('route')));

  const loadMove = (req) => {
    const m = svc.getMove(toInt(req.params.mid));
    if (!m) throw notFound('Không tìm thấy biên bản');
    if (!svc.canViewMove(req.user, m)) throw forbidden('Bạn không có quyền xem biên bản này');
    return m;
  };
  const moveItems = (moveId) => db.all('SELECT * FROM ast_move_items WHERE move_id = ? ORDER BY id', moveId);
  const sendMove = (m, userIds, title, body, actorId) => notify.send(userIds, {
    type: 'asset', title: `${title} (${m.code})`, body, link: `/assets/moves/${m.id}`, entity: 'asset_move', entityId: m.id, actorId,
  });
  const assetList = (moveId) => db.all('SELECT a.code, a.name FROM ast_move_items i JOIN ast_assets a ON a.id = i.asset_id WHERE i.move_id = ?', moveId)
    .map((a) => `${a.code} – ${a.name}`);
  const short = (list) => (list.length > 3 ? `${list.slice(0, 3).join('; ')} và ${list.length - 3} tài sản khác` : list.join('; '));

  // ------------------------------------------------------------------ Danh sách
  function visibleWhere(user) {
    const s = svc.scopeOf(user);
    if (s.all) return { where: '1=1', params: [] };
    const ids = s.deptIds;
    const inDept = ids.length ? ids.map(() => '?').join(',') : null;
    // Nhóm ngoài do `(${where})` ở cuối tạo — KHÔNG mở thêm "(" ở đây, nếu không thiếu một ")" trước
    // ORDER BY (SQLite báo "near ORDER: syntax error") làm tuyến này đổ 500 với mọi người không phải admin.
    let where = `m.created_by = ? OR m.to_user_id = ? OR m.from_user_id = ? OR m.giver_id = ? OR m.receiver_id = ?
      OR EXISTS (SELECT 1 FROM ast_move_items i JOIN ast_assets a ON a.id = i.asset_id WHERE i.move_id = m.id AND (i.from_holder_id = ? OR a.holder_id = ?`;
    const params = [user.id, user.id, user.id, user.id, user.id, user.id, user.id];
    if (inDept) { where += ` OR a.department_id IN (${inDept}) OR i.from_dept_id IN (${inDept})`; params.push(...ids, ...ids); }
    where += '))';
    if (inDept) { where += ` OR m.to_dept_id IN (${inDept}) OR m.from_dept_id IN (${inDept})`; params.push(...ids, ...ids); }
    return { where: `(${where})`, params };
  }
  const LIST_SQL = `SELECT m.*, cu.full_name AS created_by_name, tu.full_name AS to_user_name, td.name AS to_dept_name, tl.name AS to_location_name,
      fu.full_name AS from_user_name, gu.full_name AS giver_name, ru.full_name AS receiver_name,
      (SELECT COUNT(*) FROM ast_move_items i WHERE i.move_id = m.id) AS item_count,
      (SELECT group_concat(a.code, ', ') FROM ast_move_items i JOIN ast_assets a ON a.id = i.asset_id WHERE i.move_id = m.id) AS asset_codes,
      (SELECT group_concat(a.name, '; ') FROM ast_move_items i JOIN ast_assets a ON a.id = i.asset_id WHERE i.move_id = m.id) AS asset_names
    FROM ast_moves m LEFT JOIN users cu ON cu.id = m.created_by LEFT JOIN users tu ON tu.id = m.to_user_id
    LEFT JOIN departments td ON td.id = m.to_dept_id LEFT JOIN ast_locations tl ON tl.id = m.to_location_id
    LEFT JOIN users fu ON fu.id = m.from_user_id LEFT JOIN users gu ON gu.id = m.giver_id LEFT JOIN users ru ON ru.id = m.receiver_id`;
  const labelMove = (m) => { m.type_label = MOVE_TYPE[m.type] || m.type; m.status_label = MOVE_STATUS[m.status] || m.status; return m; };

  r.get('/moves', (req, res) => {
    const q = req.query;
    const where = ['m.deleted_at IS NULL']; const params = [];
    const vis = visibleWhere(req.user); where.push(vis.where); params.push(...vis.params);
    if (q.type && MOVE_TYPE[q.type]) { where.push('m.type = ?'); params.push(q.type); }
    if (q.status === 'open') where.push(`m.status IN ('pending','in_progress')`);
    else if (q.status && MOVE_STATUS[q.status]) { where.push('m.status = ?'); params.push(q.status); }
    if (q.from) { where.push('m.move_date >= ?'); params.push(String(q.from)); }
    if (q.to) { where.push('m.move_date <= ?'); params.push(String(q.to)); }
    if (q.asset_id) { where.push('EXISTS (SELECT 1 FROM ast_move_items i WHERE i.move_id = m.id AND i.asset_id = ?)'); params.push(toInt(q.asset_id)); }
    if (q.scope === 'mine') { where.push('(m.created_by = ? OR m.to_user_id = ? OR m.from_user_id = ?)'); params.push(req.user.id, req.user.id, req.user.id); }
    if (q.q) {
      const s = `%${String(q.q).trim()}%`;
      where.push(`(m.code LIKE ? OR m.reason LIKE ? OR m.decision_no LIKE ? OR m.vendor LIKE ? OR EXISTS (SELECT 1 FROM ast_move_items i JOIN ast_assets a ON a.id = i.asset_id WHERE i.move_id = m.id AND (a.code LIKE ? OR a.name LIKE ?)))`);
      params.push(s, s, s, s, s, s);
    }
    const limit = Math.min(3000, toInt(q.limit) || 500);
    const rows = db.all(`${LIST_SQL} WHERE ${where.join(' AND ')} ORDER BY m.id DESC LIMIT ${limit}`, ...params).map(labelMove);
    if (q.format === 'csv') {
      return sendCsv(res, `bien-dong-tai-san-${today()}.csv`, [
        { label: 'Số biên bản', key: 'code' }, { label: 'Nghiệp vụ', key: 'type_label' }, { label: 'Ngày', key: 'move_date' },
        { label: 'Trạng thái', key: 'status_label' }, { label: 'Mã tài sản', key: 'asset_codes' }, { label: 'Tên tài sản', key: 'asset_names' },
        { label: 'Từ người', key: 'from_user_name' }, { label: 'Đến người', key: 'to_user_name' }, { label: 'Đến phòng', key: 'to_dept_name' },
        { label: 'Đến địa điểm', key: 'to_location_name' }, { label: 'Lý do / nội dung', key: 'reason' }, { label: 'Đơn vị sửa chữa', key: 'vendor' },
        { label: 'Chi phí (đồng)', key: 'cost' }, { label: 'Số quyết định', key: 'decision_no' }, { label: 'Giá trị thu hồi (đồng)', key: 'recovery_value' },
        { label: 'Người lập', key: 'created_by_name' }, { label: 'Xác nhận lúc', key: 'confirmed_at' },
      ], rows);
    }
    res.json(rows);
  });

  // ------------------------------------------------------------------ Lập biên bản
  const moveSchema = {
    type: { type: 'enum', values: Object.keys(MOVE_TYPE), required: true, label: 'Nghiệp vụ' },
    asset_ids: { type: 'array', of: 'int', required: true, label: 'Tài sản' },
    move_date: { type: 'date', label: 'Ngày' },
    to_user_id: { type: 'int' }, to_dept_id: { type: 'int' }, to_location_id: { type: 'int' },
    giver_id: { type: 'int' }, receiver_id: { type: 'int' },
    reason: { type: 'string', max: 2000 }, note: { type: 'string', max: 2000 },
    repair_kind: { type: 'enum', values: ['repair', 'maintenance'] }, vendor: { type: 'string', max: 300 },
    cost: { type: 'int', min: 0, max: 1e13, label: 'Chi phí' },
    decision_no: { type: 'string', max: 100, label: 'Số quyết định' }, decision_date: { type: 'date' },
    method: { type: 'string', max: 200 }, recovery_value: { type: 'int', min: 0, max: 1e13, label: 'Giá trị thu hồi' },
    report_kind: { type: 'enum', values: ['broken', 'lost'], label: 'Loại báo cáo' },
    assignee_id: { type: 'int' }, file_ids: { type: 'array', of: 'int' },
  };
  /** Kho mặc định (địa điểm có đánh dấu kho). */
  const storeLocation = () => svc.cfg('store_location_id') || (db.get('SELECT id FROM ast_locations WHERE is_store = 1 AND deleted_at IS NULL AND active = 1 ORDER BY id LIMIT 1') || {}).id || null;
  const isStore = (locId) => !!(locId && db.get('SELECT 1 FROM ast_locations WHERE id = ? AND is_store = 1', locId));

  r.post('/moves', ah(async (req, res) => {
    const data = validate(req.body, moveSchema);
    const me = req.user;
    const type = data.type;
    const ids = [...new Set(data.asset_ids)];
    if (!ids.length) throw badRequest('Chọn ít nhất một tài sản');
    if (ids.length > 500) throw badRequest('Mỗi biên bản tối đa 500 tài sản');
    if (type !== 'report' && !svc.canManage(me)) throw forbidden('Chỉ người quản lý tài sản (Phòng HCTH) được lập biên bản này');
    const moveDate = data.move_date || today();
    if (data.to_user_id && !db.get(`SELECT 1 FROM users WHERE id = ? AND deleted_at IS NULL AND status = 'active'`, data.to_user_id)) throw badRequest('Người nhận không tồn tại hoặc đã nghỉ');
    if (data.to_dept_id && !db.get('SELECT 1 FROM departments WHERE id = ? AND deleted_at IS NULL', data.to_dept_id)) throw badRequest('Phòng nhận không tồn tại');
    if (data.to_location_id && !db.get('SELECT 1 FROM ast_locations WHERE id = ? AND deleted_at IS NULL', data.to_location_id)) throw badRequest('Địa điểm không tồn tại');

    const assets = ids.map((id) => {
      const a = db.get(`${ASSET_SELECT} WHERE a.id = ? AND a.deleted_at IS NULL`, id);
      if (!a) throw badRequest(`Không tìm thấy tài sản #${id}`);
      if (!svc.canView(me, a)) throw forbidden(`Bạn không có quyền với tài sản ${a.code}`);
      if (!ON_BOOK.includes(a.status)) throw badRequest(`Tài sản ${a.code} đã ghi giảm (${STATUS[a.status]})`);
      if (a.pending_move_id) throw badRequest(`Tài sản ${a.code} đang có biên bản chờ người nhận xác nhận`);
      return a;
    });
    // ---- Kiểm tra theo nghiệp vụ
    const fail = (a, msg) => { throw badRequest(`${a.code}: ${msg}`); };
    switch (type) {
      case 'allocate':
        if (!data.to_user_id && !data.to_dept_id) throw badRequest('Chọn người nhận hoặc phòng nhận');
        for (const a of assets) {
          if (!['unused', 'in_use'].includes(a.status)) fail(a, `đang ở tình trạng "${STATUS[a.status]}", không cấp phát được`);
          if (a.holder_id) fail(a, `đang do ${a.holder_name} sử dụng — dùng nghiệp vụ Điều chuyển hoặc Thu hồi`);
        }
        break;
      case 'transfer':
        if (!data.to_user_id && !data.to_dept_id && !data.to_location_id) throw badRequest('Chọn người, phòng hoặc địa điểm nhận điều chuyển');
        for (const a of assets) {
          if (a.status === 'repairing') fail(a, 'đang sửa chữa');
          if (data.to_user_id && a.holder_id === data.to_user_id) fail(a, 'người nhận đang là người sử dụng');
          if (!data.to_user_id && data.to_dept_id && a.department_id === data.to_dept_id && !a.holder_id && !data.to_location_id) fail(a, 'đã thuộc phòng nhận');
        }
        break;
      case 'revoke':
        for (const a of assets) {
          if (!a.holder_id && !a.department_id) fail(a, 'chưa cấp phát cho người/phòng nào');
          if (a.status === 'repairing') fail(a, 'đang sửa chữa');
        }
        break;
      case 'repair':
        for (const a of assets) if (a.status === 'repairing') fail(a, 'đang có phiếu sửa chữa chưa hoàn thành');
        if (!data.reason) throw badRequest('Nhập nội dung hư hỏng / yêu cầu sửa chữa, bảo dưỡng');
        break;
      case 'dispose':
        if (!data.decision_no) throw badRequest('Nhập số quyết định thanh lý');
        for (const a of assets) if (a.status === 'repairing') fail(a, 'đang sửa chữa');
        break;
      case 'report':
        if (!data.report_kind) throw badRequest('Chọn báo Hỏng hay Mất');
        if (!data.reason) throw badRequest('Mô tả tình trạng hỏng / hoàn cảnh mất');
        for (const a of assets) {
          if (!svc.canReportBroken(me, a)) fail(a, 'chỉ người đang sử dụng, trưởng phòng sử dụng hoặc Phòng HCTH được báo');
          if (data.report_kind === 'broken' && a.status === 'broken') fail(a, 'đã ở tình trạng Hỏng');
          if (db.get(`SELECT 1 FROM ast_move_items i JOIN ast_moves m ON m.id = i.move_id WHERE i.asset_id = ? AND m.type = 'report' AND m.status = 'pending' AND m.deleted_at IS NULL`, a.id)) fail(a, 'đã có báo cáo đang chờ xác nhận');
        }
        break;
      default: break;
    }
    const holders = [...new Set(assets.map((a) => a.holder_id).filter(Boolean))];
    const depts = [...new Set(assets.map((a) => a.department_id).filter(Boolean))];
    const commonHolder = holders.length === 1 && assets.every((a) => a.holder_id === holders[0]) ? holders[0] : null;
    const commonDept = depts.length === 1 && assets.every((a) => a.department_id === depts[0]) ? depts[0] : null;
    const pendingConfirm = ['allocate', 'transfer'].includes(type) && !!data.to_user_id;
    const toDept = data.to_dept_id || (data.to_user_id ? svc.deptOf(data.to_user_id) : null);

    const t = T();
    const mv = {
      code: svc.genMoveCode(type, moveDate), type, move_date: moveDate,
      status: pendingConfirm ? 'pending' : type === 'repair' ? 'in_progress' : type === 'report' ? 'pending' : 'done',
      from_user_id: commonHolder, from_dept_id: commonDept,
      to_user_id: ['allocate', 'transfer'].includes(type) ? data.to_user_id || null : null,
      to_dept_id: ['allocate', 'transfer'].includes(type) ? toDept : null,
      to_location_id: ['allocate', 'transfer', 'revoke'].includes(type) ? (data.to_location_id || (type === 'revoke' ? storeLocation() : null)) : null,
      giver_id: data.giver_id || (type === 'revoke' || type === 'transfer' || type === 'report' ? commonHolder || me.id : me.id),
      receiver_id: data.receiver_id || (['allocate', 'transfer'].includes(type) ? data.to_user_id || null : type === 'revoke' ? me.id : null),
      reason: data.reason || null, note: data.note || null,
      repair_kind: type === 'repair' ? data.repair_kind || 'repair' : null, vendor: type === 'repair' ? data.vendor || null : null,
      cost: ['repair', 'dispose'].includes(type) ? data.cost ?? null : null,
      decision_no: type === 'dispose' ? data.decision_no : null, decision_date: type === 'dispose' ? data.decision_date || null : null,
      method: type === 'dispose' ? data.method || null : null, recovery_value: type === 'dispose' ? data.recovery_value ?? null : null,
      report_kind: type === 'report' ? data.report_kind : null,
      created_by: me.id, created_at: t, updated_at: t,
    };
    if (type === 'report') { mv.giver_id = me.id; mv.from_user_id = commonHolder || me.id; }
    const rule = svc.cfg('first_year_rule');
    const moveId = db.tx(() => {
      const id = db.insert('ast_moves', mv);
      const closed = svc.loadClosed(assets.map((a) => a.id));
      for (const a of assets) {
        const before = { holder_id: a.holder_id, department_id: a.department_id, location_id: a.location_id, status: a.status };
        const after = { ...before };
        let histText = '';
        switch (type) {
          case 'allocate':
            after.holder_id = data.to_user_id || null; after.department_id = toDept;
            after.location_id = data.to_location_id || (isStore(a.location_id) ? null : a.location_id);
            after.status = 'in_use';
            histText = `cấp phát, bàn giao cho ${[data.to_user_id ? svc.nameOf(data.to_user_id) : '', svc.deptName(toDept)].filter(Boolean).join(' – ')}${pendingConfirm ? ' (chờ người nhận xác nhận)' : ''}`;
            break;
          case 'transfer':
            if (data.to_user_id) { after.holder_id = data.to_user_id; after.department_id = toDept; } else if (data.to_dept_id) { after.holder_id = null; after.department_id = data.to_dept_id; }
            if (data.to_location_id) after.location_id = data.to_location_id;
            else if ((data.to_user_id || data.to_dept_id) && isStore(a.location_id)) after.location_id = null;
            if (a.status === 'unused' && (after.holder_id || after.department_id)) after.status = 'in_use';
            histText = `điều chuyển ${a.holder_id ? `từ ${svc.nameOf(a.holder_id)} ` : ''}${a.department_id && a.department_id !== after.department_id ? `(${svc.deptName(a.department_id)}) ` : ''}sang ${[after.holder_id ? svc.nameOf(after.holder_id) : '', after.department_id !== a.department_id || !after.holder_id ? svc.deptName(after.department_id) : '', data.to_location_id ? svc.locName(data.to_location_id) : ''].filter(Boolean).join(' – ')}${pendingConfirm ? ' (chờ người nhận xác nhận)' : ''}`;
            break;
          case 'revoke':
            after.holder_id = null; after.department_id = null; after.location_id = mv.to_location_id || a.location_id;
            if (a.status === 'in_use') after.status = 'unused';
            histText = `thu hồi${a.holder_id ? ` từ ${svc.nameOf(a.holder_id)}` : ''}${a.department_id ? ` (${svc.deptName(a.department_id)})` : ''}${mv.to_location_id ? ` về ${svc.locName(mv.to_location_id)}` : ''}`;
            break;
          case 'repair':
            if (mv.repair_kind === 'repair') after.status = 'repairing';
            histText = `${mv.repair_kind === 'repair' ? 'đưa đi sửa chữa' : 'bảo dưỡng'}${mv.vendor ? ` tại ${mv.vendor}` : ''}: ${data.reason}`;
            break;
          case 'dispose':
            after.status = 'disposed'; after.holder_id = null;
            histText = `thanh lý theo quyết định ${data.decision_no}${data.decision_date ? ` ngày ${fmtDate(data.decision_date)}` : ''}${data.method ? ` — hình thức: ${data.method}` : ''}`;
            break;
          case 'report':
            histText = `báo ${data.report_kind === 'lost' ? 'MẤT' : 'HỎNG'}: ${data.reason}`;
            break;
          default: break;
        }
        // Giá trị sổ sách tại thời điểm lập biên bản (thanh lý: tính đến ngày ghi giảm)
        const valueAsset = type === 'dispose' ? { ...a, decrease_date: moveDate } : a;
        const val = svc.schedule(valueAsset, Number(moveDate.slice(0, 4)), closed, rule);
        db.insert('ast_move_items', {
          move_id: id, asset_id: a.id, quantity: a.quantity, before_status: before.status, after_status: after.status,
          from_holder_id: before.holder_id, from_dept_id: before.department_id, from_location_id: before.location_id,
          book_cost: a.original_cost, book_remaining: val.remaining,
        });
        const upd = { holder_id: after.holder_id, department_id: after.department_id, location_id: after.location_id, status: after.status, updated_at: t };
        if (pendingConfirm) upd.pending_move_id = id;
        if (type === 'dispose') { upd.decrease_date = moveDate; upd.decrease_reason = `Thanh lý theo QĐ ${data.decision_no}`; }
        if (type !== 'report') db.update('ast_assets', a.id, upd);
        svc.hist(a.id, me.id, `move.${type}`, histText, { moveId: id });
      }
      if (data.file_ids && data.file_ids.length) files.attach(me, data.file_ids, 'asset_move', id);
      return id;
    });
    const m = svc.getMove(moveId);
    const list = assetList(moveId);
    // ---- Giao việc theo dõi sửa chữa (nếu chọn người thực hiện)
    if (type === 'repair' && data.assignee_id && ctx.tasksService) {
      try {
        const taskId = db.tx(() => ctx.tasksService.create(me, {
          title: `${m.repair_kind === 'repair' ? 'Sửa chữa' : 'Bảo dưỡng'} tài sản: ${short(list)}`.slice(0, 480),
          description: `Biên bản ${m.code}. Nội dung: ${data.reason}${m.vendor ? `\nĐơn vị thực hiện: ${m.vendor}` : ''}${m.cost ? `\nChi phí dự kiến: ${fmtMoney(m.cost)}` : ''}`,
          assignee_id: data.assignee_id, priority: 'normal', source_type: 'asset_move', source_id: moveId, require_approval: 0,
          due_date: addMonths(moveDate, 1),
        }));
        db.update('ast_moves', moveId, { task_id: taskId });
      } catch (e) { console.error('[assets] Không tạo được công việc sửa chữa:', e.message); }
    }
    // ---- Thông báo người liên quan
    const managers = svc.managerIds();
    switch (type) {
      case 'allocate': case 'transfer':
        if (m.to_user_id) sendMove(m, [m.to_user_id], `${me.full_name} bàn giao ${list.length} tài sản cho bạn — vui lòng xác nhận đã nhận`, short(list), me.id);
        if (type === 'transfer') sendMove(m, holders.filter((h) => h !== m.to_user_id), 'Tài sản bạn đang sử dụng được điều chuyển', short(list), me.id);
        break;
      case 'revoke': sendMove(m, holders, `Phòng HCTH thu hồi ${list.length} tài sản bạn đang sử dụng`, short(list), me.id); break;
      case 'repair': sendMove(m, holders, `Tài sản bạn đang sử dụng được đưa đi ${m.repair_kind === 'repair' ? 'sửa chữa' : 'bảo dưỡng'}`, short(list), me.id); break;
      case 'dispose': sendMove(m, holders, 'Tài sản bạn đang sử dụng đã được thanh lý', `QĐ ${m.decision_no}: ${short(list)}`, me.id); break;
      case 'report': sendMove(m, managers, `${me.full_name} báo ${m.report_kind === 'lost' ? 'MẤT' : 'HỎNG'} tài sản — cần xác nhận`, `${short(list)}. ${data.reason}`, me.id); break;
      default: break;
    }
    audit.log(req, `asset_move.${type}`, 'asset_move', moveId, `${MOVE_TYPE[type]} ${m.code}: ${short(list)}`, { asset_ids: ids, to_user_id: m.to_user_id, to_dept_id: m.to_dept_id });
    res.json({ id: moveId, code: m.code, status: m.status });
  }));

  // ------------------------------------------------------------------ Chi tiết
  r.get('/moves/:mid', (req, res) => {
    const m = labelMove(db.get(`${LIST_SQL} WHERE m.id = ?`, loadMove(req).id));
    m.items = db.all(`SELECT i.*, a.code, a.name, a.spec, a.serial_no, a.unit, a.original_cost, a.status AS current_status, a.holder_id AS current_holder_id,
                        a.kind, c.name AS category_name, fu.full_name AS from_holder_name, fd.name AS from_dept_name, fl.name AS from_location_name
                      FROM ast_move_items i JOIN ast_assets a ON a.id = i.asset_id LEFT JOIN ast_categories c ON c.id = a.category_id
                      LEFT JOIN users fu ON fu.id = i.from_holder_id LEFT JOIN departments fd ON fd.id = i.from_dept_id LEFT JOIN ast_locations fl ON fl.id = i.from_location_id
                      WHERE i.move_id = ? ORDER BY i.id`, m.id);
    m.items.forEach((i) => { i.before_label = STATUS[i.before_status] || ''; i.after_label = STATUS[i.after_status] || ''; i.current_label = STATUS[i.current_status] || ''; });
    m.from_dept_name = svc.deptName(m.from_dept_id);
    m.confirmed_by_name = svc.nameOf(m.confirmed_by);
    m.outcome_label = OUTCOME[m.outcome] || '';
    const pos = (uid) => (uid ? db.get('SELECT u.title, p.name AS position_name, d.name AS department_name FROM users u LEFT JOIN positions p ON p.id = u.position_id LEFT JOIN departments d ON d.id = u.department_id WHERE u.id = ?', uid) : null);
    m.giver_info = pos(m.giver_id); m.receiver_info = pos(m.receiver_id); m.from_user_info = pos(m.from_user_id); m.creator_info = pos(m.created_by);
    m.org = { name: settings.get('org.name', ''), parent: settings.get('org.parent', ''), place: svc.cfg('place_name') };
    const me = req.user; const manage = svc.canManage(me);
    const pendingTransfer = ['allocate', 'transfer'].includes(m.type) && m.status === 'pending';
    m.perm = {
      manage,
      confirm: (pendingTransfer && (m.to_user_id === me.id || manage)) || (m.type === 'report' && m.status === 'pending' && manage),
      reject: (pendingTransfer && (m.to_user_id === me.id || manage)) || (m.type === 'report' && m.status === 'pending' && manage),
      cancel: (manage && (pendingTransfer || (m.type === 'repair' && m.status === 'in_progress') || (m.type === 'report' && m.status === 'pending'))) || (m.type === 'report' && m.status === 'pending' && m.created_by === me.id),
      complete: manage && m.type === 'repair' && m.status === 'in_progress',
      edit: manage && m.status !== 'cancelled',
      attach: manage || m.created_by === me.id || m.to_user_id === me.id,
    };
    res.json(m);
  });

  r.put('/moves/:mid', ah(async (req, res) => {
    const m = loadMove(req);
    if (!svc.canManage(req.user)) throw forbidden();
    if (m.status === 'cancelled') throw badRequest('Biên bản đã hủy');
    const data = validate(req.body, {
      move_date: { type: 'date' }, giver_id: { type: 'int' }, receiver_id: { type: 'int' }, reason: { type: 'string', max: 2000 }, note: { type: 'string', max: 2000 },
      vendor: { type: 'string', max: 300 }, cost: { type: 'int', min: 0 }, decision_no: { type: 'string', max: 100 }, decision_date: { type: 'date' },
      method: { type: 'string', max: 200 }, recovery_value: { type: 'int', min: 0 }, result: { type: 'string', max: 2000 },
    }, { partial: true });
    if (m.type === 'dispose' && data.decision_no === '') throw badRequest('Số quyết định thanh lý là bắt buộc');
    db.tx(() => {
      db.update('ast_moves', m.id, { ...data, updated_at: T() });
      if (m.type === 'dispose' && (data.move_date || data.decision_no)) {
        for (const it of moveItems(m.id)) {
          db.update('ast_assets', it.asset_id, { decrease_date: data.move_date || m.move_date, decrease_reason: `Thanh lý theo QĐ ${data.decision_no || m.decision_no}`, updated_at: T() });
        }
      }
    });
    audit.log(req, 'asset_move.update', 'asset_move', m.id, `Sửa biên bản ${m.code}`, data);
    res.json({ ok: true });
  }));

  // ------------------------------------------------------------------ Xác nhận / từ chối / hủy / hoàn thành
  /** Hoàn nguyên tài sản về trạng thái trước biên bản (bàn giao/điều chuyển bị từ chối hoặc hủy). */
  function revertItems(m, userId, text) {
    for (const it of moveItems(m.id)) {
      const a = svc.getAsset(it.asset_id);
      if (!a || a.pending_move_id !== m.id) continue;
      db.update('ast_assets', a.id, {
        holder_id: it.from_holder_id, department_id: it.from_dept_id, location_id: it.from_location_id, status: it.before_status,
        pending_move_id: null, updated_at: T(),
      });
      svc.hist(a.id, userId, `move.${m.type}.revert`, text, { moveId: m.id });
    }
  }

  r.post('/moves/:mid/confirm', ah(async (req, res) => {
    const m = loadMove(req);
    const me = req.user; const manage = svc.canManage(me);
    const { note } = validate(req.body, { note: { type: 'string', max: 2000 } });
    if (m.status !== 'pending') throw badRequest('Biên bản không ở trạng thái chờ xác nhận');
    const list = assetList(m.id);
    if (['allocate', 'transfer'].includes(m.type)) {
      if (m.to_user_id !== me.id && !manage) throw forbidden('Chỉ người nhận được xác nhận');
      const onBehalf = m.to_user_id !== me.id;
      db.tx(() => {
        db.update('ast_moves', m.id, { status: 'done', confirmed_by: me.id, confirmed_at: T(), decided_note: note || (onBehalf ? 'Phòng HCTH xác nhận thay (đã ký biên bản giấy)' : null), updated_at: T() });
        for (const it of moveItems(m.id)) {
          db.run('UPDATE ast_assets SET pending_move_id = NULL, received_confirmed_at = ?, updated_at = ? WHERE id = ? AND pending_move_id = ?', T(), T(), it.asset_id, m.id);
          svc.hist(it.asset_id, me.id, 'move.confirm', onBehalf ? `xác nhận thay người nhận ${svc.nameOf(m.to_user_id)} đã nhận bàn giao` : 'xác nhận đã nhận bàn giao', { moveId: m.id });
        }
      });
      sendMove(m, [m.created_by, m.giver_id], `${onBehalf ? `${me.full_name} xác nhận thay` : me.full_name} đã nhận bàn giao tài sản`, note || short(list), me.id);
      audit.log(req, 'asset_move.confirm', 'asset_move', m.id, `Xác nhận nhận bàn giao ${m.code}${onBehalf ? ' (xác nhận thay)' : ''}`);
      return res.json({ ok: true });
    }
    if (m.type === 'report') {
      if (!manage) throw forbidden('Chỉ người quản lý tài sản được xác nhận báo hỏng/mất');
      const lost = m.report_kind === 'lost';
      db.tx(() => {
        for (const it of moveItems(m.id)) {
          const a = svc.getAsset(it.asset_id);
          if (!a || !ON_BOOK.includes(a.status)) continue;
          const upd = { updated_at: T() };
          if (lost) { upd.status = 'lost'; upd.holder_id = null; upd.decrease_date = today(); upd.decrease_reason = `Mất (biên bản ${m.code})`; upd.pending_move_id = null; }
          else if (a.status !== 'repairing') upd.status = 'broken';
          db.update('ast_assets', a.id, upd);
          db.update('ast_move_items', it.id, { after_status: upd.status || a.status });
          svc.hist(a.id, me.id, 'move.report.confirm', lost ? `xác nhận MẤT — ghi giảm tài sản${note ? ` (${note})` : ''}` : `xác nhận HỎNG${note ? ` (${note})` : ''}`, { moveId: m.id });
        }
        db.update('ast_moves', m.id, { status: 'done', confirmed_by: me.id, confirmed_at: T(), decided_note: note || null, updated_at: T() });
      });
      sendMove(m, [m.created_by], `Phòng HCTH đã xác nhận báo ${lost ? 'mất' : 'hỏng'} tài sản`, note || short(list), me.id);
      audit.log(req, 'asset_move.report_confirm', 'asset_move', m.id, `Xác nhận báo ${lost ? 'mất' : 'hỏng'} ${m.code}: ${short(list)}`, { note });
      return res.json({ ok: true });
    }
    throw badRequest('Biên bản không cần xác nhận');
  }));

  r.post('/moves/:mid/reject', ah(async (req, res) => {
    const m = loadMove(req);
    const me = req.user; const manage = svc.canManage(me);
    const { note } = validate(req.body, { note: { type: 'string', required: true, max: 2000, label: 'Lý do' } });
    if (m.status !== 'pending') throw badRequest('Biên bản không ở trạng thái chờ xác nhận');
    const list = assetList(m.id);
    if (['allocate', 'transfer'].includes(m.type)) {
      if (m.to_user_id !== me.id && !manage) throw forbidden('Chỉ người nhận được từ chối');
      db.tx(() => {
        revertItems(m, me.id, `người nhận từ chối nhận bàn giao (${note}) — hoàn nguyên`);
        db.update('ast_moves', m.id, { status: 'rejected', confirmed_by: me.id, confirmed_at: T(), decided_note: note, updated_at: T() });
      });
      sendMove(m, [m.created_by, m.giver_id, ...svc.managerIds()], `${me.full_name} từ chối nhận bàn giao tài sản`, note, me.id);
      audit.log(req, 'asset_move.reject', 'asset_move', m.id, `Từ chối nhận bàn giao ${m.code}`, { note });
      return res.json({ ok: true });
    }
    if (m.type === 'report') {
      if (!manage) throw forbidden('Chỉ người quản lý tài sản được xử lý báo hỏng/mất');
      db.tx(() => {
        db.update('ast_moves', m.id, { status: 'rejected', confirmed_by: me.id, confirmed_at: T(), decided_note: note, updated_at: T() });
        for (const it of moveItems(m.id)) svc.hist(it.asset_id, me.id, 'move.report.reject', `không xác nhận báo ${m.report_kind === 'lost' ? 'mất' : 'hỏng'}: ${note}`, { moveId: m.id });
      });
      sendMove(m, [m.created_by], 'Phòng HCTH không xác nhận báo cáo tài sản', note, me.id);
      audit.log(req, 'asset_move.report_reject', 'asset_move', m.id, `Không xác nhận báo cáo ${m.code}`, { note });
      return res.json({ ok: true });
    }
    throw badRequest('Biên bản không cần xác nhận');
  }));

  r.post('/moves/:mid/cancel', ah(async (req, res) => {
    const m = loadMove(req);
    const me = req.user; const manage = svc.canManage(me);
    const { note } = validate(req.body, { note: { type: 'string', max: 2000 } });
    const pendingTransfer = ['allocate', 'transfer'].includes(m.type) && m.status === 'pending';
    if (pendingTransfer && manage) {
      db.tx(() => {
        revertItems(m, me.id, `hủy biên bản ${m.code}${note ? ` (${note})` : ''} — hoàn nguyên`);
        db.update('ast_moves', m.id, { status: 'cancelled', decided_note: note || null, updated_at: T() });
      });
      if (m.to_user_id) sendMove(m, [m.to_user_id], 'Biên bản bàn giao tài sản cho bạn đã bị hủy', note || null, me.id);
    } else if (m.type === 'repair' && m.status === 'in_progress' && manage) {
      db.tx(() => {
        for (const it of moveItems(m.id)) {
          const a = svc.getAsset(it.asset_id);
          if (a && a.status === 'repairing') db.update('ast_assets', a.id, { status: it.before_status === 'repairing' ? 'broken' : it.before_status, updated_at: T() });
          svc.hist(it.asset_id, me.id, 'move.repair.cancel', `hủy phiếu sửa chữa ${m.code}${note ? ` (${note})` : ''}`, { moveId: m.id });
        }
        db.update('ast_moves', m.id, { status: 'cancelled', decided_note: note || null, updated_at: T() });
      });
    } else if (m.type === 'report' && m.status === 'pending' && (manage || m.created_by === me.id)) {
      db.tx(() => {
        db.update('ast_moves', m.id, { status: 'cancelled', decided_note: note || null, updated_at: T() });
        for (const it of moveItems(m.id)) svc.hist(it.asset_id, me.id, 'move.report.cancel', `rút báo cáo ${m.code}`, { moveId: m.id });
      });
    } else throw forbidden('Không thể hủy biên bản này');
    audit.log(req, 'asset_move.cancel', 'asset_move', m.id, `Hủy biên bản ${m.code}`, { note });
    res.json({ ok: true });
  }));

  r.post('/moves/:mid/complete', ah(async (req, res) => {
    const m = loadMove(req);
    const me = req.user;
    if (!svc.canManage(me)) throw forbidden();
    if (m.type !== 'repair' || m.status !== 'in_progress') throw badRequest('Chỉ hoàn thành phiếu sửa chữa, bảo dưỡng đang thực hiện');
    const data = validate(req.body, {
      finish_date: { type: 'date', label: 'Ngày hoàn thành' }, cost: { type: 'int', min: 0, max: 1e13, label: 'Chi phí thực tế' },
      result: { type: 'string', max: 2000 }, outcome: { type: 'enum', values: Object.keys(OUTCOME), required: true, label: 'Kết quả' },
      propose_disposal: { type: 'bool' },
    });
    const finish = data.finish_date || today();
    if (finish < m.move_date) throw badRequest('Ngày hoàn thành không được trước ngày lập phiếu');
    db.tx(() => {
      for (const it of moveItems(m.id)) {
        const a = svc.getAsset(it.asset_id);
        if (!a) continue;
        let status = a.status;
        if (data.outcome === 'unfixable') status = data.propose_disposal ? 'pending_disposal' : 'broken';
        else if (['broken', 'repairing'].includes(a.status) || ['broken', 'repairing'].includes(it.before_status)) status = a.holder_id || a.department_id ? 'in_use' : 'unused';
        const months = svc.maintMonths(a);
        db.update('ast_assets', a.id, {
          status, last_maintenance_date: finish, next_maintenance_date: months ? addMonths(finish, months) : a.next_maintenance_date,
          maintenance_notified_for: null, updated_at: T(),
        });
        db.update('ast_move_items', it.id, { after_status: status });
        svc.hist(a.id, me.id, 'move.repair.complete', `hoàn thành ${m.repair_kind === 'repair' ? 'sửa chữa' : 'bảo dưỡng'}: ${OUTCOME[data.outcome]}${data.cost !== undefined && data.cost !== null ? ` — chi phí ${fmtMoney(data.cost)}` : ''}${data.result ? ` (${data.result})` : ''}`, { moveId: m.id });
      }
      db.update('ast_moves', m.id, {
        status: 'done', finish_date: finish, cost: data.cost ?? m.cost, result: data.result || null, outcome: data.outcome,
        confirmed_by: me.id, confirmed_at: T(), updated_at: T(),
      });
    });
    const holders = db.all('SELECT DISTINCT a.holder_id FROM ast_move_items i JOIN ast_assets a ON a.id = i.asset_id WHERE i.move_id = ? AND a.holder_id IS NOT NULL', m.id).map((x) => x.holder_id);
    sendMove(m, [...holders, m.created_by], `Hoàn thành ${m.repair_kind === 'repair' ? 'sửa chữa' : 'bảo dưỡng'} tài sản`, OUTCOME[data.outcome], me.id);
    audit.log(req, 'asset_move.complete', 'asset_move', m.id, `Hoàn thành phiếu ${m.code}: ${OUTCOME[data.outcome]}`, data);
    res.json({ ok: true });
  }));
};
