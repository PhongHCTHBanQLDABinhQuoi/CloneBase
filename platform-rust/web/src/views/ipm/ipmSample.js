// Dữ liệu MẪU TỔNG HỢP cho chế độ xem mẫu (`?preview=sample`) — đúng hình dạng JSON của `/api/ipm/*`.
// Không phải dữ liệu thật: tên dự án, nhà thầu, số văn bản đều là bịa.
import { LABELS } from './ipmUtil';

const PERMS = { view: true, manage: true, finance: true, values: true, procure: true, settings: true };
const YEAR = new Date().getFullYear();
const TODAY = `${YEAR}-06-15`;

const CATALOGS = {
  groups: [{ code: 'A', name: 'Nhóm A' }, { code: 'B', name: 'Nhóm B' }, { code: 'C', name: 'Nhóm C' }],
  work_types: [{ code: 'DD', name: 'Công trình dân dụng' }, { code: 'HTKT', name: 'Công trình hạ tầng kỹ thuật' }, { code: 'GT', name: 'Công trình giao thông' }],
  work_levels: [{ code: 'II', name: 'Cấp II' }, { code: 'III', name: 'Cấp III' }, { code: 'IV', name: 'Cấp IV' }],
  decision_levels: [{ code: 'UBNDP', name: 'Ủy ban nhân dân phường' }, { code: 'CTUBNDP', name: 'Chủ tịch Ủy ban nhân dân phường' }],
  funding_sources: [{ code: 'NSTP', name: 'Ngân sách Thành phố' }, { code: 'NSP', name: 'Ngân sách phường' }],
  package_fields: [{ code: 'TV', name: 'Tư vấn' }, { code: 'XL', name: 'Xây lắp' }],
  selection_methods: [{ code: 'DTRR', name: 'Đấu thầu rộng rãi' }, { code: 'CDTRG', name: 'Chỉ định thầu rút gọn' }, { code: 'CHCT', name: 'Chào hàng cạnh tranh' }],
  procurement_modes: [{ code: '1G1T', name: 'Một giai đoạn một túi hồ sơ' }, { code: '1G2T', name: 'Một giai đoạn hai túi hồ sơ' }],
  contract_types: [{ code: 'TG', name: 'Hợp đồng trọn gói' }, { code: 'DGCD', name: 'Hợp đồng theo đơn giá cố định' }],
  legal_steps: []
};

const META = {
  perms: PERMS,
  catalogs: CATALOGS,
  options: { guarantee_remind_days: [30, 7], disburse_targets: [3, 6, 10, 15, 20, 30, 40, 50, 60, 70, 85, 95], disburse_tolerance: 5, milestone_remind_days: 7 },
  phases: LABELS.phases,
  statuses: LABELS.statuses,
  decision_kinds: LABELS.decision_kinds,
  legal_status: LABELS.legal_status,
  package_status: LABELS.package_status,
  contract_status: LABELS.contract_status,
  guarantee_kinds: LABELS.guarantee_kinds,
  guarantee_status: LABELS.guarantee_status,
  disb_kinds: LABELS.disb_kinds,
  plan_kinds: LABELS.plan_kinds,
  milestone_kinds: LABELS.milestone_kinds,
  ratings: { good: 'Tốt', pass: 'Đạt', fail: 'Không đạt' },
  cost_fields: [
    { key: 'cost_gpmb', label: 'Bồi thường, hỗ trợ, tái định cư' }, { key: 'cost_construction', label: 'Xây dựng' }, { key: 'cost_equipment', label: 'Thiết bị' },
    { key: 'cost_management', label: 'Quản lý dự án' }, { key: 'cost_consulting', label: 'Tư vấn đầu tư xây dựng' }, { key: 'cost_other', label: 'Chi phí khác' },
    { key: 'cost_contingency', label: 'Dự phòng' }
  ],
  has_tasks: false,
  has_gpmb: false,
  today: TODAY
};

