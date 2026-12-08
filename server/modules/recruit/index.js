'use strict';
/**
 * Module TUYỂN DỤNG:
 *  - Kế hoạch tuyển dụng năm theo vị trí việc làm (số lượng, hình thức: xét tuyển, thi tuyển viên chức, ký hợp đồng lao động),
 *    trình và duyệt; đề nghị tuyển dụng của phòng, duyệt và đưa vào kế hoạch.
 *  - Đợt tuyển dụng: vị trí, chỉ tiêu, điều kiện, thời hạn nhận hồ sơ, hội đồng (Chủ tịch, Phó Chủ tịch, ủy viên, thư ký),
 *    các vòng cấu hình (vòng 1, vòng 2…) với tiêu chí và thang điểm.
 *  - Ứng viên: hồ sơ, tệp đính kèm, nhập Excel/CSV, phát hiện trùng, bảng kéo thả theo vòng, loại kèm lý do (danh mục).
 *    Hồ sơ ứng viên chỉ người có quyền recruit.manage và thành viên hội đồng của đợt xem (quyền "hội đồng" tự động theo danh sách
 *    hội đồng, không cấp qua vai trò); thành viên hội đồng không thấy thông tin liên hệ.
 *  - Lịch kiểm tra, phỏng vấn; thông báo hội đồng; thư mời ứng viên khi đã cấu hình SMTP (mẫu thư có biến).
 *  - Phiếu chấm từng thành viên theo tiêu chí; tổng hợp (trung bình cộng), cộng điểm ưu tiên cao nhất, xếp hạng, xác định trúng
 *    tuyển theo chỉ tiêu (đồng điểm ở chỉ tiêu cuối: người đứng đầu quyết định); in biên bản kết quả.
 *  - Thông báo kết quả; chuyển người trúng tuyển: tạo tài khoản, hồ sơ nhân sự, khởi tạo hội nhập.
 *  - Báo cáo số hồ sơ theo vòng, tỷ lệ, thời gian tuyển (xuất Excel).
 *  - Thời hạn lưu dữ liệu ứng viên không trúng tuyển (cấu hình) và ẩn danh khi hết hạn (tác vụ hằng ngày) — NĐ 13/2023/NĐ-CP.
 * Căn cứ: Luật Viên chức 2025 (129/2025/QH15), NĐ 259/2026/NĐ-CP (thay NĐ 115/2020, NĐ 85/2023) — ngưỡng cấu hình được.
 */
const { makeService, PERM, CAMPAIGN_STATUS, DEFAULT_REASONS } = require('./service');
const schema = require('./schema');
const { buildPlanRoutes } = require('./routes-plan');
const { buildCampaignRoutes } = require('./routes-campaign');
const { now } = require('../../core/http');

