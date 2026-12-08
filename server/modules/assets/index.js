'use strict';
/**
 * Module TÀI SẢN CÔNG (tương đương Base Asset: Tài sản của tôi, Đề xuất, Giao việc, Kiểm kê).
 *
 * Căn cứ: Luật Quản lý, sử dụng tài sản công số 15/2017/QH14; Nghị định 151/2017/NĐ-CP; chế độ quản lý, tính hao mòn
 * tài sản cố định (Thông tư 23/2023/TT-BTC — tham chiếu; tỷ lệ hao mòn, thời gian sử dụng, quy tắc năm đầu đều cấu hình được).
 * Phân công: Phòng HCTH quản lý, quản trị tài sản (đầu mối theo dõi, cấp phát, bàn giao, thu hồi; quản trị công sở, mua sắm),
 * phối hợp Phòng KH-TC kiểm kê, theo dõi biến động (QĐ 08/QĐ-BQLDA-HCTH Điều 7 điểm k, Điều 8 điểm h; TB 20/TB-BQLDA-HCTH).
 *
 * Chức năng: danh mục (loại tài sản – TSCĐ/CCDC, thời gian sử dụng, tỷ lệ hao mòn; địa điểm; nguồn hình thành), sổ tài sản
 * (mã tự sinh theo mẫu, hao mòn lũy kế, giá trị còn lại, chốt hao mòn cuối năm), biến động có biên bản (cấp phát/bàn giao,
 * thu hồi, điều chuyển, sửa chữa/bảo dưỡng, thanh lý, báo hỏng/mất), kiểm kê (quét mã QR), mã QR & tem, tài sản của tôi ·
 * báo cáo, xuất/nhập CSV.
 */
const schema = require('./schema');
const { PERM, STATUS, ON_BOOK, MOVE_TYPE, makeService, fmtMoney } = require('./service');
const catalogRoutes = require('./routes-catalog');
const reportRoutes = require('./routes-reports');
const moveRoutes = require('./routes-moves');
const auditRoutes = require('./routes-audits');
const assetRoutes = require('./routes-assets');