const COSTS_1 = { cost_gpmb: null, cost_construction: 9000000000, cost_equipment: null, cost_management: 300000000, cost_consulting: 700000000, cost_other: 200000000, cost_contingency: 800000000 };

function project(o) {
  return {
    id: o.id, code: o.code, name: o.name, group_code: o.group_code, group_name: `Nhóm ${o.group_code}`,
    work_type: o.work_type, work_type_name: o.work_type_name, work_level: 'III', work_level_name: 'Cấp III',
    location: o.location, scale: o.scale || null, investor: 'Ban Quản lý dự án mẫu',
    decision_level: 'UBNDP', decision_level_name: 'Ủy ban nhân dân phường',
    funding_sources: o.funding_sources, sources_text: o.sources_text,
    start_year: o.start_year, end_year: o.end_year, phase: o.phase, phase_name: LABELS.phases[o.phase],
    status: o.status, status_name: LABELS.statuses[o.status],
    department_id: null, department_name: 'Phòng mẫu A', officer_id: null, officer_name: 'Cán bộ mẫu A',
    task_project_id: null, progress_pct: o.progress_pct, progress_date: o.progress_date || null, description: o.description || null,
    decision_no: o.decision_no || null, decision_date: o.decision_date || null, adjust_count: 0,
    policy_no: o.policy_no || null, policy_date: o.policy_date || null, total: o.total, costs: o.costs || null,
    year_plan: o.year_plan, year_disbursed: o.year_disbursed, late: o.late, target: o.target, rate: o.rate, month: 6,
    created_at: `${YEAR}-01-05 08:00:00`, updated_at: `${YEAR}-06-10 09:30:00`, created_by: 0, deleted_at: null
  };
}

const PROJECTS = [
  project({
    id: 1, code: 'DA-MAU-01', name: 'Dự án mẫu 01 — Nâng cấp tuyến đường nội bộ khu dân cư', group_code: 'C', work_type: 'GT', work_type_name: 'Công trình giao thông',
    location: 'Khu vực mẫu A', scale: 'Chiều dài tuyến khoảng 1,2 km (số liệu mẫu)', funding_sources: ['NSTP', 'NSP'], sources_text: 'Ngân sách Thành phố; Ngân sách phường',
    start_year: YEAR, end_year: YEAR + 1, phase: 'execute', status: 'active', progress_pct: 42.5, progress_date: `${YEAR}-06-10`,
    decision_no: '15/QĐ-MAU', decision_date: `${YEAR}-03-10`, policy_no: '01/QĐ-MAU', policy_date: `${YEAR}-01-15`, total: 11000000000, costs: COSTS_1,
    year_plan: 7000000000, year_disbursed: 4080000000, late: false, target: 30, rate: 58.3, description: 'Bản ghi mẫu, không phải dữ liệu thật.'
  }),
  project({
    id: 2, code: 'DA-MAU-02', name: 'Dự án mẫu 02 — Xây dựng nhà sinh hoạt cộng đồng', group_code: 'C', work_type: 'DD', work_type_name: 'Công trình dân dụng',
    location: 'Khu vực mẫu B', funding_sources: ['NSP'], sources_text: 'Ngân sách phường', start_year: YEAR, end_year: YEAR, phase: 'prepare', status: 'active',
    progress_pct: 0, decision_no: '22/QĐ-MAU', decision_date: `${YEAR}-04-02`, total: 2500000000, year_plan: 2000000000, year_disbursed: 0, late: true, target: 30, rate: 0
  }),
  project({
    id: 3, code: 'DA-MAU-03', name: 'Dự án mẫu 03 — Cải tạo hệ thống thoát nước', group_code: 'B', work_type: 'HTKT', work_type_name: 'Công trình hạ tầng kỹ thuật',
    location: 'Khu vực mẫu C', funding_sources: ['NSTP'], sources_text: 'Ngân sách Thành phố', start_year: YEAR - 1, end_year: YEAR, phase: 'close', status: 'done',
    progress_pct: 100, progress_date: `${YEAR}-02-20`, total: null, year_plan: 0, year_disbursed: 0, late: false, target: 0, rate: 0
  })
];

