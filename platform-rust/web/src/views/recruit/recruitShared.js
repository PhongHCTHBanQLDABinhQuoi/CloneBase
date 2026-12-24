// Hằng số, định dạng và dữ liệu mẫu cho phân hệ Tuyển dụng (/api/recruit/*).
// Nhãn mặc định chỉ dùng khi /api/recruit/meta chưa tải xong; nhãn thật lấy từ meta.

export const CAMPAIGN_STATUS = {
  draft: 'Đang chuẩn bị',
  open: 'Đang nhận hồ sơ',
  in_progress: 'Đang tổ chức xét chọn',
  finalized: 'Đã xác định kết quả',
  announced: 'Đã thông báo kết quả',
  closed: 'Đã kết thúc',
  cancelled: 'Đã hủy'
};
export const CAMPAIGN_TONE = {
  draft: 'todo',
  open: 'accent',
  in_progress: 'doing',
  finalized: 'review',
  announced: 'done',
  closed: 'todo',
  cancelled: 'danger'
};
export const METHODS = {
  xet_tuyen: 'Xét tuyển viên chức',
  thi_tuyen: 'Thi tuyển viên chức',
  hdld: 'Ký hợp đồng lao động'
};
export const COUNCIL_ROLES = {
  chair: 'Chủ tịch hội đồng',
  vice_chair: 'Phó Chủ tịch hội đồng',
  secretary: 'Ủy viên kiêm thư ký',
  member: 'Ủy viên'
};
export const SCORING = {
  sheet: 'Phiếu chấm của hội đồng theo tiêu chí',
  direct: 'Nhập điểm trực tiếp',
  pass_fail: 'Đạt hoặc không đạt'
};
export const RESULTS = {
  passed: 'Trúng tuyển',
  not_passed: 'Không trúng tuyển',
  tie: 'Đồng điểm, chờ người đứng đầu quyết định'
};

/** Đợt đã khóa: không sửa cấu hình, không thêm/sửa ứng viên. */
export const LOCKED = ['announced', 'closed', 'cancelled'];
/** Đợt còn ở giai đoạn xét chọn: chuyển vòng, loại, nhập kết quả vòng. */
export function stageOpen(status) {
  return !LOCKED.includes(status) && status !== 'finalized';
}
export const SCORING_OPEN = ['open', 'in_progress'];

export function optionsOf(map) {
  return Object.entries(map || {}).map(([value, label]) => ({ value, label }));
}

export function fmtDate(s) {
  if (!s) return '';
  const p = String(s).slice(0, 10).split('-');
  return p.length === 3 ? `${p[2]}/${p[1]}/${p[0]}` : String(s);
}
export function fmtDateTime(s) {
  if (!s) return '';
  const t = String(s).slice(11, 16);
  return t ? `${t} ${fmtDate(s)}` : fmtDate(s);
}
export function fmtNum(n) {
  if (n === null || n === undefined || n === '') return '—';
  const v = Number(n);
  if (!Number.isFinite(v)) return '—';
  return (Number.isInteger(v) ? String(v) : String(Math.round(v * 100) / 100)).replace('.', ',');
}
export function applySpan(c) {
  if (!c?.apply_from && !c?.apply_to) return '';
  return `${fmtDate(c.apply_from) || '…'} → ${fmtDate(c.apply_to) || '…'}`;
}
export function scheduleSpan(s) {
  if (!s?.start_at) return '';
  const end = s.end_at ? String(s.end_at).slice(11, 16) : '';
  const sameDay = s.end_at && String(s.end_at).slice(0, 10) === String(s.start_at).slice(0, 10);
  if (!end) return fmtDateTime(s.start_at);
  return sameDay ? `${String(s.start_at).slice(11, 16)}–${end} ${fmtDate(s.start_at)}` : `${fmtDateTime(s.start_at)} → ${fmtDateTime(s.end_at)}`;
}
/** Giá trị cho <input type="datetime-local"> từ chuỗi "YYYY-MM-DD HH:MM:SS". */
export function toLocalInput(s) {
  return s ? String(s).slice(0, 16).replace(' ', 'T') : '';
}
export function shortRound(r) {
  return r ? `Vòng ${r.seq}` : '—';
}

