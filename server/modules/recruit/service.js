'use strict';
/**
 * Nghiệp vụ module TUYỂN DỤNG: hằng số, cấu hình (có căn cứ pháp lý, sửa được), phân quyền xem hồ sơ ứng viên
 * (chỉ người có quyền tuyển dụng và thành viên hội đồng của đợt), tổng hợp điểm, xác định người trúng tuyển,
 * phát hiện trùng, nhập Excel/CSV, ẩn danh khi hết thời hạn lưu, liên kết Hồ sơ nhân sự và Hội nhập.
 */
const crypto = require('crypto');
const { now, today, unaccent, badRequest } = require('../../core/http');

const PERM = { view: 'recruit.view', manage: 'recruit.manage' };

const METHODS = { xet_tuyen: 'Xét tuyển viên chức', thi_tuyen: 'Thi tuyển viên chức', hdld: 'Ký hợp đồng lao động' };
const PLAN_STATUS = { draft: 'Đang soạn', submitted: 'Chờ duyệt', approved: 'Đã duyệt', rejected: 'Không duyệt' };
const REQ_STATUS = { pending: 'Chờ duyệt', approved: 'Đã duyệt', rejected: 'Không duyệt', cancelled: 'Đã hủy' };
const CAMPAIGN_STATUS = {
  draft: 'Đang chuẩn bị', open: 'Đang nhận hồ sơ', in_progress: 'Đang tổ chức xét chọn', finalized: 'Đã xác định kết quả',
  announced: 'Đã thông báo kết quả', closed: 'Đã kết thúc', cancelled: 'Đã hủy',
};
const COUNCIL_ROLES = { chair: 'Chủ tịch hội đồng', vice_chair: 'Phó Chủ tịch hội đồng', secretary: 'Ủy viên kiêm thư ký', member: 'Ủy viên' };
const ROUND_KINDS = {
  screening: 'Kiểm tra điều kiện, tiêu chuẩn', mcq: 'Thi trắc nghiệm kiến thức chung', interview: 'Phỏng vấn',
  written: 'Thi viết', practical: 'Thực hành',
};
const SCORING = { sheet: 'Phiếu chấm của hội đồng theo tiêu chí', direct: 'Nhập điểm trực tiếp', pass_fail: 'Đạt hoặc không đạt' };
const RESULT = { passed: 'Trúng tuyển', not_passed: 'Không trúng tuyển', tie: 'Đồng điểm, chờ người đứng đầu quyết định' };
const GENDERS = ['Nam', 'Nữ'];

const LEGAL_BASIS = 'Luật Viên chức số 129/2025/QH15 (hiệu lực 01/7/2026); Nghị định 259/2026/NĐ-CP về tuyển dụng, sử dụng và quản lý viên chức '
  + '(thay thế Nghị định 115/2020/NĐ-CP và Nghị định 85/2023/NĐ-CP); Nghị định 13/2023/NĐ-CP về bảo vệ dữ liệu cá nhân. '
  + 'Đợt tuyển dụng theo kế hoạch được duyệt trước 01/7/2026 có thể áp dụng quy định cũ theo điều khoản chuyển tiếp.';