module.exports = {
  id: 'recruit',
  name: 'Tuyển dụng',
  icon: 'user-check',
  order: 83,
  nav: [{ path: '/recruit', label: 'Tuyển dụng', icon: 'user-check', order: 83 }],
  permissions: [
    { code: PERM.view, name: 'Xem kế hoạch, đợt tuyển dụng và báo cáo tổng hợp (không gồm hồ sơ ứng viên)' },
    { code: PERM.manage, name: 'Quản lý tuyển dụng: kế hoạch, đợt, hội đồng, hồ sơ ứng viên, kết quả, chuyển người trúng tuyển (Phòng HCTH)' },
  ],
  roleDefaults: {
    director: [PERM.view],
    hr: [PERM.view, PERM.manage],
    manager: [PERM.view],
    clerk: [], staff: [],
  },
  migrations: schema,

  seed(ctx) {
    const { db } = ctx;
    if (!db.value('SELECT COUNT(*) FROM rc_reject_reasons')) {
      DEFAULT_REASONS.forEach((name, i) => db.insert('rc_reject_reasons', { name, active: 1, sort_order: i, created_at: now(), updated_at: now() }));
    }
  },

  init(ctx) {
    const svc = makeService(ctx);
    ctx.recruitService = svc;
    const { db, entities, scheduler } = ctx;
    const campOf = (id) => (db.get('SELECT campaign_id FROM rc_candidates WHERE id = ? AND deleted_at IS NULL', id) || {}).campaign_id;
    // Tệp hồ sơ ứng viên: chỉ người có quyền recruit.manage và hội đồng của đợt
    entities.register('rc_candidate', {
      canView: (user, id) => { const c = svc.getCampaign(campOf(id)); return !!c && svc.access(user, c).candidates; },
      canComment: () => false,
      canAttach: (user, id) => { const c = svc.getCampaign(campOf(id)); return !!c && svc.hasManage(user) && !['closed', 'cancelled'].includes(c.status); },
      canDeleteFile: (user) => svc.hasManage(user),
      title: (id) => `Hồ sơ ứng viên #${id}`,
      link: (id) => `/recruit/candidates/${id}`,
      watchers: () => [],
    });
    // Văn bản của đợt (thông báo tuyển dụng, quyết định thành lập hội đồng, biên bản…)
    entities.register('rc_campaign', {
      canView: (user, id) => { const c = svc.getCampaign(id); return !!c && svc.access(user, c).view; },
      canComment: (user, id) => { const c = svc.getCampaign(id); return !!c && (svc.canAdmin(user) || !!svc.councilRole(user.id, c.id)); },
      canAttach: (user, id) => { const c = svc.getCampaign(id); return !!c && svc.canAdmin(user); },
      canDeleteFile: (user) => svc.canAdmin(user),
      title: (id) => { const c = svc.getCampaign(id); return c ? `Đợt tuyển dụng: ${c.title}` : `Đợt tuyển dụng #${id}`; },
      link: (id) => `/recruit/campaigns/${id}`,
      watchers: (id) => svc.council(id).map((m) => m.user_id),
    });
    entities.register('rc_plan', {
      canView: (user) => svc.canView(user),
      canAttach: (user) => svc.canAdmin(user),
      title: (id) => { const p = svc.getPlan(id); return p ? `Kế hoạch tuyển dụng: ${p.title}` : `Kế hoạch tuyển dụng #${id}`; },
      link: (id) => `/recruit/plans/${id}`,
      watchers: () => [],
    });
    // Ẩn danh hồ sơ ứng viên không trúng tuyển hết thời hạn lưu (NĐ 13/2023/NĐ-CP)
    scheduler.daily('recruit.retention', '02:40', () => svc.runRetention(null));
  },

  routes(r, ctx) {
    for (const p of ['id', 'iid', 'rsid', 'pid', 'rid', 'cid', 'sid', 'scid']) r.param(p, (req, res, next, v) => (/^\d+$/.test(v) ? next() : next('route')));
    buildPlanRoutes(r, ctx, ctx.recruitService);
    buildCampaignRoutes(r, ctx, ctx.recruitService);
  },

  summary(ctx, user) {
    const svc = ctx.recruitService;
    if (!svc) return null;
    const { db } = ctx;
    const cards = []; const lists = [];
    const pending = svc.pendingSheets(user.id, 50);
    if (pending.length || svc.councilCampaignIds(user.id).length) {
      cards.push({ label: 'Phiếu chấm tuyển dụng tôi cần chấm', value: pending.length, link: '/recruit/scoring', tone: pending.length ? 'orange' : 'green', icon: 'user-check' });
    }
    if (pending.length) {
      lists.push({
        title: 'Phiếu chấm tuyển dụng cần chấm', link: '/recruit/scoring', icon: 'user-check', emptyText: 'Không có phiếu cần chấm',
        items: pending.slice(0, 8).map((x) => ({ title: `${x.full_name}, ${x.round_name}`, subtitle: `${x.campaign_title}, ${svc.fmtDT(x.start_at)}`, link: `/recruit/candidates/${x.candidate_id}?round=${x.round_id}`, badge: 'Chưa chấm', badgeColor: 'orange' })),
      });
    }
    if (svc.isLeader(user) || svc.canAdmin(user)) {
      const reqs = db.value(`SELECT COUNT(*) FROM rc_requests WHERE deleted_at IS NULL AND status = 'pending'`);
      if (reqs) cards.push({ label: 'Đề nghị tuyển dụng của phòng chờ duyệt', value: reqs, link: '/recruit/requests?scope=pending', tone: 'orange', icon: 'user-check' });
    }
    if (svc.isLeader(user)) {
      const plans = db.value(`SELECT COUNT(*) FROM rc_plans WHERE deleted_at IS NULL AND status = 'submitted'`);
      if (plans) cards.push({ label: 'Kế hoạch tuyển dụng chờ duyệt', value: plans, link: '/recruit/plans', tone: 'red', icon: 'user-check' });
    }
    if (svc.canView(user)) {
      const open = db.value(`SELECT COUNT(*) FROM rc_campaigns WHERE deleted_at IS NULL AND status IN ('open','in_progress','finalized')`);
      if (open) cards.push({ label: 'Đợt tuyển dụng đang triển khai', value: open, link: '/recruit/campaigns', tone: 'blue', icon: 'user-check', kind: 'info' });
    }
    if (!cards.length && !lists.length) return null;
    return { cards, lists };
  },

  search(ctx, user, q) {
    const svc = ctx.recruitService;
    if (!svc) return [];
    const ids = svc.canView(user) ? null : svc.councilCampaignIds(user.id);
    if (ids && !ids.length) return [];
    // Chỉ tìm đợt tuyển dụng — không đưa hồ sơ ứng viên (dữ liệu cá nhân) vào tìm kiếm toàn cục
    return ctx.db.all(`SELECT id, code, title, year, status FROM rc_campaigns WHERE deleted_at IS NULL AND (title LIKE ? OR code LIKE ?)
                       ${ids ? `AND id IN (${ids.map(() => '?').join(',')})` : ''} ORDER BY id DESC LIMIT 8`, `%${q}%`, `%${q}%`, ...(ids || []))
      .map((c) => ({ type: 'Tuyển dụng', title: c.title, subtitle: `${c.code || ''}, năm ${c.year}, ${CAMPAIGN_STATUS[c.status]}`, link: `/recruit/campaigns/${c.id}` }));
  },

  portal(ctx, user) {
    const svc = ctx.recruitService;
    if (!svc || !svc.councilCampaignIds(user.id).length) return null;
    const pending = svc.pendingSheets(user.id, 8);
    return {
      title: 'Hội đồng tuyển dụng', icon: 'user-check', link: '/recruit/scoring', order: 90,
      items: [{ label: 'Phiếu chấm cần chấm', value: pending.length, link: '/recruit/scoring', tone: pending.length ? 'orange' : 'green' }],
      list: pending.map((x) => ({ title: `${x.full_name}, ${x.round_name}`, subtitle: x.campaign_title, link: `/recruit/candidates/${x.candidate_id}?round=${x.round_id}` })),
      empty: 'Không có phiếu cần chấm',
    };
  },

  /** Bàn giao khi nhân sự nghỉ, điều chuyển: vai trò trong hội đồng và phân công chấm của các đợt đang mở. */
  handover: async (ctx, { from, to, dryRun } = {}) => {
    const { db } = ctx;
    from = Number(from); to = Number(to);
    const open = `SELECT id FROM rc_campaigns WHERE deleted_at IS NULL AND status IN ('draft','open','in_progress','finalized')`;
    const rows = db.all(`SELECT campaign_id, role FROM rc_council WHERE user_id = ? AND campaign_id IN (${open})`, from);
    if (!dryRun && to && rows.length) {
      db.tx(() => {
        for (const r of rows) {
          if (db.get('SELECT 1 FROM rc_council WHERE campaign_id = ? AND user_id = ?', r.campaign_id, to)) db.run('DELETE FROM rc_council WHERE campaign_id = ? AND user_id = ?', r.campaign_id, from);
          else db.run('UPDATE rc_council SET user_id = ? WHERE campaign_id = ? AND user_id = ?', to, r.campaign_id, from);
          db.run(`UPDATE OR IGNORE rc_schedule_graders SET user_id = ? WHERE user_id = ? AND schedule_id IN (SELECT id FROM rc_schedules WHERE campaign_id = ?)`, to, from, r.campaign_id);
          db.run(`DELETE FROM rc_schedule_graders WHERE user_id = ? AND schedule_id IN (SELECT id FROM rc_schedules WHERE campaign_id = ?)`, from, r.campaign_id);
        }
      });
    }
    return { label: 'Vai trò trong hội đồng tuyển dụng đang mở', count: rows.length };
  },
};