/** Trạng thái hiển thị của một ứng viên: [nhãn, tone StatusChip, khóa lọc]. */
export function candidateState(x) {
  if (!x) return ['—', 'todo', ''];
  if (x.result === 'passed') return ['Trúng tuyển', 'done', 'passed'];
  if (x.result === 'tie') return ['Đồng điểm', 'review', 'tie'];
  if (x.status === 'rejected') return ['Bị loại', 'danger', 'rejected'];
  if (x.result === 'not_passed') return ['Không trúng tuyển', 'cancelled', 'not_passed'];
  return ['Đang xét', 'doing', `r${x.round_seq}`];
}
/** Kết quả một vòng: [nhãn, tone]. `res` là bản ghi rc_round_results hoặc null. */
export function roundResultState(res, round) {
  if (!res || res.passed === null || res.passed === undefined) return ['Chưa có kết quả', 'todo'];
  const score = round && round.scoring !== 'pass_fail' && res.score !== null && res.score !== undefined ? ` · ${fmtNum(res.score)} điểm` : '';
  return res.passed ? [`Đạt${score}`, 'done'] : [`Không đạt${score}`, 'danger'];
}

/** Thông báo lỗi cho người dùng; 403 được diễn giải thành "không đủ quyền". */
export function errText(e, fallback = 'Thao tác chưa thực hiện được') {
  const msg = e?.message && !/^Lỗi máy chủ/.test(e.message) ? e.message : '';
  if (e?.status === 403) return msg ? `Bạn không đủ quyền: ${msg}` : 'Bạn không đủ quyền thực hiện thao tác này.';
  return msg || e?.message || fallback;
}