const CONTRACTORS = [
  { id: 1, name: 'Nhà thầu mẫu A', tax_code: '9900000001', address: 'Địa chỉ mẫu 1', representative: 'Người đại diện mẫu A', rep_title: 'Giám đốc', phone: '0000000001', email: 'nha-thau-a@example.invalid', note: null, contract_count: 1, review_count: 1, last_rating: 'good', last_rating_name: 'Tốt' },
  { id: 2, name: 'Nhà thầu mẫu B', tax_code: '9900000002', address: 'Địa chỉ mẫu 2', representative: null, rep_title: null, phone: null, email: null, note: null, contract_count: 1, review_count: 0, last_rating: null, last_rating_name: null }
];

function pkg(o) {
  const p = PROJECTS.find((x) => x.id === o.project_id);
  return {
    id: o.id, project_id: o.project_id, project_code: p.code, project_name: p.name, name: o.name, field: o.field, field_name: o.field === 'XL' ? 'Xây lắp' : 'Tư vấn',
    price: o.price, funding_source: o.funding_source, source_name: o.funding_source === 'NSP' ? 'Ngân sách phường' : 'Ngân sách Thành phố',
    selection_method: o.selection_method, method_name: CATALOGS.selection_methods.find((x) => x.code === o.selection_method).name,
    procurement_mode: '1G1T', mode_name: 'Một giai đoạn một túi hồ sơ', online: 1, org_time: `Quý II/${YEAR}`,
    contract_type: 'TG', contract_type_name: 'Hợp đồng trọn gói', duration: '240 ngày', plan_decision_no: '30/QĐ-MAU', plan_decision_date: `${YEAR}-03-25`,
    status: o.status, status_name: LABELS.package_status[o.status], contractor_id: o.contractor_id || null,
    contractor_name: o.contractor_id ? CONTRACTORS.find((k) => k.id === o.contractor_id).name : null,
    award_price: o.award_price || null, award_decision_no: o.award_decision_no || null, award_decision_date: o.award_decision_date || null,
    contract_count: o.contract_count || 0, note: null, sort_order: 0
  };
}

const PACKAGES = [
  pkg({ id: 1, project_id: 1, name: 'Gói thầu mẫu số 1 — Thi công xây lắp', field: 'XL', price: 9000000000, funding_source: 'NSTP', selection_method: 'DTRR', status: 'awarded', contractor_id: 1, award_price: 8800000000, award_decision_no: '41/QĐ-MAU', award_decision_date: `${YEAR}-04-20`, contract_count: 1 }),
  pkg({ id: 2, project_id: 1, name: 'Gói thầu mẫu số 2 — Tư vấn giám sát', field: 'TV', price: 350000000, funding_source: 'NSTP', selection_method: 'CDTRG', status: 'awarded', contractor_id: 2, contract_count: 1 }),
  pkg({ id: 3, project_id: 2, name: 'Gói thầu mẫu số 3 — Xây lắp nhà sinh hoạt', field: 'XL', price: 2100000000, funding_source: 'NSP', selection_method: 'CHCT', status: 'selecting' })
];