module.exports = {
  id: 'assets',
  name: 'Tài sản công',
  icon: 'archive',
  order: 65,
  nav: [{ path: '/assets', label: 'Tài sản', icon: 'archive', order: 65 }],
  permissions: [
    { code: PERM.manage, name: 'Quản lý tài sản công: danh mục, sổ tài sản, cấp phát, thu hồi, điều chuyển, sửa chữa, thanh lý, kiểm kê, chốt hao mòn, nhập CSV' },
    { code: PERM.viewAll, name: 'Xem toàn bộ tài sản và báo cáo tài sản (cấp qua vai trò Trưởng/Phó phòng: chỉ phòng mình quản lý)' },
  ],
  roleDefaults: {
    admin: [PERM.manage, PERM.viewAll],
    asset_manager: [PERM.manage, PERM.viewAll],
    director: [PERM.viewAll],
    manager: [PERM.viewAll],
    hr: [], clerk: [], staff: [],
  },
  migrations: schema,

  seed(ctx) {
    const { db, settings } = ctx;
    const t = ctx.now();
    // Loại tài sản — thời gian sử dụng, tỷ lệ hao mòn là giá trị khởi tạo tham khảo; Phòng HCTH, KH-TC rà soát theo TT 23/2023/TT-BTC
    [
      ['NHA', 'Nhà, công trình xây dựng', 'fixed', 25, 4, null, 'công trình'],
      ['OTO', 'Phương tiện vận tải (xe ô tô, xe máy)', 'fixed', 10, 10, 6, 'chiếc'],
      ['MMVP', 'Máy móc, thiết bị văn phòng (máy photocopy, máy in, máy chiếu, máy hủy tài liệu…)', 'fixed', 5, 20, 6, 'cái'],
      ['CNTT', 'Thiết bị công nghệ thông tin (máy tính, máy chủ, thiết bị mạng, lưu trữ)', 'fixed', 5, 20, 12, 'bộ'],
      ['MMK', 'Máy móc, thiết bị khác (điều hòa, máy phát điện, thiết bị phòng cháy…)', 'fixed', 8, 12.5, 6, 'cái'],
      ['NT', 'Đồ gỗ, nội thất (bàn, ghế, tủ, kệ)', 'fixed', 8, 12.5, null, 'cái'],
      ['PM', 'Tài sản cố định vô hình (phần mềm ứng dụng)', 'fixed', 5, 20, null, 'bản quyền'],
      ['CCDC', 'Công cụ, dụng cụ văn phòng', 'tool', null, null, null, 'cái'],
      ['CCCN', 'Công cụ, dụng cụ công nghệ thông tin (bàn phím, chuột, ổ cứng di động…)', 'tool', null, null, null, 'cái'],
    ].forEach(([code, name, kind, life, rate, maint, unit], i) => db.insert('ast_categories', {
      code, name, kind, code_prefix: code, useful_life_years: life, depreciation_rate: rate, maintenance_months: maint, unit,
      description: kind === 'fixed' ? 'Giá trị khởi tạo tham khảo — rà soát theo Thông tư 23/2023/TT-BTC' : 'Công cụ, dụng cụ: theo dõi số lượng, không tính hao mòn',
      sort_order: i, active: 1, created_at: t, updated_at: t,
    }));
    [
      ['NSNN', 'Ngân sách nhà nước'],
      ['QPTSN', 'Quỹ phát triển hoạt động sự nghiệp'],
      ['TIEPNHAN', 'Tiếp nhận (điều chuyển, tài trợ, biếu tặng)'],
      ['KHAC', 'Nguồn khác'],
    ].forEach(([code, name], i) => db.insert('ast_sources', { code, name, sort_order: i, active: 1, created_at: t, updated_at: t }));
    const hcth = db.get(`SELECT id FROM departments WHERE code = 'HCTH' AND deleted_at IS NULL`);
    const store = db.insert('ast_locations', { name: 'Kho tài sản (Phòng HCTH)', code: 'KHO', department_id: hcth ? hcth.id : null, is_store: 1, sort_order: 0, active: 1, created_at: t, updated_at: t });
    let i = 1;
    for (const [name, code] of [['Phòng họp A', 'PHA'], ['Phòng họp B', 'PHB']]) db.insert('ast_locations', { name, code, sort_order: i++, active: 1, created_at: t, updated_at: t });
    for (const d of db.all(`SELECT id, name, code FROM departments WHERE deleted_at IS NULL AND kind IN ('board','department') ORDER BY sort_order, id`)) {
      db.insert('ast_locations', { name: `Phòng làm việc – ${d.name}`, code: d.code || null, department_id: d.id, sort_order: i++, active: 1, created_at: t, updated_at: t });
    }
    settings.set('assets.store_location_id', store);
  },

  init(ctx) {
    const { db, entities, scheduler, notify } = ctx;
    const svc = makeService(ctx);
    ctx.assetsService = svc;
    entities.register('asset', {
      canView: (user, id) => svc.canView(user, svc.getAsset(id)),
      canComment: (user, id) => svc.canView(user, svc.getAsset(id)),
      canAttach: (user) => svc.canManage(user),
      canDeleteFile: (user) => svc.canManage(user),
      title: (id) => { const a = svc.getAsset(id); return a ? `${a.code} – ${a.name}` : `Tài sản #${id}`; },
      link: (id) => `/assets/${id}`,
      watchers: (id) => { const a = svc.getAsset(id); return a ? [a.holder_id, ...svc.managerIds()].filter(Boolean) : []; },
    });
    entities.register('asset_move', {
      canView: (user, id) => svc.canViewMove(user, svc.getMove(id)),
      canAttach: (user, id) => { const m = svc.getMove(id); return !!m && (svc.canManage(user) || m.created_by === user.id || m.to_user_id === user.id); },
      title: (id) => { const m = svc.getMove(id); return m ? `${m.code} – ${MOVE_TYPE[m.type]}` : `Biên bản #${id}`; },
      link: (id) => `/assets/moves/${id}`,
      watchers: (id) => { const m = svc.getMove(id); return m ? [m.created_by, m.to_user_id, m.from_user_id, m.giver_id].filter(Boolean) : []; },
    });
    entities.register('asset_audit', {
      canView: (user, id) => !!svc.auditRole(user, svc.getAudit(id)),
      canAttach: (user, id) => ['manage', 'team'].includes(svc.auditRole(user, svc.getAudit(id))),
      title: (id) => { const a = svc.getAudit(id); return a ? `${a.code} – ${a.name}` : `Kiểm kê #${id}`; },
      link: (id) => `/assets/audits/${id}`,
      watchers: (id) => db.all('SELECT user_id FROM ast_audit_members WHERE audit_id = ?', id).map((r) => r.user_id),
    });

    // Nhắc bảo dưỡng định kỳ — mỗi ngày 07:45: gửi người quản lý tài sản danh sách tài sản đến hạn (mỗi hạn nhắc 1 lần)
    scheduler.daily('assets.maintenance', '07:45', () => {
      const rows = db.all(`SELECT id, code, name, next_maintenance_date, holder_id FROM ast_assets WHERE deleted_at IS NULL
                           AND status IN ('in_use','unused','broken') AND next_maintenance_date IS NOT NULL AND next_maintenance_date <= ?
                           AND (maintenance_notified_for IS NULL OR maintenance_notified_for <> next_maintenance_date) ORDER BY next_maintenance_date`, svc.maintenanceLimit());
      if (!rows.length) return;
      const list = rows.slice(0, 5).map((a) => `${a.code} (${a.next_maintenance_date.split('-').reverse().join('/')})`).join(', ');
      notify.send(svc.managerIds(), {
        type: 'asset.maintenance', title: `${rows.length} tài sản đến hạn bảo dưỡng định kỳ`, body: `${list}${rows.length > 5 ? '…' : ''}`, link: '/assets?maintenance_due=1',
      });
      for (const a of rows) db.run('UPDATE ast_assets SET maintenance_notified_for = next_maintenance_date WHERE id = ?', a.id);
    });
  },

  routes(r, ctx) {
    // Chỉ khớp :id là số; đường dẫn tĩnh (/meta, /moves, /audits, /reports…) chuyển sang route khác
    r.param('id', (req, res, next, id) => (/^\d+$/.test(id) ? next() : next('route')));
    catalogRoutes(r, ctx);
    reportRoutes(r, ctx);
    moveRoutes(r, ctx);
    auditRoutes(r, ctx);
    assetRoutes(r, ctx);
  },

  summary(ctx, user) {
    const { db } = ctx;
    const svc = ctx.assetsService;
    const held = db.value(`SELECT COUNT(*) FROM ast_assets WHERE deleted_at IS NULL AND holder_id = ? AND status IN (${ON_BOOK.map(() => '?').join(',')})`, user.id, ...ON_BOOK);
    const pending = db.value(`SELECT COUNT(*) FROM ast_moves WHERE deleted_at IS NULL AND status = 'pending' AND type IN ('allocate','transfer') AND to_user_id = ?`, user.id);
    const cards = [{ label: 'Tài sản tôi đang giữ', value: held, link: '/assets/mine', tone: 'cyan', icon: 'archive' }];
    if (pending) cards.push({ label: 'Tài sản chờ tôi xác nhận đã nhận', value: pending, link: '/assets/mine', tone: 'orange', icon: 'user-check' });
    const lists = [];
    if (svc.canManage(user)) {
      const reports = db.all(`SELECT m.id, m.code, m.report_kind, m.reason, m.created_at, u.full_name AS reporter,
                                (SELECT group_concat(a.code, ', ') FROM ast_move_items i JOIN ast_assets a ON a.id = i.asset_id WHERE i.move_id = m.id) AS codes
                              FROM ast_moves m LEFT JOIN users u ON u.id = m.created_by
                              WHERE m.deleted_at IS NULL AND m.type = 'report' AND m.status = 'pending' ORDER BY m.id DESC`);
      const broken = db.value(`SELECT COUNT(*) FROM ast_assets WHERE deleted_at IS NULL AND status = 'broken'`);
      const repairing = db.value(`SELECT COUNT(*) FROM ast_assets WHERE deleted_at IS NULL AND status = 'repairing'`);
      const due = db.value(`SELECT COUNT(*) FROM ast_assets WHERE deleted_at IS NULL AND status IN ('in_use','unused','broken')
                            AND next_maintenance_date IS NOT NULL AND next_maintenance_date <= ?`, svc.maintenanceLimit());
      cards.push({
        label: `Tài sản chờ sửa chữa/báo hỏng (${reports.length} báo cáo chờ xác nhận, ${broken} hỏng, ${repairing} đang sửa)`,
        value: reports.length + broken, link: reports.length ? '/assets/moves?type=report&status=pending' : '/assets?status=broken',
        tone: reports.length + broken ? 'red' : 'green', icon: 'alert',
      });
      cards.push({ label: 'Tài sản đến hạn bảo dưỡng', value: due, link: '/assets?maintenance_due=1', tone: due ? 'orange' : 'green', icon: 'clock' });
      lists.push({
        title: 'Báo hỏng, mất tài sản chờ xác nhận', link: '/assets/moves?type=report&status=pending', icon: 'alert', emptyText: 'Không có báo cáo chờ xử lý',
        items: reports.slice(0, 8).map((m) => ({
          title: `${m.codes || ''} — ${m.reason || ''}`.slice(0, 160), subtitle: `${m.reporter || ''}, ${m.created_at.slice(11, 16)} ${m.created_at.slice(8, 10)}/${m.created_at.slice(5, 7)}`,
          link: `/assets/moves/${m.id}`, badge: m.report_kind === 'lost' ? 'Mất' : 'Hỏng', badgeColor: 'red',
        })),
      });
    }
    return { cards, lists };
  },

  search(ctx, user, q) {
    const svc = ctx.assetsService;
    const { where, params } = svc.visibleWhere(user);
    const s = `%${q}%`;
    return ctx.db.all(`SELECT a.id, a.code, a.name, a.status, a.original_cost, u.full_name AS holder FROM ast_assets a LEFT JOIN users u ON u.id = a.holder_id
                       WHERE a.deleted_at IS NULL AND ${where} AND (a.code LIKE ? OR a.name LIKE ? OR a.serial_no LIKE ?) ORDER BY a.code LIMIT 10`, ...params, s, s, s)
      .map((a) => ({ type: 'Tài sản', title: `${a.code} – ${a.name}`, subtitle: `${STATUS[a.status] || ''}${a.holder ? `, ${a.holder}` : ''}${a.original_cost ? `, ${fmtMoney(a.original_cost)}` : ''}`, link: `/assets/${a.id}` }));
  },
};
