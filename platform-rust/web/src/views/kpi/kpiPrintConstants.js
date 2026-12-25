export const KPI_PRINT_RANK = {
  HTXS: { label: 'Hoàn thành xuất sắc nhiệm vụ', short: 'HTXSNV', range: 'Từ 90 đến 100 điểm', tntt: 100 },
  HTT: { label: 'Hoàn thành tốt nhiệm vụ', short: 'HTTNV', range: 'Từ 75 đến dưới 90 điểm', tntt: 80 },
  HT: { label: 'Hoàn thành nhiệm vụ', short: 'HTNV', range: 'Từ 50 đến dưới 75 điểm', tntt: 0 },
  KHT: { label: 'Không hoàn thành nhiệm vụ', short: 'KHTNV', range: 'Dưới 50 điểm', tntt: 0 }
};

export const KPI_PRINT_GROUPS = {
  I: 'Ý thức tổ chức kỷ luật, phẩm chất đạo đức',
  II: 'Năng lực và kỹ năng',
  III: 'Kết quả thực hiện chức trách, nhiệm vụ được giao'
};

export const KPI_ROMAN = ['', 'I', 'II', 'III', 'IV'];

export const KPI_RANK_KEYS = ['HTXS', 'HTT', 'HT', 'KHT'];

export function fmtKpiScore(v) {
  if (v === null || v === undefined || v === '') return '';
  const n = Number(v);
  if (!Number.isFinite(n)) return '';
  return n.toLocaleString('vi-VN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export function fmtKpiDateBlank(iso) {
  if (!iso) return 'Bình Quới, ngày ….. tháng ….. năm ……';
  const s = String(iso).slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return 'Bình Quới, ngày ….. tháng ….. năm ……';
  return `Bình Quới, ngày ${s.slice(8, 10)} tháng ${s.slice(5, 7)} năm ${s.slice(0, 4)}`;
}