function contract(o) {
  const p = PROJECTS.find((x) => x.id === o.project_id);
  return {
    id: o.id, project_id: o.project_id, project_code: p.code, project_name: p.name, package_id: o.package_id, package_name: PACKAGES.find((g) => g.id === o.package_id).name,
    contractor_id: o.contractor_id, contractor_name: CONTRACTORS.find((k) => k.id === o.contractor_id).name, number: o.number, sign_date: o.sign_date, name: o.name,
    value: o.value, current_value: o.current_value, contract_type: 'TG', contract_type_name: 'Hợp đồng trọn gói', start_date: o.sign_date, end_date: `${YEAR}-12-31`, amended_end: o.amended_end || null,
    status: 'active', status_name: LABELS.contract_status.active, acceptance_date: null, acceptance_no: null, acceptance_note: null,
    warranty_months: null, warranty_end: null, warranty_note: null, warranty_active: false, settlement_value: null, note: null,
    advance: o.advance, payment: o.payment, other: 0, recovered: o.recovered, advance_outstanding: o.advance - o.recovered,
    disbursed: o.advance + o.payment, remaining: o.current_value - o.advance - o.payment, paid_pct: Math.round(((o.advance + o.payment) / o.current_value) * 1000) / 10
  };
}

const CONTRACTS = [
  contract({ id: 1, project_id: 1, package_id: 1, contractor_id: 1, number: '01/HĐ-MAU', sign_date: `${YEAR}-04-28`, name: 'Hợp đồng mẫu thi công xây lắp', value: 8800000000, current_value: 8950000000, amended_end: `${YEAR + 1}-03-31`, advance: 1760000000, payment: 2200000000, recovered: 600000000 }),
  contract({ id: 2, project_id: 1, package_id: 2, contractor_id: 2, number: '02/HĐ-MAU', sign_date: `${YEAR}-05-05`, name: 'Hợp đồng mẫu tư vấn giám sát', value: 340000000, current_value: 340000000, advance: 0, payment: 0, recovered: 0 })
];

function disb(o) {
  const p = PROJECTS.find((x) => x.id === o.project_id);
  const c = o.contract_id ? CONTRACTS.find((x) => x.id === o.contract_id) : null;
  return {
    id: o.id, project_id: o.project_id, project_code: p.code, project_name: p.name, contract_id: o.contract_id || null, contract_number: c ? c.number : null,
    kind: o.kind, kind_name: LABELS.disb_kinds[o.kind], pay_date: o.pay_date, plan_year: YEAR, amount: o.amount, advance_recovered: o.advance_recovered || 0,
    funding_source: o.funding_source, source_name: o.funding_source === 'NSP' ? 'Ngân sách phường' : 'Ngân sách Thành phố', voucher_no: o.voucher_no || null, content: o.content
  };
}

const DISBURSEMENTS = [
  disb({ id: 3, project_id: 1, kind: 'other', pay_date: `${YEAR}-06-05`, amount: 120000000, funding_source: 'NSP', content: 'Chi phí quản lý dự án (mẫu)' }),
  disb({ id: 2, project_id: 1, contract_id: 1, kind: 'payment', pay_date: `${YEAR}-05-28`, amount: 2200000000, advance_recovered: 600000000, funding_source: 'NSTP', voucher_no: 'CT-MAU-002', content: 'Thanh toán khối lượng đợt 1 (mẫu)' }),
  disb({ id: 1, project_id: 1, contract_id: 1, kind: 'advance', pay_date: `${YEAR}-05-10`, amount: 1760000000, funding_source: 'NSTP', voucher_no: 'CT-MAU-001', content: 'Tạm ứng hợp đồng (mẫu)' })
];

function plan(o) {
  const p = PROJECTS.find((x) => x.id === o.project_id);
  return {
    id: o.id, project_id: o.project_id, project_code: p.code, project_name: p.name, year: YEAR, funding_source: o.funding_source,
    source_name: o.funding_source === 'NSP' ? 'Ngân sách phường' : 'Ngân sách Thành phố', kind: o.kind, kind_name: LABELS.plan_kinds[o.kind], amount: o.amount,
    decision_no: o.decision_no || null, decision_date: o.decision_date || null, note: null
  };
}

const PLANS = [
  plan({ id: 1, project_id: 1, funding_source: 'NSTP', kind: 'initial', amount: 6000000000, decision_no: '05/QĐ-GV-MAU', decision_date: `${YEAR}-01-05` }),
  plan({ id: 2, project_id: 1, funding_source: 'NSP', kind: 'supplement', amount: 1000000000 }),
  plan({ id: 3, project_id: 2, funding_source: 'NSP', kind: 'initial', amount: 2000000000 })
];