/** Cấu hình mặc định — HCTH đối chiếu văn bản gốc và chỉnh tại trang Cấu hình. */
const DEFAULT_CFG = {
  pass_score: 50,                 // điểm vòng 2 tối thiểu để được xét trúng tuyển (thang 100)
  round1_pass_percent: 50,        // vòng 1 trắc nghiệm: trả lời đúng từ 50% số câu mỗi phần trở lên
  priority_for_hdld: false,       // cộng điểm ưu tiên cho đợt ký hợp đồng lao động
  apply_min_days: 30,             // thời hạn nhận phiếu đăng ký dự tuyển tối thiểu (ngày) — cảnh báo khi đặt ngắn hơn
  complete_days: 30,              // thời hạn người trúng tuyển hoàn thiện hồ sơ (ngày) — dùng trong thư thông báo
  retention_months: 12,           // thời hạn lưu dữ liệu ứng viên không trúng tuyển, tính từ ngày thông báo kết quả
  contact_phone: '028 222222 55',
  notes: 'Ngưỡng điểm, đối tượng ưu tiên và thời hạn mặc định lấy theo Nghị định 259/2026/NĐ-CP (kế thừa Nghị định 115/2020, 85/2023). HCTH đối chiếu văn bản gốc trước khi áp dụng.',
};
const DEFAULT_PRIORITIES = [
  { code: 'UT1', points: 7.5, label: 'Anh hùng Lực lượng vũ trang nhân dân, Anh hùng Lao động, thương binh, người hưởng chính sách như thương binh, thương binh loại B' },
  { code: 'UT2', points: 5, label: 'Người dân tộc thiểu số; sĩ quan, quân nhân chuyên nghiệp phục viên, sĩ quan và hạ sĩ quan Công an nhân dân xuất ngũ; người làm công tác cơ yếu chuyển ngành; sĩ quan dự bị; con liệt sĩ, con thương binh, con bệnh binh, con của người hưởng chính sách như thương binh, con của thương binh loại B, con đẻ của người hoạt động kháng chiến bị nhiễm chất độc hóa học, con Anh hùng Lực lượng vũ trang nhân dân, con Anh hùng Lao động' },
  { code: 'UT3', points: 2.5, label: 'Người hoàn thành nghĩa vụ quân sự, nghĩa vụ tham gia Công an nhân dân; công nhân, viên chức quốc phòng thôi việc; đội viên thanh niên xung phong, trí thức trẻ tình nguyện' },
  { code: 'UT4', points: 1.5, label: 'Cán bộ công đoàn trưởng thành từ cơ sở, trong phong trào công nhân' },
];
const TEMPLATE_VARS = {
  ho_ten: 'Họ và tên ứng viên', dot_tuyen_dung: 'Tên đợt tuyển dụng', vi_tri: 'Vị trí dự tuyển', vong: 'Tên vòng', thoi_gian: 'Thời gian (lịch)',
  dia_diem: 'Địa điểm (lịch)', co_quan: 'Tên cơ quan', dien_thoai: 'Điện thoại liên hệ', tong_diem: 'Tổng điểm (đã cộng ưu tiên)',
  han_hoan_thien: 'Số ngày hoàn thiện hồ sơ', thoi_han_luu: 'Số tháng lưu hồ sơ ứng viên không trúng tuyển', ngay_thong_bao: 'Ngày gửi thư',
};
const DEFAULT_TEMPLATES = {
  invite: {
    subject: 'Thư mời dự {{vong}}, {{dot_tuyen_dung}}',
    body: 'Kính gửi Anh/Chị {{ho_ten}},\n\n{{co_quan}} trân trọng mời Anh/Chị tham dự {{vong}} của {{dot_tuyen_dung}}, vị trí dự tuyển: {{vi_tri}}.\n\nThời gian: {{thoi_gian}}\nĐịa điểm: {{dia_diem}}\n\nĐề nghị Anh/Chị có mặt trước giờ bắt đầu 15 phút và mang theo giấy tờ tùy thân có ảnh để đối chiếu.\nMọi thắc mắc xin liên hệ Phòng Hành chính – Tổng hợp, điện thoại {{dien_thoai}}.',
  },
  result_pass: {
    subject: 'Thông báo kết quả tuyển dụng, {{dot_tuyen_dung}}',
    body: 'Kính gửi Anh/Chị {{ho_ten}},\n\n{{co_quan}} thông báo Anh/Chị đã trúng tuyển vị trí {{vi_tri}} trong {{dot_tuyen_dung}}, tổng điểm {{tong_diem}}.\n\nĐề nghị Anh/Chị liên hệ Phòng Hành chính – Tổng hợp để hoàn thiện hồ sơ tuyển dụng trong thời hạn {{han_hoan_thien}} ngày kể từ ngày nhận được thông báo này.\nĐiện thoại liên hệ: {{dien_thoai}}.',
  },
  result_fail: {
    subject: 'Thông báo kết quả tuyển dụng, {{dot_tuyen_dung}}',
    body: 'Kính gửi Anh/Chị {{ho_ten}},\n\n{{co_quan}} trân trọng cảm ơn Anh/Chị đã quan tâm dự tuyển vị trí {{vi_tri}} trong {{dot_tuyen_dung}}. Kết quả: Anh/Chị chưa trúng tuyển trong đợt này.\n\nTheo quy định về bảo vệ dữ liệu cá nhân, thông tin của Anh/Chị được lưu {{thoi_han_luu}} tháng kể từ ngày thông báo kết quả, sau đó được xóa thông tin nhận dạng.\nĐiện thoại liên hệ: {{dien_thoai}}.',
  },
};
const DEFAULT_REASONS = [
  'Không đáp ứng điều kiện, tiêu chuẩn dự tuyển', 'Hồ sơ không đầy đủ, không đúng thời hạn', 'Không có mặt tại buổi kiểm tra, phỏng vấn',
  'Kết quả vòng không đạt yêu cầu', 'Ứng viên rút hồ sơ', 'Lý do khác',
];
/** Vòng mặc định theo hình thức (sửa được trong từng đợt). */
const DEFAULT_CRITERIA = [
  { name: 'Kiến thức chuyên môn, nghiệp vụ theo vị trí việc làm', max_score: 40 },
  { name: 'Kỹ năng phân tích, giải quyết tình huống', max_score: 30 },
  { name: 'Hiểu biết về chức năng, nhiệm vụ của Ban và vị trí dự tuyển', max_score: 20 },
  { name: 'Kỹ năng giao tiếp, trình bày', max_score: 10 },
];
function defaultRounds(method, cfg) {
  const v2 = { name: 'Vòng 2: Kiểm tra nghiệp vụ chuyên ngành (phỏng vấn)', kind: 'interview', scoring: 'sheet', max_score: 100, pass_score: cfg.pass_score, is_final: 1, criteria: DEFAULT_CRITERIA };
  if (method === 'thi_tuyen') {
    return [
      { name: 'Vòng 1: Thi trắc nghiệm kiến thức chung', kind: 'mcq', scoring: 'direct', max_score: 100, pass_score: cfg.round1_pass_percent, is_final: 0, description: 'Nhập tỷ lệ phần trăm số câu trả lời đúng; đạt khi từ ngưỡng cấu hình trở lên ở mỗi phần thi.' },
      { ...v2, name: 'Vòng 2: Thi môn nghiệp vụ chuyên ngành' },
    ];
  }
  if (method === 'hdld') {
    return [
      { name: 'Vòng 1: Sơ tuyển hồ sơ', kind: 'screening', scoring: 'pass_fail', max_score: 100, pass_score: 0, is_final: 0 },
      { ...v2, name: 'Vòng 2: Phỏng vấn' },
    ];
  }
  return [
    { name: 'Vòng 1: Kiểm tra điều kiện, tiêu chuẩn theo Phiếu đăng ký dự tuyển', kind: 'screening', scoring: 'pass_fail', max_score: 100, pass_score: 0, is_final: 0 },
    v2,
  ];
}

const round2 = (n) => (n === null || n === undefined ? null : Math.round(Number(n) * 100) / 100);
const fmtD = (s) => (s ? `${String(s).slice(8, 10)}/${String(s).slice(5, 7)}/${String(s).slice(0, 4)}` : '');
const fmtDT = (s) => (s ? `${String(s).slice(11, 16)} ngày ${fmtD(s)}` : '');
const digits = (s) => String(s || '').replace(/\D/g, '');

