// Hằng số và định dạng cho phân hệ Tuyển dụng (/api/recruit/*).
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

/** Bỏ dấu tiếng Việt để tìm kiếm không phân biệt dấu. */
export function stripVi(s) {
  return String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase();
}

/** Thông báo lỗi cho người dùng; 403 được diễn giải thành "không đủ quyền". */
export function errText(e, fallback = 'Thao tác chưa thực hiện được') {
  const msg = e?.message && !/^Lỗi máy chủ/.test(e.message) ? e.message : '';
  if (e?.status === 403) return msg ? `Bạn không đủ quyền: ${msg}` : 'Bạn không đủ quyền thực hiện thao tác này.';
  return msg || e?.message || fallback;
}