const GUARANTEES = [
  { id: 1, contract_id: 1, contract_number: '01/HĐ-MAU', project_id: 1, project_code: 'DA-MAU-01', project_name: PROJECTS[0].name, contractor_name: 'Nhà thầu mẫu A', kind: 'performance', kind_name: LABELS.guarantee_kinds.performance, bank: 'Ngân hàng mẫu X', number: 'BL-MAU-001', value: 264000000, issue_date: `${YEAR}-04-28`, expiry_date: `${YEAR}-07-07`, status: 'active', status_name: LABELS.guarantee_status.active, days_left: 22, note: null }
];

const LEGAL = [
  { id: 1, project_id: 1, phase: 'prepare', phase_name: LABELS.phases.prepare, name: 'Quyết định chủ trương đầu tư', basis: 'Luật Đầu tư công 2024', status: 'done', status_name: LABELS.legal_status.done, doc_no: '01/QĐ-MAU', doc_date: `${YEAR}-01-15`, issuer: null, due_date: null, note: null, overdue: false, file_count: 0, sort_order: 10 },
  { id: 2, project_id: 1, phase: 'prepare', phase_name: LABELS.phases.prepare, name: 'Báo cáo nghiên cứu khả thi hoặc Báo cáo kinh tế – kỹ thuật', basis: 'Luật Xây dựng', status: 'doing', status_name: LABELS.legal_status.doing, doc_no: null, doc_date: null, issuer: null, due_date: `${YEAR}-05-30`, note: null, overdue: true, file_count: 0, sort_order: 20 },
  { id: 3, project_id: 1, phase: 'execute', phase_name: LABELS.phases.execute, name: 'Thông báo khởi công xây dựng', basis: 'Luật Xây dựng', status: 'todo', status_name: LABELS.legal_status.todo, doc_no: null, doc_date: null, issuer: null, due_date: null, note: null, overdue: false, file_count: 0, sort_order: 30 }
];

const PROGRESS = {
  progress_pct: 42.5,
  progress_date: `${YEAR}-06-10`,
  milestones: [
    { id: 1, project_id: 1, name: 'Khởi công', kind: 'start', kind_name: LABELS.milestone_kinds.start, planned_date: `${YEAR}-05-01`, actual_date: `${YEAR}-05-06`, percent: null, note: null, late: true, delay_days: 5 },
    { id: 2, project_id: 1, name: 'Hoàn thành nền đường', kind: 'item', kind_name: LABELS.milestone_kinds.item, planned_date: `${YEAR + 1}-02-28`, actual_date: null, percent: null, note: null, late: false, delay_days: 0 }
  ],
  log: [{ id: 1, project_id: 1, log_date: `${YEAR}-06-10`, percent: 42.5, note: 'Cập nhật khối lượng (mẫu)', user_name: 'Cán bộ mẫu A', created_at: `${YEAR}-06-10 09:30:00` }]
};

function capRow(pid, src, initial, supplement, disbursed) {
  const p = PROJECTS.find((x) => x.id === pid);
  const planTotal = initial + supplement;
  return {
    project_id: pid, project_code: p.code, project_name: p.name, funding_source: src, source_name: src === 'NSP' ? 'Ngân sách phường' : 'Ngân sách Thành phố',
    initial, adjust: 0, supplement, plan: planTotal, disbursed, rate: planTotal ? Math.round((disbursed / planTotal) * 1000) / 10 : 0, target: 30, late: planTotal > 0 && (disbursed / planTotal) * 100 + 5 < 30, month: 6
  };
}