function makeService(ctx) {
  const { db, rbac, settings } = ctx;
  const T = () => now();

  // ------------------------------------------------------------------ Cấu hình
  const cfg = () => ({ ...DEFAULT_CFG, ...(settings.get('recruit.config', {}) || {}) });
  const priorities = () => { const v = settings.get('recruit.priorities', null); return Array.isArray(v) && v.length ? v : DEFAULT_PRIORITIES; };
  const templates = () => { const v = settings.get('recruit.templates', {}) || {}; const out = {}; for (const k of Object.keys(DEFAULT_TEMPLATES)) out[k] = { ...DEFAULT_TEMPLATES[k], ...(v[k] || {}) }; return out; };
  const priorityPoints = (code) => { if (!code) return 0; const p = priorities().find((x) => x.code === code); return p ? Number(p.points) || 0 : 0; };

  // ------------------------------------------------------------------ Phân quyền
  /** Quyền dữ liệu ứng viên (dữ liệu cá nhân): kiểm trực tiếp, quản trị hệ thống '*' không tự xem được. */
  const hasManage = (user) => !!user && user.perms.has(PERM.manage);
  /** Cấu hình chung (kế hoạch, đợt, vòng, hội đồng): theo quyền thường (gồm cả quản trị hệ thống). */
  const canAdmin = (user) => rbac.can(user, PERM.manage);
  const isLeader = (user) => !!user && (user.roles.includes('director') || user.id === rbac.directorId());
  const canView = (user) => rbac.can(user, PERM.view) || canAdmin(user) || isLeader(user);
  const councilRole = (uid, cid) => (db.get('SELECT role FROM rc_council WHERE campaign_id = ? AND user_id = ?', cid, uid) || {}).role || null;
  const councilCampaignIds = (uid) => db.all(`SELECT c.campaign_id FROM rc_council c JOIN rc_campaigns k ON k.id = c.campaign_id
                                             WHERE c.user_id = ? AND k.deleted_at IS NULL`, uid).map((r) => r.campaign_id);
  /** Quyền trên một đợt. */
  function access(user, c) {
    const role = c ? councilRole(user.id, c.id) : null;
    const manage = hasManage(user);
    return {
      role,
      view: canView(user) || !!role,
      config: canAdmin(user),
      candidates: manage || !!role,
      manageCandidates: manage,
      secretary: manage || role === 'secretary',
      allSheets: manage || ['chair', 'vice_chair', 'secretary'].includes(role),
      score: !!role,
    };
  }
  /** Người dùng là trưởng/phó phòng (hoặc người quản lý) của các phòng nào — được lập đề nghị tuyển dụng. */
  const requestDeptIds = (user) => [...new Set([...(user.managedDeptIds || []), ...(user.is_manager && user.department_id ? [user.department_id] : [])])];

  // ------------------------------------------------------------------ Đọc dữ liệu
  const getPlan = (id) => db.get('SELECT * FROM rc_plans WHERE id = ? AND deleted_at IS NULL', id);
  const getCampaign = (id) => db.get('SELECT * FROM rc_campaigns WHERE id = ? AND deleted_at IS NULL', id);
  const getCandidate = (id) => db.get('SELECT * FROM rc_candidates WHERE id = ? AND deleted_at IS NULL', id);
  const rounds = (cid) => db.all('SELECT * FROM rc_rounds WHERE campaign_id = ? AND deleted_at IS NULL ORDER BY seq, id', cid);
  const getRound = (id) => db.get('SELECT * FROM rc_rounds WHERE id = ? AND deleted_at IS NULL', id);
  const criteria = (rid) => db.all('SELECT * FROM rc_criteria WHERE round_id = ? AND deleted_at IS NULL ORDER BY sort_order, id', rid);
  const positionsOf = (cid) => db.all(`SELECT p.*, d.name AS department_name,
      (SELECT COUNT(*) FROM rc_candidates x WHERE x.cpos_id = p.id AND x.deleted_at IS NULL) AS candidate_count
      FROM rc_campaign_positions p LEFT JOIN departments d ON d.id = p.department_id
      WHERE p.campaign_id = ? AND p.deleted_at IS NULL ORDER BY p.sort_order, p.id`, cid);
  const council = (cid) => db.all(`SELECT c.user_id, c.role, c.note, u.full_name, u.title, d.name AS department_name FROM rc_council c
      JOIN users u ON u.id = c.user_id LEFT JOIN departments d ON d.id = u.department_id WHERE c.campaign_id = ?
      ORDER BY CASE c.role WHEN 'chair' THEN 0 WHEN 'vice_chair' THEN 1 WHEN 'member' THEN 2 ELSE 3 END, u.full_name`, cid);
  const finalRound = (cid) => { const rs = rounds(cid); return rs.find((r) => r.is_final) || rs[rs.length - 1] || null; };
  const reasonName = (id) => (id ? (db.get('SELECT name FROM rc_reject_reasons WHERE id = ?', id) || {}).name || null : null);

  function hist(campaignId, candidateId, uid, action, text) {
    db.run('INSERT INTO rc_history (campaign_id, candidate_id, user_id, action, text, created_at) VALUES (?, ?, ?, ?, ?, ?)',
      campaignId || null, candidateId || null, uid || null, action, String(text || '').slice(0, 500), T());
  }

  // ------------------------------------------------------------------ Vị trí việc làm (module Hồ sơ)
  async function hrmPositions() {
    const h = ctx.hrmService;
    if (!h || typeof h.positions !== 'function') return null;
    try {
      const list = await h.positions();
      if (!Array.isArray(list)) return null;
      return list.map((p) => ({ id: Number(p.id), name: String(p.name || p.title || p.label || '').trim(), department_id: p.department_id || null }))
        .filter((p) => Number.isInteger(p.id) && p.name);
    } catch (e) { console.error('[recruit] hrmService.positions:', e.message); return null; }
  }
  /** Gợi ý tên vị trí (khi chưa có danh mục vị trí việc làm): tên đã dùng trong tuyển dụng và trong hồ sơ nhân sự. */
  function positionSuggestions() {
    const names = new Set();
    for (const t of ['rc_plan_items', 'rc_requests', 'rc_campaign_positions']) {
      db.all(`SELECT DISTINCT position_name FROM ${t} WHERE deleted_at IS NULL AND position_name IS NOT NULL LIMIT 200`).forEach((r) => names.add(r.position_name));
    }
    if (tableExists('hrm_profiles')) db.all(`SELECT DISTINCT job_position FROM hrm_profiles WHERE job_position IS NOT NULL AND job_position <> '' LIMIT 200`).forEach((r) => names.add(r.job_position));
    return [...names].sort((a, b) => a.localeCompare(b, 'vi'));
  }
  const tableExists = (name) => !!db.get(`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?`, name);

  // ------------------------------------------------------------------ Tổng hợp điểm
  /** Tổng điểm một phiếu: cộng điểm từng tiêu chí (giới hạn 0..tối đa tiêu chí). */
  function sheetTotal(items, crit) {
    let sum = 0;
    for (const c of crit) {
      const v = Number((items || {})[c.id]);
      if (Number.isFinite(v)) sum += Math.min(Math.max(v, 0), Number(c.max_score));
    }
    return round2(sum);
  }
  /** Tổng hợp điểm vòng chấm bằng phiếu: điểm vòng = trung bình cộng tổng điểm các phiếu đã nộp. */
  function aggregateRound(round, uid) {
    if (round.scoring !== 'sheet') return { updated: 0 };
    const cands = db.all(`SELECT id FROM rc_candidates WHERE campaign_id = ? AND deleted_at IS NULL AND status = 'active' AND round_seq >= ?`, round.campaign_id, round.seq);
    let updated = 0;
    for (const c of cands) {
      const sheets = db.all(`SELECT total FROM rc_scores WHERE candidate_id = ? AND round_id = ? AND status = 'submitted'`, c.id, round.id);
      if (!sheets.length) continue;
      const avg = round2(sheets.reduce((s, x) => s + (Number(x.total) || 0), 0) / sheets.length);
      const passed = avg >= Number(round.pass_score) ? 1 : 0;
      db.run(`INSERT INTO rc_round_results (candidate_id, round_id, score, passed, sheets, decided_by, decided_at) VALUES (?, ?, ?, ?, ?, ?, ?)
              ON CONFLICT(candidate_id, round_id) DO UPDATE SET score = excluded.score, passed = excluded.passed, sheets = excluded.sheets,
              decided_by = excluded.decided_by, decided_at = excluded.decided_at`, c.id, round.id, avg, passed, sheets.length, uid, T());
      updated++;
    }
    return { updated };
  }
  const resultOf = (cid, rid) => db.get('SELECT * FROM rc_round_results WHERE candidate_id = ? AND round_id = ?', cid, rid) || null;

  /** Rút ứng viên khỏi vòng hiện tại khi không đạt; ứng viên đạt được chuyển sang vòng kế tiếp. */
  function advanceRound(round, uid) {
    const rs = rounds(round.campaign_id);
    const next = rs.find((r) => r.seq > round.seq);
    const reason = db.get(`SELECT id FROM rc_reject_reasons WHERE name = 'Kết quả vòng không đạt yêu cầu' AND deleted_at IS NULL`);
    const cands = db.all(`SELECT * FROM rc_candidates WHERE campaign_id = ? AND deleted_at IS NULL AND status = 'active' AND round_seq = ?`, round.campaign_id, round.seq);
    const out = { advanced: 0, rejected: 0, pending: 0 };
    db.tx(() => {
      for (const c of cands) {
        const r = resultOf(c.id, round.id);
        if (!r || r.passed === null || r.passed === undefined) { out.pending++; continue; }
        if (r.passed) {
          if (next) { db.update('rc_candidates', c.id, { round_seq: next.seq, updated_at: T() }); hist(c.campaign_id, c.id, uid, 'advance', `chuyển sang ${next.name}`); out.advanced++; }
        } else {
          db.update('rc_candidates', c.id, {
            status: 'rejected', reject_reason_id: reason ? reason.id : null, reject_note: `Không đạt ${round.name}`, rejected_round: round.seq, rejected_at: T(), rejected_by: uid, updated_at: T(),
          });
          hist(c.campaign_id, c.id, uid, 'reject', `không đạt ${round.name}`);
          out.rejected++;
        }
      }
    });
    return out;
  }

  /** Xác định người trúng tuyển theo chỉ tiêu từng vị trí: điểm vòng cuối + điểm ưu tiên (cao nhất), xếp từ cao xuống thấp. */
  function finalize(campaign, uid) {
    const fr = finalRound(campaign.id);
    if (!fr) throw badRequest('Đợt tuyển dụng chưa có vòng xét chọn');
    if (fr.scoring === 'sheet') aggregateRound(fr, uid);
    const c = cfg();
    const usePriority = campaign.method !== 'hdld' || c.priority_for_hdld;
    const summary = [];
    db.tx(() => {
      db.run(`UPDATE rc_candidates SET final_score = NULL, priority_points = NULL, total_score = NULL, rank_no = NULL, result = NULL, result_note = NULL
              WHERE campaign_id = ? AND deleted_at IS NULL`, campaign.id);
      for (const pos of positionsOf(campaign.id)) {
        const list = db.all(`SELECT * FROM rc_candidates WHERE campaign_id = ? AND cpos_id = ? AND deleted_at IS NULL AND status = 'active'`, campaign.id, pos.id);
        const scored = [];
        for (const cand of list) {
          const r = cand.round_seq >= fr.seq ? resultOf(cand.id, fr.id) : null;
          const score = r && r.score !== null && r.score !== undefined ? Number(r.score) : null;
          const pts = usePriority ? priorityPoints(cand.priority_code) : 0;
          const eligible = score !== null && (fr.scoring === 'pass_fail' ? r.passed === 1 : score >= Number(fr.pass_score));
          const total = score !== null ? round2(score + pts) : null;
          db.update('rc_candidates', cand.id, { final_score: score, priority_points: pts || 0, total_score: total, result: 'not_passed', result_note: eligible ? null : (score === null ? 'Chưa có kết quả vòng cuối' : 'Điểm vòng cuối dưới mức tối thiểu') });
          if (eligible) scored.push({ id: cand.id, score, total });
        }
        scored.sort((a, b) => b.total - a.total || b.score - a.score);
        scored.forEach((s, i) => db.update('rc_candidates', s.id, { rank_no: i + 1 }));
        const quota = Number(pos.quota) || 0;
        let passed = 0; let ties = 0;
        if (quota > 0 && scored.length) {
          const cut = scored[Math.min(quota, scored.length) - 1];
          const above = scored.filter((s) => s.total > cut.total || (s.total === cut.total && s.score > cut.score));
          const tied = scored.filter((s) => s.total === cut.total && s.score === cut.score);
          for (const s of above) { db.update('rc_candidates', s.id, { result: 'passed' }); passed++; }
          if (above.length + tied.length <= quota) { for (const s of tied) { db.update('rc_candidates', s.id, { result: 'passed' }); passed++; } } else {
            for (const s of tied) { db.update('rc_candidates', s.id, { result: 'tie', result_note: `Đồng tổng điểm và điểm vòng cuối; còn ${quota - above.length} chỉ tiêu cho ${tied.length} người` }); ties++; }
          }
        }
        summary.push({ position: pos.position_name, quota, eligible: scored.length, passed, ties });
      }
      db.update('rc_campaigns', campaign.id, { status: 'finalized', finalized_at: T(), finalized_by: uid, updated_at: T() });
      hist(campaign.id, null, uid, 'finalize', `xác định kết quả: ${summary.map((s) => `${s.position} ${s.passed}/${s.quota}${s.ties ? `, ${s.ties} đồng điểm` : ''}`).join('; ')}`);
    });
    return summary;
  }

  // ------------------------------------------------------------------ Trùng hồ sơ
  function findDuplicates(c, { excludeId = 0 } = {}) {
    const out = [];
    const name = unaccent(c.full_name || '').replace(/\s+/g, ' ').trim();
    const phone = digits(c.phone);
    const email = String(c.email || '').trim().toLowerCase();
    const rows = db.all(`SELECT x.id, x.campaign_id, x.full_name, x.birth_date, x.phone, x.email, k.title AS campaign_title FROM rc_candidates x
                         JOIN rc_campaigns k ON k.id = x.campaign_id
                         WHERE x.deleted_at IS NULL AND x.anonymized_at IS NULL AND x.id <> ?
                           AND (lower(x.email) = ? OR (x.birth_date = ? AND x.birth_date IS NOT NULL) OR (? <> '' AND x.phone LIKE ?))`,
    excludeId, email || '\u0000', c.birth_date || '\u0000', phone.length >= 8 ? phone.slice(-8) : '', phone.length >= 8 ? `%${phone.slice(-8)}%` : '\u0000');
    for (const x of rows) {
      const reasons = [];
      if (email && String(x.email || '').toLowerCase() === email) reasons.push('trùng email');
      if (phone.length >= 8 && digits(x.phone).endsWith(phone.slice(-8))) reasons.push('trùng số điện thoại');
      if (c.birth_date && x.birth_date === c.birth_date && unaccent(x.full_name).replace(/\s+/g, ' ').trim() === name) reasons.push('trùng họ tên và ngày sinh');
      if (reasons.length) out.push({ id: x.id, campaign_id: x.campaign_id, campaign_title: x.campaign_title, full_name: x.full_name, same_campaign: x.campaign_id === c.campaign_id, reasons });
    }
    return out;
  }

  // ------------------------------------------------------------------ Mẫu thư
  function renderTemplate(tpl, vars) {
    const fill = (s) => String(s || '').replace(/\{\{\s*([a-z_]+)\s*\}\}/g, (m, k) => (vars[k] !== undefined && vars[k] !== null ? String(vars[k]) : ''));
    return { subject: fill(tpl.subject).replace(/[\r\n]+/g, ' ').slice(0, 250), body: fill(tpl.body) };
  }
  function baseVars(campaign, cand, pos) {
    const c = cfg();
    return {
      ho_ten: cand.full_name, dot_tuyen_dung: campaign.title, vi_tri: pos ? pos.position_name : '', co_quan: settings.get('org.name', 'Ban Quản lý dự án đầu tư xây dựng phường Bình Quới'),
      dien_thoai: c.contact_phone, han_hoan_thien: c.complete_days, thoi_han_luu: c.retention_months, ngay_thong_bao: fmtD(today()),
      tong_diem: cand.total_score !== null && cand.total_score !== undefined ? String(cand.total_score).replace('.', ',') : '',
    };
  }
  /** Xếp thư cho ứng viên vào hàng đợi (chỉ khi đã cấu hình SMTP và ứng viên có email hợp lệ). */
  function mailCandidate(kind, campaign, cand, extraVars = {}) {
    if (!ctx.mail || !ctx.mail.isConfigured() || !cand.email || cand.anonymized_at) return false;
    const pos = cand.cpos_id ? db.get('SELECT * FROM rc_campaign_positions WHERE id = ?', cand.cpos_id) : null;
    const msg = renderTemplate(templates()[kind], { ...baseVars(campaign, cand, pos), ...extraVars });
    const body = ctx.mail.layout({ title: msg.subject, lines: msg.body.split(/\n{2,}/) });
    return !!ctx.mail.enqueue({ to: cand.email, subject: msg.subject, text: body.text, html: body.html, kind: `recruit.${kind}` });
  }

  // ------------------------------------------------------------------ Nhập Excel / CSV
  function parseCsv(text) {
    const s = String(text || '').replace(/^﻿/, '');
    const first = s.split(/\r?\n/)[0] || '';
    const delim = (first.match(/;/g) || []).length > (first.match(/,/g) || []).length ? ';' : ',';
    const rows = []; let row = []; let cur = ''; let q = false;
    for (let i = 0; i < s.length; i++) {
      const ch = s[i];
      if (q) {
        if (ch === '"') { if (s[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += ch;
      } else if (ch === '"') q = true;
      else if (ch === delim) { row.push(cur); cur = ''; } else if (ch === '\n' || ch === '\r') {
        if (ch === '\r' && s[i + 1] === '\n') i++;
        row.push(cur); cur = ''; if (row.some((x) => String(x).trim())) rows.push(row); row = [];
      } else cur += ch;
    }
    row.push(cur); if (row.some((x) => String(x).trim())) rows.push(row);
    return rows;
  }
  const IMPORT_COLS = [
    ['full_name', 'Họ và tên', ['ho va ten', 'ho ten', 'ten ung vien']],
    ['birth_date', 'Ngày sinh', ['ngay sinh']],
    ['gender', 'Giới tính', ['gioi tinh']],
    ['phone', 'Điện thoại', ['dien thoai', 'so dien thoai', 'sdt']],
    ['email', 'Email', ['email', 'thu dien tu']],
    ['address', 'Địa chỉ liên hệ', ['dia chi', 'dia chi lien he']],
    ['education_level', 'Trình độ', ['trinh do', 'trinh do chuyen mon']],
    ['major', 'Chuyên ngành', ['chuyen nganh']],
    ['school', 'Cơ sở đào tạo', ['co so dao tao', 'truong', 'truong dao tao']],
    ['position', 'Vị trí dự tuyển', ['vi tri du tuyen', 'vi tri']],
    ['priority', 'Đối tượng ưu tiên', ['doi tuong uu tien', 'uu tien']],
    ['consent', 'Đồng ý xử lý dữ liệu cá nhân', ['dong y xu ly du lieu ca nhan', 'dong y']],
    ['note', 'Ghi chú', ['ghi chu']],
  ];
  function parseDateLoose(v) {
    const s = String(v ?? '').trim();
    if (!s) return null;
    if (/^\d+(\.\d+)?$/.test(s) && Number(s) > 1000) {
      const { excelSerialToYmd } = require('../../lib/xlsx');
      return excelSerialToYmd(Number(s));
    }
    let m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s);
    if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
    m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(s);
    if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
    return undefined;
  }
  function validBirth(d) {
    if (!d) return true;
    const y = Number(d.slice(0, 4));
    const dt = new Date(`${d}T00:00:00`);
    return !isNaN(dt) && y >= 1940 && d <= today();
  }
  /** Phân tích tệp nhập → { rows: [{line, data, errors, duplicates}], unknownHeaders }. */
  function parseImport(campaign, table) {
    if (!table.length) throw badRequest('Tệp không có dữ liệu');
    const head = table[0].map((h) => unaccent(h).replace(/[*()]/g, '').replace(/\s+/g, ' ').trim());
    const map = head.map((h) => { const c = IMPORT_COLS.find(([, label, alias]) => unaccent(label) === h || alias.includes(h)); return c ? c[0] : null; });
    if (!map.includes('full_name')) throw badRequest('Thiếu cột “Họ và tên” (xem tệp mẫu)');
    const posList = positionsOf(campaign.id);
    const prios = priorities();
    const seen = new Set();
    const out = [];
    table.slice(1).forEach((cells, i) => {
      const raw = {}; map.forEach((k, j) => { if (k) raw[k] = String(cells[j] ?? '').trim(); });
      if (!Object.values(raw).some(Boolean)) return;
      const d = { campaign_id: campaign.id }; const errors = [];
      d.full_name = (raw.full_name || '').replace(/\s+/g, ' ').slice(0, 120);
      if (!d.full_name) errors.push('thiếu họ và tên');
      if (raw.birth_date) { const v = parseDateLoose(raw.birth_date); if (v === undefined || !validBirth(v)) errors.push(`ngày sinh không hợp lệ "${raw.birth_date}"`); else d.birth_date = v; }
      if (raw.gender) { const g = unaccent(raw.gender); d.gender = g.startsWith('nu') ? 'Nữ' : g.startsWith('nam') ? 'Nam' : null; if (!d.gender) errors.push(`giới tính không hợp lệ "${raw.gender}"`); }
      if (raw.email) { if (!ctx.mail.EMAIL_RE.test(raw.email)) errors.push(`email không hợp lệ "${raw.email}"`); else d.email = raw.email.toLowerCase().slice(0, 120); }
      if (raw.phone) d.phone = raw.phone.slice(0, 30);
      for (const k of ['address', 'education_level', 'major', 'school', 'note']) if (raw[k]) d[k] = raw[k].slice(0, k === 'note' ? 2000 : 300);
      if (raw.position) {
        const p = posList.find((x) => unaccent(x.position_name) === unaccent(raw.position));
        if (!p) errors.push(`không có vị trí "${raw.position}" trong đợt`); else d.cpos_id = p.id;
      } else if (posList.length === 1) d.cpos_id = posList[0].id;
      else errors.push('thiếu vị trí dự tuyển');
      if (raw.priority) {
        const p = prios.find((x) => x.code.toLowerCase() === raw.priority.toLowerCase() || unaccent(x.label).startsWith(unaccent(raw.priority)));
        if (!p) errors.push(`không xác định được đối tượng ưu tiên "${raw.priority}" (dùng mã ${prios.map((x) => x.code).join(', ')})`); else d.priority_code = p.code;
      }
      d.consent = ['co', 'x', '1', 'dong y', 'yes'].includes(unaccent(raw.consent || '')) ? 1 : 0;
      const key = `${unaccent(d.full_name)}|${d.birth_date || ''}|${d.email || ''}`;
      if (seen.has(key)) errors.push('trùng dòng khác trong tệp');
      seen.add(key);
      const duplicates = d.full_name ? findDuplicates(d) : [];
      out.push({ line: i + 2, data: d, errors, duplicates });
    });
    return { rows: out, unknownHeaders: table[0].filter((h, j) => String(h).trim() && !map[j]) };
  }

  // ------------------------------------------------------------------ Ẩn danh khi hết hạn lưu
  /** Ứng viên không trúng tuyển (hoặc của đợt đã hủy) quá thời hạn lưu kể từ ngày thông báo kết quả / hủy đợt. */
  function retentionDue() {
    const months = Math.max(1, Number(cfg().retention_months) || 12);
    const d = new Date(); d.setMonth(d.getMonth() - months);
    const cutoff = now(d);
    return db.all(`SELECT x.id, x.campaign_id FROM rc_candidates x JOIN rc_campaigns k ON k.id = x.campaign_id
                   WHERE x.deleted_at IS NULL AND x.anonymized_at IS NULL AND x.hired_user_id IS NULL
                     AND (x.result IS NULL OR x.result <> 'passed')
                     AND COALESCE(k.announced_at, k.cancelled_at, k.closed_at) IS NOT NULL
                     AND COALESCE(k.announced_at, k.cancelled_at, k.closed_at) < ?`, cutoff);
  }
  function anonymize(ids, uid = null) {
    let n = 0;
    for (const id of ids) {
      db.tx(() => {
        const files = db.all(`SELECT * FROM files WHERE entity = 'rc_candidate' AND entity_id = ? AND deleted_at IS NULL`, id);
        for (const f of files) {
          try { require('fs').unlinkSync(ctx.files.absPath(f)); } catch (_) { /* tệp có thể đã mất */ }
          db.run('UPDATE files SET deleted_at = ?, deleted_by = ?, original_name = ? WHERE id = ?', T(), uid, 'tep-da-xoa', f.id);
        }
        const birthYear = (db.get('SELECT birth_date FROM rc_candidates WHERE id = ?', id) || {}).birth_date;
        db.run(`UPDATE rc_candidates SET full_name = ?, birth_date = ?, phone = NULL, email = NULL, address = NULL, school = NULL, note = NULL,
                reject_note = NULL, result_note = NULL, anonymized_at = ?, updated_at = ? WHERE id = ?`,
        `Ứng viên ẩn danh #${id}`, birthYear ? `${String(birthYear).slice(0, 4)}-01-01` : null, T(), T(), id);
        db.run('UPDATE rc_scores SET comment = NULL WHERE candidate_id = ?', id);
        db.run('UPDATE rc_history SET text = ? WHERE candidate_id = ?', '(đã ẩn danh)', id);
      });
      n++;
    }
    return n;
  }
  function runRetention(uid = null) {
    const due = retentionDue();
    const n = anonymize(due.map((r) => r.id), uid);
    if (n) ctx.audit.log({ user: uid ? { id: uid } : null }, 'recruit.anonymize', 'rc_candidate', null, `Ẩn danh ${n} hồ sơ ứng viên hết thời hạn lưu`);
    return n;
  }

  // ------------------------------------------------------------------ Chuyển người trúng tuyển
  const tempPassword = () => `Bq@${crypto.randomBytes(3).toString('hex')}${crypto.randomInt(10, 100)}`;
  function suggestUsername(fullName) {
    const parts = unaccent(fullName).replace(/[^a-z\s]/g, '').split(/\s+/).filter(Boolean);
    if (!parts.length) return `nv${Date.now() % 100000}`;
    const given = parts.pop();
    const base = (given + parts.map((p) => p[0]).join('')).slice(0, 40) || 'nhanvien';
    let u = base; let i = 1;
    while (db.get('SELECT 1 FROM users WHERE lower(username) = lower(?)', u)) { i++; u = `${base}${i}`; }
    return u;
  }
  /** Ghi hồ sơ nhân sự mở rộng: dùng hàm của module Hồ sơ nếu có, nếu không ghi trực tiếp bảng hrm_profiles. */
  function writeHrmProfile(uid, data, by) {
    const h = ctx.hrmService;
    for (const fn of ['upsertProfile', 'saveProfile', 'createProfile']) {
      if (h && typeof h[fn] === 'function') { h[fn](uid, data, { by }); return `hrmService.${fn}`; }
    }
    if (!tableExists('hrm_profiles')) return null;
    const cols = new Set(db.all('PRAGMA table_info(hrm_profiles)').map((c) => c.name));
    const clean = {}; for (const [k, v] of Object.entries(data)) if (cols.has(k) && v !== undefined && v !== null && v !== '') clean[k] = v;
    db.run('INSERT OR IGNORE INTO hrm_profiles (user_id, created_at, updated_at) VALUES (?, ?, ?)', uid, T(), T());
    const keys = Object.keys(clean);
    if (keys.length) {
      db.run(`UPDATE hrm_profiles SET ${keys.map((k) => `${k} = :${k}`).join(', ')}, updated_by = :__by, updated_at = :__at WHERE user_id = :__uid`,
        { ...clean, __by: by, __at: T(), __uid: uid });
    }
    return 'hrm_profiles';
  }
  /** Danh sách mẫu quy trình hội nhập đang áp dụng (nếu có module Hội nhập). */
  function onboardingTemplates() {
    if (!ctx.onboardingService || !tableExists('ob_templates')) return [];
    return db.all(`SELECT id, name FROM ob_templates WHERE kind = 'onboard' AND active = 1 AND deleted_at IS NULL ORDER BY name`);
  }
  /**
   * Khởi tạo quy trình hội nhập: dùng hàm khởi tạo của module Hội nhập nếu có; nếu chưa có hàm, dùng các hàm dịch vụ
   * sẵn có (getTemplate, preview, getProcess, getItem, createTask, hist) theo đúng trình tự route POST /api/onboarding/processes.
   */
  function startOnboarding(user, employeeId, templateId, startDate, note) {
    const ob = ctx.onboardingService;
    if (!ob) return null;
    for (const fn of ['startProcess', 'createProcess', 'start']) {
      if (typeof ob[fn] === 'function') {
        const r = ob[fn](user, { template_id: templateId, employee_id: employeeId, start_date: startDate, note });
        return typeof r === 'object' && r ? r.id : r;
      }
    }
    if (!['getTemplate', 'preview', 'getProcess', 'getItem', 'createTask', 'hist'].every((f) => typeof ob[f] === 'function')) return null;
    const tpl = ob.getTemplate(templateId);
    if (!tpl || !tpl.active || tpl.kind !== 'onboard') throw badRequest('Không tìm thấy mẫu quy trình hội nhập đang áp dụng');
    if (db.get(`SELECT 1 FROM ob_processes WHERE employee_id = ? AND kind = 'onboard' AND status = 'active' AND deleted_at IS NULL`, employeeId)) return null;
    const items = ob.preview(tpl, employeeId, startDate);
    if (!items.length) throw badRequest('Mẫu quy trình hội nhập chưa có đầu mục');
    const emp = db.get('SELECT id, department_id FROM users WHERE id = ?', employeeId);
    const managerId = rbac.directManagerOf(employeeId) || null;
    const endDate = items.reduce((m, i) => (i.due_date > m ? i.due_date : m), startDate);
    const t = T();
    return db.tx(() => {
      const id = db.insert('ob_processes', {
        kind: 'onboard', template_id: tpl.id, template_name: tpl.name, employee_id: employeeId, department_id: emp.department_id || null,
        manager_id: managerId, start_date: startDate, end_date: endDate, status: 'active', note: note || null, created_by: user.id, created_at: t, updated_at: t,
      });
      const p = ob.getProcess(id);
      let tasks = 0;
      items.forEach((it, idx) => {
        const iid = db.insert('ob_items', {
          process_id: id, template_item_id: it.template_item_id, sort_order: idx + 1, title: it.title, description: it.description || null,
          owner_type: it.owner_type, owner_role: it.owner_role || null, owner_id: it.owner_id || null, due_date: it.due_date,
          require_approval: it.require_approval ? 1 : 0, status: 'open', note: it.owner_id ? null : 'Chưa xác định người phụ trách', created_at: t, updated_at: t,
        });
        const taskId = ob.createTask(user, p, ob.getItem(iid));
        if (taskId) { db.update('ob_items', iid, { task_id: taskId }); tasks++; }
      });
      ob.hist(id, user.id, 'create', `khởi tạo quy trình hội nhập theo mẫu “${tpl.name}” cho người trúng tuyển, ${items.length} đầu mục, giao ${tasks} công việc`);
      return id;
    });
  }

  // ------------------------------------------------------------------ Phiếu chấm cần chấm
  /** Cặp (ứng viên, vòng) mà người dùng được phân công chấm theo lịch và chưa nộp phiếu. */
  function pendingSheets(uid, limit = 200) {
    return db.all(`SELECT DISTINCT x.id AS candidate_id, x.full_name, s.round_id, r.name AS round_name, k.id AS campaign_id, k.title AS campaign_title, s.start_at, s.id AS schedule_id
                   FROM rc_schedule_graders g JOIN rc_schedules s ON s.id = g.schedule_id AND s.deleted_at IS NULL
                   JOIN rc_rounds r ON r.id = s.round_id AND r.deleted_at IS NULL AND r.scoring = 'sheet'
                   JOIN rc_campaigns k ON k.id = s.campaign_id AND k.deleted_at IS NULL AND k.status IN ('open','in_progress')
                   JOIN rc_schedule_candidates sc ON sc.schedule_id = s.id
                   JOIN rc_candidates x ON x.id = sc.candidate_id AND x.deleted_at IS NULL AND x.status = 'active' AND x.round_seq = r.seq
                   WHERE g.user_id = ? AND EXISTS (SELECT 1 FROM rc_council c WHERE c.campaign_id = k.id AND c.user_id = g.user_id)
                     AND NOT EXISTS (SELECT 1 FROM rc_scores sc2 WHERE sc2.candidate_id = x.id AND sc2.round_id = r.id AND sc2.grader_id = g.user_id AND sc2.status = 'submitted')
                   ORDER BY s.start_at, x.full_name LIMIT ${Number(limit) || 200}`, uid);
  }

  return {
    PERM, METHODS, PLAN_STATUS, REQ_STATUS, CAMPAIGN_STATUS, COUNCIL_ROLES, ROUND_KINDS, SCORING, RESULT, GENDERS, LEGAL_BASIS, TEMPLATE_VARS,
    DEFAULT_CFG, DEFAULT_PRIORITIES, DEFAULT_TEMPLATES, DEFAULT_REASONS, IMPORT_COLS,
    cfg, priorities, templates, priorityPoints, defaultRounds: (m) => defaultRounds(m, cfg()),
    hasManage, canAdmin, isLeader, canView, councilRole, councilCampaignIds, access, requestDeptIds,
    getPlan, getCampaign, getCandidate, rounds, getRound, criteria, positionsOf, council, finalRound, reasonName, hist, tableExists,
    hrmPositions, positionSuggestions, sheetTotal, aggregateRound, resultOf, advanceRound, finalize, findDuplicates,
    renderTemplate, baseVars, mailCandidate, parseCsv, parseImport, parseDateLoose, validBirth, retentionDue, anonymize, runRetention,
    tempPassword, suggestUsername, writeHrmProfile, onboardingTemplates, startOnboarding, pendingSheets, fmtD, fmtDT, round2,
  };
}

module.exports = { makeService, PERM, METHODS, CAMPAIGN_STATUS, DEFAULT_REASONS, DEFAULT_CFG, DEFAULT_PRIORITIES, DEFAULT_TEMPLATES };