// ─────────────────────────────────────────────────────────────────────────────────────────────
// DỮ LIỆU MẪU (?preview=sample): tổng hợp, không phải người thật; đúng hình dạng JSON của API.
// ─────────────────────────────────────────────────────────────────────────────────────────────
const S_ACCESS = { role: 'secretary', view: true, config: true, candidates: true, manageCandidates: true, secretary: true, allSheets: true, score: true };
const S_CRITERIA = [
  { id: 901, round_id: 92, name: 'Kiến thức chuyên môn, nghiệp vụ theo vị trí việc làm', max_score: 40, sort_order: 0 },
  { id: 902, round_id: 92, name: 'Kỹ năng phân tích, giải quyết tình huống', max_score: 30, sort_order: 1 },
  { id: 903, round_id: 92, name: 'Hiểu biết về chức năng, nhiệm vụ của Ban và vị trí dự tuyển', max_score: 20, sort_order: 2 },
  { id: 904, round_id: 92, name: 'Kỹ năng giao tiếp, trình bày', max_score: 10, sort_order: 3 }
];
const S_ROUNDS = [
  { id: 91, campaign_id: 9001, seq: 1, name: 'Vòng 1: Kiểm tra điều kiện, tiêu chuẩn theo Phiếu đăng ký dự tuyển', kind: 'screening', scoring: 'pass_fail', max_score: 100, pass_score: 0, is_final: 0, criteria: [] },
  { id: 92, campaign_id: 9001, seq: 2, name: 'Vòng 2: Kiểm tra nghiệp vụ chuyên ngành (phỏng vấn)', kind: 'interview', scoring: 'sheet', max_score: 100, pass_score: 50, is_final: 1, criteria: S_CRITERIA }
];
const S_POSITIONS = [
  { id: 81, campaign_id: 9001, position_ref: null, position_name: 'Chuyên viên quản lý dự án (mẫu)', department_id: null, department_name: 'Phòng Kỹ thuật – Dự án', quota: 2, requirements: 'Kỹ sư xây dựng', candidate_count: 3, sort_order: 0 },
  { id: 82, campaign_id: 9001, position_ref: null, position_name: 'Chuyên viên hành chính tổng hợp (mẫu)', department_id: null, department_name: 'Phòng Hành chính – Tổng hợp', quota: 1, requirements: null, candidate_count: 1, sort_order: 1 }
];
const S_CAMPAIGNS = [
  {
    id: 9001, code: 'TD-2027-001', title: 'Xét tuyển viên chức đợt 1 năm 2027 (dữ liệu mẫu)', year: 2027, method: 'xet_tuyen', status: 'in_progress',
    plan_id: null, plan_title: null, notice_date: '2026-12-20', apply_from: '2026-12-21', apply_to: '2027-01-25', apply_place: 'Phòng Hành chính – Tổng hợp',
    contact: 'Phòng Hành chính – Tổng hợp', conditions: 'Tốt nghiệp đại học đúng chuyên ngành; đủ sức khỏe (mẫu).', description: 'Bản ghi mẫu để xem giao diện.',
    result_decision_no: null, cancel_reason: null, created_at: '2026-12-18 08:00:00', position_count: 2, quota: 3, candidate_count: 4, passed_count: 0, my_role: 'secretary'
  },
  {
    id: 9002, code: 'TD-2027-002', title: 'Ký hợp đồng lao động năm 2027 (dữ liệu mẫu)', year: 2027, method: 'hdld', status: 'draft',
    plan_id: null, plan_title: null, notice_date: null, apply_from: null, apply_to: null, apply_place: null, contact: null, conditions: null, description: null,
    result_decision_no: null, cancel_reason: null, created_at: '2026-12-22 09:30:00', position_count: 1, quota: 1, candidate_count: 0, passed_count: 0, my_role: null
  },
  {
    id: 9003, code: 'TD-2026-003', title: 'Xét tuyển viên chức năm 2026 (dữ liệu mẫu)', year: 2026, method: 'xet_tuyen', status: 'closed',
    plan_id: null, plan_title: null, notice_date: '2026-03-01', apply_from: '2026-03-02', apply_to: '2026-04-05', apply_place: null, contact: null, conditions: null, description: null,
    result_decision_no: '01/QĐ-MẪU', cancel_reason: null, created_at: '2026-02-20 10:00:00', position_count: 1, quota: 1, candidate_count: 2, passed_count: 1, my_role: null
  }
];
const S_CANDS = [
  {
    id: 7001, campaign_id: 9001, cpos_id: 81, position_name: 'Chuyên viên quản lý dự án (mẫu)', full_name: 'Ứng viên mẫu A', birth_date: '1995-03-12', gender: 'Nam',
    phone: '0900000001', email: 'ungvien.a@example.com', address: 'Địa chỉ mẫu số 1', education_level: 'Đại học', major: 'Kỹ thuật xây dựng', school: 'Trường đại học mẫu',
    priority_code: null, priority_label: null, note: null, consent: 1, consent_at: '2026-12-22 08:10:00', source: 'manual', status: 'active', round_seq: 2,
    result: null, final_score: null, priority_points: null, total_score: null, rank_no: null, result_note: null, reject_reason: null, reject_note: null, rejected_round: null, rejected_at: null,
    anonymized_at: null, hired_user_id: null, file_count: 0, duplicates: 0,
    results: [{ candidate_id: 7001, round_id: 91, score: 100, passed: 1, note: null, sheets: 0 }], my_sheets: [{ candidate_id: 7001, round_id: 92, status: 'draft', total: 52 }], sheet_counts: []
  },
  {
    id: 7002, campaign_id: 9001, cpos_id: 81, position_name: 'Chuyên viên quản lý dự án (mẫu)', full_name: 'Ứng viên mẫu B', birth_date: '1997-07-30', gender: 'Nữ',
    phone: '0900000002', email: 'ungvien.b@example.com', address: null, education_level: 'Thạc sĩ', major: 'Quản lý xây dựng', school: 'Trường đại học mẫu',
    priority_code: 'UT3', priority_label: 'Người hoàn thành nghĩa vụ quân sự (mẫu)', note: null, consent: 1, consent_at: '2026-12-22 08:20:00', source: 'manual', status: 'active', round_seq: 2,
    result: null, final_score: null, priority_points: null, total_score: null, rank_no: null, result_note: null, reject_reason: null, reject_note: null, rejected_round: null, rejected_at: null,
    anonymized_at: null, hired_user_id: null, file_count: 0, duplicates: 0,
    results: [{ candidate_id: 7002, round_id: 91, score: 100, passed: 1, note: null, sheets: 0 }, { candidate_id: 7002, round_id: 92, score: 83, passed: 1, note: null, sheets: 1 }],
    my_sheets: [{ candidate_id: 7002, round_id: 92, status: 'submitted', total: 83 }], sheet_counts: [{ candidate_id: 7002, round_id: 92, n: 1 }]
  },
  {
    id: 7003, campaign_id: 9001, cpos_id: 82, position_name: 'Chuyên viên hành chính tổng hợp (mẫu)', full_name: 'Ứng viên mẫu C', birth_date: '1999-11-05', gender: 'Nữ',
    phone: '0900000003', email: 'ungvien.c@example.com', address: null, education_level: 'Đại học', major: 'Quản trị văn phòng', school: null,
    priority_code: null, priority_label: null, note: null, consent: 1, consent_at: '2026-12-22 08:30:00', source: 'manual', status: 'rejected', round_seq: 1,
    result: null, final_score: null, priority_points: null, total_score: null, rank_no: null, result_note: null,
    reject_reason: 'Kết quả vòng không đạt yêu cầu', reject_note: 'Không đạt Vòng 1', rejected_round: 1, rejected_at: '2026-12-23 09:00:00',
    anonymized_at: null, hired_user_id: null, file_count: 0, duplicates: 0,
    results: [{ candidate_id: 7003, round_id: 91, score: 0, passed: 0, note: 'Thiếu văn bằng (mẫu)', sheets: 0 }], my_sheets: [], sheet_counts: []
  },
  {
    id: 7004, campaign_id: 9001, cpos_id: 81, position_name: 'Chuyên viên quản lý dự án (mẫu)', full_name: 'Ứng viên mẫu D', birth_date: null, gender: 'Nam',
    phone: null, email: null, address: null, education_level: 'Đại học', major: 'Kinh tế xây dựng', school: null,
    priority_code: null, priority_label: null, note: null, consent: 0, consent_at: null, source: 'import', status: 'active', round_seq: 1,
    result: null, final_score: null, priority_points: null, total_score: null, rank_no: null, result_note: null, reject_reason: null, reject_note: null, rejected_round: null, rejected_at: null,
    anonymized_at: null, hired_user_id: null, file_count: 0, duplicates: 0, results: [], my_sheets: [], sheet_counts: []
  }
];
const S_SCHEDULES = [
  {
    id: 6001, campaign_id: 9001, round_id: 92, round_name: 'Vòng 2: Kiểm tra nghiệp vụ chuyên ngành (phỏng vấn)', title: 'Phỏng vấn vòng 2 (lịch mẫu)',
    start_at: '2027-01-28 08:30:00', end_at: '2027-01-28 11:30:00', location: 'Phòng họp mẫu, tầng 2', note: 'Lịch mẫu để xem giao diện', council_notified_at: null, invited_at: null,
    graders: [{ user_id: 0, full_name: 'Chế độ xem mẫu' }],
    candidates: [
      { candidate_id: 7001, full_name: 'Ứng viên mẫu A', slot_at: null, invite_status: null, invited_at: null, has_email: 1, status: 'active', round_seq: 2 },
      { candidate_id: 7002, full_name: 'Ứng viên mẫu B', slot_at: null, invite_status: null, invited_at: null, has_email: 1, status: 'active', round_seq: 2 }
    ]
  }
];
const S_HISTORY = [
  { id: 3, action: 'schedule', text: 'lập lịch: Phỏng vấn vòng 2 (lịch mẫu), 08:30 ngày 28/01/2027', user_name: 'Chế độ xem mẫu', created_at: '2026-12-23 10:00:00' },
  { id: 2, action: 'status', text: 'chuyển trạng thái: Đang nhận hồ sơ', user_name: 'Chế độ xem mẫu', created_at: '2026-12-21 08:00:00' },
  { id: 1, action: 'create', text: 'lập đợt tuyển dụng (mẫu)', user_name: 'Chế độ xem mẫu', created_at: '2026-12-18 08:00:00' }
];