const SUMMARY = {
  year: YEAR,
  rows: [capRow(1, 'NSTP', 6000000000, 0, 3960000000), capRow(1, 'NSP', 0, 1000000000, 120000000), capRow(2, 'NSP', 2000000000, 0, 0)],
  sources: [
    { funding_source: 'NSTP', source_name: 'Ngân sách Thành phố', initial: 6000000000, adjust: 0, supplement: 0, plan: 6000000000, disbursed: 3960000000, rate: 66, target: 30, late: false, month: 6 },
    { funding_source: 'NSP', source_name: 'Ngân sách phường', initial: 2000000000, adjust: 0, supplement: 1000000000, plan: 3000000000, disbursed: 120000000, rate: 4, target: 30, late: true, month: 6 }
  ],
  total: { plan: 9000000000, disbursed: 4080000000, rate: 45.3, target: 30, late: false, month: 6 },
  chart: { year: YEAR, plan: 9000000000, disbursed: 4080000000, rate: 45.3, ref_month: 6, late: false, target: 30, months: [] },
  targets: META.options.disburse_targets
};

const clone = (v) => JSON.parse(JSON.stringify(v));
const has = (text, q) => String(text || '').toLowerCase().includes(q);

/** Trả dữ liệu mẫu theo URL như máy chủ thật (chỉ phục vụ GET). */
export function sampleGet(url) {
  const [path, query = ''] = String(url).split('?');
  const q = new URLSearchParams(query);
  const text = (q.get('q') || '').trim().toLowerCase();
  const status = q.get('status') || '';
  const pid = Number(q.get('project_id')) || 0;
  let m;

  if (path === '/api/ipm/meta') return clone(META);
  if (path === '/api/directory/users' || path === '/api/directory/departments') return [];

  if (path === '/api/ipm/projects') {
    const phase = q.get('phase') || '';
    return clone(PROJECTS.filter((p) => (!status || p.status === status) && (!phase || p.phase === phase) && (!text || has(`${p.code} ${p.name} ${p.location}`, text))));
  }
  if ((m = path.match(/^\/api\/ipm\/projects\/(\d+)$/))) {
    const p = PROJECTS.find((x) => x.id === Number(m[1]));
    if (!p) throw Object.assign(new Error('Không tìm thấy dự án'), { status: 404 });
    const decisions = [];
    if (p.policy_no) decisions.push({ id: p.id * 10 + 1, project_id: p.id, kind: 'policy', kind_name: LABELS.decision_kinds.policy, number: p.policy_no, date: p.policy_date, authority: 'Cơ quan mẫu', total: 12000000000, content: null });
    if (p.decision_no) decisions.push({ id: p.id * 10 + 2, project_id: p.id, kind: 'approve', kind_name: LABELS.decision_kinds.approve, number: p.decision_no, date: p.decision_date, authority: 'Cơ quan mẫu', total: p.total, content: null, ...(p.costs || {}) });
    return clone({
      ...p,
      decisions,
      counts: {
        legal: p.id === 1 ? LEGAL.length : 0, legal_done: p.id === 1 ? 1 : 0, legal_overdue: p.id === 1 ? 1 : 0,
        packages: PACKAGES.filter((g) => g.project_id === p.id).length, contracts: CONTRACTS.filter((c) => c.project_id === p.id).length, milestones: p.id === 1 ? 2 : 0
      },
      finance: { year: YEAR, plan: p.year_plan, disbursed: p.year_disbursed, rate: p.rate, ref_month: 6, late: p.late, target: p.target, cumulative: p.year_disbursed },
      perms: PERMS
    });
  }
  if ((m = path.match(/^\/api\/ipm\/projects\/(\d+)\/legal$/))) return clone(Number(m[1]) === 1 ? LEGAL : []);
  if ((m = path.match(/^\/api\/ipm\/projects\/(\d+)\/progress$/))) {
    const p = PROJECTS.find((x) => x.id === Number(m[1]));
    return clone(Number(m[1]) === 1 ? PROGRESS : { progress_pct: p ? p.progress_pct : 0, progress_date: p ? p.progress_date : null, milestones: [], log: [] });
  }

  if (path === '/api/ipm/packages') {
    return clone(PACKAGES.filter((g) => (!pid || g.project_id === pid) && (!status || g.status === status) && (!text || has(`${g.name} ${g.plan_decision_no} ${g.project_code}`, text))));
  }
  if ((m = path.match(/^\/api\/ipm\/packages\/(\d+)$/))) {
    const g = PACKAGES.find((x) => x.id === Number(m[1]));
    if (!g) throw Object.assign(new Error('Không tìm thấy gói thầu'), { status: 404 });
    return clone(g);
  }

  if (path === '/api/ipm/contracts') {
    return clone(CONTRACTS.filter((c) => (!pid || c.project_id === pid) && (!status || c.status === status) && (!text || has(`${c.number} ${c.name} ${c.contractor_name} ${c.project_code}`, text))));
  }
  if ((m = path.match(/^\/api\/ipm\/contracts\/(\d+)$/))) {
    const c = CONTRACTS.find((x) => x.id === Number(m[1]));
    if (!c) throw Object.assign(new Error('Không tìm thấy hợp đồng'), { status: 404 });
    return clone({
      ...c,
      amendments: c.id === 1 ? [{ id: 1, contract_id: 1, number: 'PL01', sign_date: `${YEAR}-06-01`, content: 'Gia hạn thời gian thực hiện (mẫu)', value_change: 150000000, new_end_date: `${YEAR + 1}-03-31` }] : [],
      guarantees: GUARANTEES.filter((g) => g.contract_id === c.id),
      disbursements: DISBURSEMENTS.filter((d) => d.contract_id === c.id),
      reviews: c.id === 1 ? [{ id: 1, contract_id: 1, contractor_id: 1, review_date: `${YEAR}-06-12`, rating: 'good', rating_name: 'Tốt', score: 90, content: 'Thi công đúng tiến độ (mẫu)', reviewer_name: 'Cán bộ mẫu A' }] : [],
      perms: PERMS
    });
  }

  if (path === '/api/ipm/contractors') {
    return clone(CONTRACTORS.filter((k) => !text || has(`${k.name} ${k.tax_code} ${k.representative}`, text)));
  }
  if ((m = path.match(/^\/api\/ipm\/contractors\/(\d+)$/))) {
    const k = CONTRACTORS.find((x) => x.id === Number(m[1]));
    if (!k) throw Object.assign(new Error('Không tìm thấy nhà thầu'), { status: 404 });
    return clone({
      ...k,
      contracts: CONTRACTS.filter((c) => c.contractor_id === k.id),
      packages: PACKAGES.filter((g) => g.contractor_id === k.id && g.award_decision_no).map((g) => ({ id: g.id, name: g.name, award_decision_no: g.award_decision_no, award_decision_date: g.award_decision_date, award_price: g.award_price, project_code: g.project_code })),
      reviews: k.id === 1 ? [{ id: 1, contractor_id: 1, contract_id: 1, contract_number: '01/HĐ-MAU', project_code: 'DA-MAU-01', review_date: `${YEAR}-06-12`, rating: 'good', rating_name: 'Tốt', score: 90, content: 'Thi công đúng tiến độ (mẫu)', reviewer_name: 'Cán bộ mẫu A' }] : [],
      perms: PERMS
    });
  }

  if (path === '/api/ipm/disbursements') return clone(DISBURSEMENTS.filter((d) => !pid || d.project_id === pid));
  if (path === '/api/ipm/capital/plans') return clone(PLANS.filter((x) => !pid || x.project_id === pid));
  if (path === '/api/ipm/capital/summary') return clone(SUMMARY);
  if (path === '/api/ipm/guarantees') return clone(GUARANTEES);

  throw Object.assign(new Error('Chế độ xem mẫu chưa có dữ liệu cho mục này'), { status: 404 });
}