function clone(v) {
  return JSON.parse(JSON.stringify(v));
}

/** Trả dữ liệu mẫu cho một lời gọi GET; `null` nếu đường dẫn không có mẫu. */
export function sampleGet(url) {
  const [path, query = ''] = String(url).split('?');
  const qs = new URLSearchParams(query);
  let m;
  if (path === '/api/recruit/meta') {
    return {
      perms: { view: true, admin: true, manage: true, leader: false, accounts: false, request: true },
      council_campaign_ids: [9001], methods: METHODS, campaign_status: CAMPAIGN_STATUS, council_roles: COUNCIL_ROLES, scoring: SCORING, results: RESULTS,
      round_kinds: { screening: 'Kiểm tra điều kiện, tiêu chuẩn', mcq: 'Thi trắc nghiệm kiến thức chung', interview: 'Phỏng vấn', written: 'Thi viết', practical: 'Thực hành' },
      priorities: [{ code: 'UT3', points: 2.5, label: 'Người hoàn thành nghĩa vụ quân sự (mẫu)' }],
      cfg: { pass_score: 50, apply_min_days: 30, contact_phone: '' },
      reasons: [{ id: 1, name: 'Không đáp ứng điều kiện, tiêu chuẩn dự tuyển' }, { id: 4, name: 'Kết quả vòng không đạt yêu cầu' }, { id: 5, name: 'Ứng viên rút hồ sơ' }],
      positions: [{ id: 12, name: 'Quản lý dự án, giám sát thi công', department_id: null }, { id: 6, name: 'Hành chính tổng hợp', department_id: null }],
      position_suggestions: [], mail_configured: false, today: '2026-12-24'
    };
  }
  if (path === '/api/recruit/counts') return { sheets: 1, requests: 0, plans: 0 };
  if (path === '/api/recruit/campaigns') {
    const st = qs.get('status');
    const q = (qs.get('q') || '').toLowerCase();
    const y = Number(qs.get('year') || 0);
    return clone(S_CAMPAIGNS).filter((c) => (!st || c.status === st) && (!y || c.year === y) && (!q || `${c.title} ${c.code}`.toLowerCase().includes(q)));
  }
  if ((m = path.match(/^\/api\/recruit\/campaigns\/(\d+)$/))) {
    const c = clone(S_CAMPAIGNS).find((x) => x.id === Number(m[1]));
    if (!c) return null;
    const main = c.id === 9001;
    return {
      ...c, method_label: METHODS[c.method], status_label: CAMPAIGN_STATUS[c.status], created_by_name: 'Chế độ xem mẫu', legal_basis: 'Căn cứ pháp lý (mẫu).',
      positions: main ? clone(S_POSITIONS) : [{ ...clone(S_POSITIONS[1]), id: 83, campaign_id: c.id, candidate_count: c.candidate_count }],
      council: main ? [{ user_id: 0, role: 'secretary', note: null, full_name: 'Chế độ xem mẫu', title: 'Chuyên viên', department_name: 'Phòng Hành chính – Tổng hợp' }] : [],
      rounds: clone(S_ROUNDS).map((r) => ({ ...r, campaign_id: c.id })), final_round_id: 92,
      counts: [], warnings: main ? ['Hội đồng chưa có Chủ tịch'] : ['Hội đồng chưa có Chủ tịch', 'Hội đồng chưa có thư ký'],
      access: { ...S_ACCESS, role: main ? 'secretary' : null, score: main }, history: main ? clone(S_HISTORY) : clone(S_HISTORY.slice(2))
    };
  }
  if ((m = path.match(/^\/api\/recruit\/campaigns\/(\d+)\/candidates$/))) {
    const main = Number(m[1]) === 9001;
    return {
      rounds: clone(S_ROUNDS).map(({ criteria, kind, campaign_id, ...r }) => r),
      positions: main ? clone(S_POSITIONS) : [],
      items: main ? clone(S_CANDS) : []
    };
  }
  if ((m = path.match(/^\/api\/recruit\/campaigns\/(\d+)\/schedules$/))) return Number(m[1]) === 9001 ? clone(S_SCHEDULES) : [];
  if ((m = path.match(/^\/api\/recruit\/candidates\/(\d+)$/))) {
    const x = clone(S_CANDS).find((c) => c.id === Number(m[1]));
    if (!x) return null;
    const { results, my_sheets, sheet_counts, file_count, ...rest } = x;
    return {
      ...rest, duplicates: [], hired_user: null,
      campaign: { id: 9001, title: S_CAMPAIGNS[0].title, code: S_CAMPAIGNS[0].code, status: S_CAMPAIGNS[0].status, method: S_CAMPAIGNS[0].method },
      access: clone(S_ACCESS),
      rounds: clone(S_ROUNDS).map((r) => ({ ...r, result: results.find((y) => y.round_id === r.id) || null })),
      sheets: my_sheets.map((s, i) => ({
        id: 5000 + i, candidate_id: x.id, round_id: s.round_id, grader_id: 0, grader_name: 'Chế độ xem mẫu', total: s.total, status: s.status,
        items: s.status === 'submitted' ? { 901: 34, 902: 25, 903: 16, 904: 8 } : { 901: 30, 902: 22 }, comment: 'Nhận xét mẫu', submitted_at: s.status === 'submitted' ? '2026-12-23 15:00:00' : null
      })),
      history: [
        { id: 12, action: 'advance', text: 'chuyển sang Vòng 2 (mẫu)', user_name: 'Chế độ xem mẫu', created_at: '2026-12-23 09:00:00' },
        { id: 11, action: 'create', text: 'tiếp nhận hồ sơ dự tuyển', user_name: 'Chế độ xem mẫu', created_at: '2026-12-22 08:10:00' }
      ]
    };
  }
  if ((m = path.match(/^\/api\/recruit\/candidates\/(\d+)\/rounds\/(\d+)\/sheet$/))) {
    const x = S_CANDS.find((c) => c.id === Number(m[1])) || S_CANDS[0];
    const mine = x.my_sheets.find((s) => s.round_id === 92);
    return {
      candidate: { id: x.id, full_name: x.full_name, position_name: x.position_name, round_seq: x.round_seq, status: x.status },
      criteria: clone(S_CRITERIA), round: clone(S_ROUNDS[1]),
      sheet: mine ? { id: 5000, candidate_id: x.id, round_id: 92, grader_id: 0, items: mine.status === 'submitted' ? { 901: 34, 902: 25, 903: 16, 904: 8 } : { 901: 30, 902: 22 }, total: mine.total, comment: 'Nhận xét mẫu', status: mine.status } : null,
      can_score: !mine || mine.status !== 'submitted'
    };
  }
  if (path === '/api/recruit/scoring/mine') {
    return {
      pending: [{ candidate_id: 7001, full_name: 'Ứng viên mẫu A', round_id: 92, round_name: S_ROUNDS[1].name, campaign_id: 9001, campaign_title: S_CAMPAIGNS[0].title, start_at: '2027-01-28 08:30:00', schedule_id: 6001 }],
      sheets: [
        { id: 5000, candidate_id: 7001, round_id: 92, total: 52, status: 'draft', submitted_at: null, updated_at: '2026-12-23 14:00:00', full_name: 'Ứng viên mẫu A', round_name: S_ROUNDS[1].name, campaign_id: 9001, campaign_title: S_CAMPAIGNS[0].title },
        { id: 5001, candidate_id: 7002, round_id: 92, total: 83, status: 'submitted', submitted_at: '2026-12-23 15:00:00', updated_at: '2026-12-23 15:00:00', full_name: 'Ứng viên mẫu B', round_name: S_ROUNDS[1].name, campaign_id: 9001, campaign_title: S_CAMPAIGNS[0].title }
      ]
    };
  }
  if (path === '/api/recruit/reports') {
    const rows = clone(S_CAMPAIGNS).map((c) => ({
      id: c.id, code: c.code, title: c.title, year: c.year, method: c.method, method_label: METHODS[c.method], status: c.status, status_label: CAMPAIGN_STATUS[c.status],
      quota: c.quota, total: c.candidate_count, rejected: c.id === 9001 ? 1 : 0, hired: c.passed_count,
      rounds: [{ seq: 1, name: S_ROUNDS[0].name, reached: c.candidate_count, passed: c.id === 9001 ? 2 : c.candidate_count }, { seq: 2, name: S_ROUNDS[1].name, reached: c.id === 9001 ? 2 : c.candidate_count, passed: c.id === 9001 ? 1 : c.passed_count }],
      hire_rate: c.candidate_count ? Math.round((c.passed_count / c.candidate_count) * 1000) / 10 : null, fill_rate: c.quota ? Math.round((c.passed_count / c.quota) * 1000) / 10 : null,
      competition: c.quota ? Math.round((c.candidate_count / c.quota) * 10) / 10 : null, days: c.id === 9003 ? 62 : null, start: c.notice_date || String(c.created_at).slice(0, 10), end: c.id === 9003 ? '2026-05-02' : null
    })).filter((r) => !Number(qs.get('year') || 0) || r.year === Number(qs.get('year')));
    const sum = (k) => rows.reduce((s, r) => s + (Number(r[k]) || 0), 0);
    return { totals: { campaigns: rows.length, quota: sum('quota'), total: sum('total'), hired: sum('hired'), avg_days: rows.some((r) => r.days) ? 62 : null }, rows };
  }
  if (path === '/api/_platform/users') return { users: [{ id: 0, full_name: 'Chế độ xem mẫu', username: 'demo_preview', is_active: true }] };
  return null;
}
