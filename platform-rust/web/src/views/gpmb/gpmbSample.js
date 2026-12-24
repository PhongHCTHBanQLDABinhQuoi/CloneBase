// Dữ liệu MẪU TỔNG HỢP cho chế độ xem mẫu (?preview=sample) — đúng hình dạng JSON của /api/gpmb/*.
// Hoàn toàn tự đặt (tên kiểu "Hộ mẫu A"); không phải người thật, không lấy từ CSDL.

const STEPS = [
  { code: 's01', no: '1', name: 'Ban hành thông báo thu hồi đất', milestone: 'notice' },
  { code: 's02', no: '2', name: 'Xác minh, kiểm đếm', milestone: 'kiem_dem' },
  { code: 's09', no: '9', name: 'Dự thảo phương án bồi thường chi tiết' },
  { code: 's12', no: '12', name: 'Niêm yết dự thảo phương án', milestone: 'niem_yet' },
  { code: 's15', no: '15', name: 'Quyết định phê duyệt phương án bồi thường', milestone: 'phe_duyet' },
  { code: 's18', no: '18', name: 'Thực hiện bồi thường, hỗ trợ, tái định cư', milestone: 'chi_tra' },
  { code: 's19', no: '19', name: 'Chủ tịch UBND ban hành quyết định thu hồi đất', milestone: 'thu_hoi' },
  { code: 's20', no: '20', name: 'Tiếp nhận mặt bằng, bàn giao quỹ đất cho chủ đầu tư', milestone: 'ban_giao' }
];

const CATALOGS = {
  steps: STEPS,
  land_types: [{ code: 'ODT', name: 'Đất ở' }, { code: 'CLN', name: 'Đất trồng cây lâu năm' }, { code: 'TMD', name: 'Đất thương mại, dịch vụ' }],
  legal_statuses: [{ code: 'GCN', name: 'Có giấy chứng nhận quyền sử dụng đất' }, { code: 'GTAY', name: 'Giấy tay mua bán' }],
  asset_types: [{ code: 'NHA', name: 'Nhà ở' }, { code: 'CAY', name: 'Cây trồng' }, { code: 'VKT', name: 'Vật kiến trúc' }],
  owner_roles: [{ code: 'owner', name: 'Chủ sử dụng' }, { code: 'co_owner', name: 'Đồng sử dụng' }, { code: 'rep', name: 'Người đại diện' }, { code: 'auth', name: 'Người được ủy quyền' }],
  tdc_forms: [{ code: 'CH', name: 'Căn hộ chung cư' }, { code: 'ND', name: 'Nền đất' }, { code: 'TL', name: 'Tự lo chỗ ở' }],
  tdc_statuses: [{ code: 'CHUA', name: 'Chưa bố trí' }, { code: 'XET', name: 'Đang xét bố trí' }, { code: 'DA', name: 'Đã bố trí' }],
  handover_statuses: [{ code: 'CHUA', name: 'Chưa bàn giao' }, { code: 'MP', name: 'Đã bàn giao một phần' }, { code: 'TB', name: 'Đã bàn giao toàn bộ' }],
  issue_types: [{ code: 'GIA', name: 'Chưa đồng thuận đơn giá, giá trị bồi thường' }, { code: 'KHAC', name: 'Vướng mắc khác' }],
  quarters: [{ code: 'KP17', name: 'Khu phố 17' }, { code: 'KP18', name: 'Khu phố 18' }],
  wards: [{ code: 'BQ', name: 'Bình Quới' }]
};

const OPTIONS = { restrict_team: true, team_dept_ids: null, payment_days: 30, listing_days: 30, notice_days_agri: 90, notice_days_nonagri: 180 };
const MILESTONES = {
  notice: 'Đã có thông báo thu hồi đất',
  kiem_dem: 'Đã kiểm đếm',
  niem_yet: 'Đã niêm yết dự thảo phương án',
  phe_duyet: 'Đã phê duyệt phương án',
  chi_tra: 'Đã chi trả',
  thu_hoi: 'Đã có quyết định thu hồi đất',
  ban_giao: 'Đã bàn giao mặt bằng'
};
const PROJECT = {
  id: 1, code: 'DA-MAU', name: 'Dự án mẫu (xem thử giao diện)', label: 'DA-MAU: Dự án mẫu (xem thử giao diện)',
  phase: 'execute', phase_name: 'Thực hiện dự án', status: 'active', status_name: 'Đang triển khai', location: 'Khu vực mẫu'
};

export const SAMPLE_META = {
  perms: { view: true, manage: true, finance: true, settings: true, teams: [], restricted: false },
  teams: [{ id: 11, code: 'TOBT1', name: 'Tổ mẫu 1' }],
  catalogs: CATALOGS,
  options: OPTIONS,
  projects: [PROJECT],
  kinds: { household: 'Hộ gia đình, cá nhân', organization: 'Tổ chức' },
  statuses: { open: 'Đang thực hiện', blocked: 'Vướng mắc', done: 'Hoàn thành', stopped: 'Dừng, bảo lưu' },
  recover_kinds: { full: 'Thu hồi toàn phần', partial: 'Thu hồi một phần' },
  milestones: MILESTONES,
  has_workflow: true,
  has_ipm: true,
  today: '2026-12-24'
};

function listItem(o) {
  return {
    project_id: 1, project_code: 'DA-MAU', kind: 'household', kind_name: 'Hộ gia đình, cá nhân', team_dept_id: 11, team_name: 'Tổ mẫu 1',
    officer_id: null, officer_name: 'Cán bộ mẫu', issue_type_name: '', overdue_payment: false, can_edit: true, pii_hidden: false, milestones: {}, ...o
  };
}

const SAMPLE_ITEMS = [
  listItem({
    id: 9001, code: 'DA-MAU-0001', owners_text: 'Hộ mẫu A; Thành viên mẫu A2', address: '1, Đường Mẫu 1, Khu phố 17, phường Bình Quới',
    map_sheet: '10', parcel_no: '101', land_type_name: 'Đất ở', recover_kind: 'partial', recover_area: 80, status: 'open', status_name: 'Đang thực hiện',
    last_step: { code: 's02', no: '2', name: 'Xác minh, kiểm đếm', date: '2026-11-20' },
    next_step: { code: 's09', no: '9', name: 'Dự thảo phương án bồi thường chi tiết' }, pct: 25,
    milestones: { notice: '2026-11-02', kiem_dem: '2026-11-20', phe_duyet: '2026-12-01', chi_tra: true }
  }),
  listItem({
    id: 9002, code: 'DA-MAU-0002', kind: 'organization', kind_name: 'Tổ chức', owners_text: 'Tổ chức mẫu B', address: '22, Đường Mẫu 2, Khu phố 18, phường Bình Quới',
    map_sheet: '10', parcel_no: '202', land_type_name: 'Đất thương mại, dịch vụ', recover_kind: 'full', recover_area: 300, status: 'blocked', status_name: 'Vướng mắc',
    issue_type_name: 'Chưa đồng thuận đơn giá, giá trị bồi thường', last_step: { code: 's01', no: '1', name: 'Ban hành thông báo thu hồi đất', date: '2026-11-02' },
    next_step: { code: 's02', no: '2', name: 'Xác minh, kiểm đếm' }, pct: 13, milestones: { notice: '2026-11-02', phe_duyet: '2026-10-01' }, overdue_payment: true
  }),
  listItem({
    id: 9003, code: 'DA-MAU-0003', owners_text: '', address: '', pii_hidden: true, can_edit: false, team_dept_id: null, team_name: '', officer_name: '',
    map_sheet: '7', parcel_no: '55', land_type_name: 'Đất trồng cây lâu năm', recover_kind: 'partial', recover_area: 150.5, status: 'done', status_name: 'Hoàn thành',
    last_step: { code: 's20', no: '20', name: 'Tiếp nhận mặt bằng, bàn giao quỹ đất cho chủ đầu tư', date: '2026-12-15' }, next_step: null, pct: 100,
    milestones: { notice: '2026-08-01', kiem_dem: '2026-08-20', niem_yet: '2026-09-10', phe_duyet: '2026-10-05', chi_tra: '2026-10-20', thu_hoi: '2026-11-10', ban_giao: '2026-12-15' }
  })
];

export function sampleList(f = {}) {
  const q = String(f.q || '').trim().toLowerCase();
  const items = SAMPLE_ITEMS.filter((c) => {
    if (f.status && c.status !== f.status) return false;
    if (f.overdue && !c.overdue_payment) return false;
    if (f.milestone) {
      const neg = f.milestone.startsWith('!');
      const has = !!c.milestones[f.milestone.replace(/^!/, '')];
      if (has === neg) return false;
    }
    return !q || `${c.code} ${c.owners_text} ${c.address} ${c.map_sheet}/${c.parcel_no}`.toLowerCase().includes(q);
  });
  return { total: items.length, page: 1, size: 10, items };
}

const STEP_DATES = ['2026-08-01', '2026-08-20', '2026-09-01', '2026-09-10', '2026-10-05', '2026-10-20', '2026-11-10', '2026-12-15'];

function detailBase(item, doneCount) {
  const steps = STEPS.map((s, i) => ({ ...s, done_date: i < doneCount ? STEP_DATES[i] : null, note: i === 0 && doneCount ? 'Ghi chú mẫu' : null }));
  return {
    id: item.id, code: item.code, project_id: 1, project: PROJECT, kind: item.kind, kind_name: item.kind_name, status: item.status, status_name: item.status_name,
    map_sheet: item.map_sheet, parcel_no: item.parcel_no, land_type: 'ODT', land_type_name: item.land_type_name, legal_status: 'GCN',
    legal_status_name: 'Có giấy chứng nhận quyền sử dụng đất', quarter: 'KP17', quarter_name: 'Khu phố 17', ward: 'BQ', ward_name: 'Bình Quới',
    parcel_area: item.recover_area + 40, recover_area: item.recover_area, recover_kind: item.recover_kind, assets: ['NHA', 'CAY'], assets_note: 'Mô tả tài sản mẫu',
    team_dept_id: item.team_dept_id, team_name: item.team_name, officer_id: item.officer_id, officer_name: item.officer_name,
    issue_type: item.status === 'blocked' ? 'GIA' : null, issue_type_name: item.issue_type_name, issue_note: item.status === 'blocked' ? 'Nội dung vướng mắc mẫu' : null,
    note: 'Bản ghi mẫu tổng hợp', created_by: 0, created_by_name: 'Cán bộ mẫu', created_at: '2026-11-01 08:00:00', updated_at: '2026-12-20 09:30:00',
    plan_decision_no: '01/QĐ-MAU', plan_decision_date: '2026-12-01', plan_note: null,
    tdc_form: 'CH', tdc_form_name: 'Căn hộ chung cư', tdc_status: 'XET', tdc_status_name: 'Đang xét bố trí', tdc_wish1: 'Nguyện vọng mẫu 1', tdc_wish2: null, tdc_wish3: null,
    tdc_decision_no: null, tdc_decision_date: null, tdc_handover_date: null, tdc_note: null,
    handover_status: 'MP', handover_status_name: 'Đã bàn giao một phần', handover_date: '2026-12-15', handover_record_no: 'BB-MAU-01', handover_area: 40, handover_note: null,
    enforce: 0, enforce_decision_no: null, enforce_decision_date: null, enforce_date: null, enforce_note: null,
    workflow_job_id: null, file_count: 2, overdue_payment: item.overdue_payment, steps,
    progress: {
      last_step: item.last_step, next_step: item.next_step, milestones: item.milestones, done_count: doneCount, step_count: STEPS.length,
      pct: Math.round((doneCount / STEPS.length) * 100)
    }
  };
}

export function sampleDetail(id) {
  const item = SAMPLE_ITEMS.find((x) => x.id === id) || SAMPLE_ITEMS[0];
  if (item.pii_hidden) {
    // Người chỉ có quyền xem: máy chủ lược bỏ họ tên, giấy tờ, điện thoại, địa chỉ, số tiền và mọi ô ghi chú tự do.
    const base = detailBase(item, STEPS.length);
    return {
      ...base, house_no: null, street: null, address: '',
      note: null, assets_note: null, issue_note: null, plan_note: null, tdc_wish1: null, tdc_wish2: null, tdc_wish3: null, tdc_note: null,
      handover_note: null, enforce_note: null, steps: base.steps.map((s) => ({ ...s, note: null })),
      owners: [{ id: 3, role: 'owner', role_name: 'Chủ sử dụng', full_name: 'Chủ sử dụng 1', has_id_number: true, has_phone: false }],
      comp_land: null, comp_assets: null, comp_support: null, comp_bonus: null, money_hidden: true, owners_pii_hidden: true,
      perms: { edit: false, pii: false, money: false, pay: false }
    };
  }
  const paid = item.id === 9001 ? 400000000 : 0;
  return {
    ...detailBase(item, item.id === 9001 ? 2 : 1), house_no: '1', street: 'Đường Mẫu 1', address: item.address,
    owners: [
      { id: 1, role: 'owner', role_name: 'Chủ sử dụng', full_name: item.owners_text.split('; ')[0], id_number: 'MAU000001', phone: '0900000001', address: 'Địa chỉ liên hệ mẫu' },
      { id: 2, role: 'co_owner', role_name: 'Đồng sử dụng', full_name: 'Thành viên mẫu', id_number: null, phone: null, address: null }
    ],
    comp_land: 800000000, comp_assets: 150000000, comp_support: 50000000, comp_bonus: 0, plan_total: 1000000000, paid_total: paid, remaining: 1000000000 - paid,
    payments: paid
      ? [{ id: 1, case_id: item.id, pay_date: '2026-12-10', amount: paid, voucher_no: 'CT-MAU-01', content: 'Chi trả đợt 1 (mẫu)', created_by: 0, created_by_name: 'Cán bộ mẫu', created_at: '2026-12-10 10:00:00' }]
      : [],
    perms: { edit: true, pii: true, money: true, pay: true }
  };
}

const REPORT_ROW = {
  total: 3, counted: 2, listed: 1, approved: 3, paid: 2, handed: 1, blocked: 1, area_total: 530.5, area_handed: 150.5, plan_total: 3500000000, paid_amount: 400000000,
  recovered_decision: 1, overdue_payment: 1, by_issue: { GIA: 1 }, area_pct: 28.4, handed_pct: 33.3, issues_text: 'Chưa đồng thuận đơn giá, giá trị bồi thường: 1'
};

export const SAMPLE_REPORT = {
  rows: [{ ...REPORT_ROW, project_id: 1, project: PROJECT.label }],
  teams: [{ ...REPORT_ROW, team_id: 11, team: 'Tổ mẫu 1' }],
  total: {
    total: 3, counted: 2, listed: 1, approved: 3, paid: 2, handed: 1, blocked: 1, area_total: 530.5, area_handed: 150.5, recovered_decision: 1, overdue_payment: 1,
    plan_total: 3500000000, paid_amount: 400000000, area_pct: 28.4
  },
  money: true,
  columns: [
    { key: 'project', label: 'Dự án' }, { key: 'total', label: 'Tổng hồ sơ', type: 'number' }, { key: 'counted', label: 'Đã kiểm đếm', type: 'number' },
    { key: 'listed', label: 'Đã niêm yết dự thảo', type: 'number' }, { key: 'approved', label: 'Đã phê duyệt phương án', type: 'number' },
    { key: 'paid', label: 'Đã chi trả (hồ sơ)', type: 'number' }, { key: 'plan_total', label: 'Giá trị phương án được duyệt (đồng)', type: 'number' },
    { key: 'paid_amount', label: 'Số tiền đã chi trả (đồng)', type: 'number' }, { key: 'recovered_decision', label: 'Đã có QĐ thu hồi đất', type: 'number' },
    { key: 'handed', label: 'Đã bàn giao mặt bằng (hồ sơ)', type: 'number' }, { key: 'area_handed', label: 'Diện tích đã bàn giao (m²)', type: 'number' },
    { key: 'area_total', label: 'Tổng diện tích thu hồi (m²)', type: 'number' }, { key: 'area_pct', label: 'Tỷ lệ diện tích đã bàn giao (%)', type: 'number' },
    { key: 'blocked', label: 'Hồ sơ vướng mắc', type: 'number' }, { key: 'issues_text', label: 'Phân loại vướng mắc' },
    { key: 'overdue_payment', label: 'Quá hạn chi trả', type: 'number' }
  ],
  generated_at: '2026-12-24 08:00:00'
};

export const SAMPLE_SETTINGS = {
  catalogs: [
    { key: 'steps', label: 'Các bước tiến trình hồ sơ', basis: 'Khung quy trình mẫu (rút gọn cho chế độ xem mẫu).', stepList: true, items: STEPS, customized: false },
    { key: 'land_types', label: 'Loại đất', basis: 'Danh mục mẫu.', stepList: false, items: CATALOGS.land_types, customized: false },
    { key: 'issue_types', label: 'Loại vướng mắc', basis: 'Danh mục mẫu.', stepList: false, items: CATALOGS.issue_types, customized: true }
  ],
  options: OPTIONS,
  options_basis: {
    restrict_team: 'Phân công theo Tổ nghiệp vụ (mẫu).',
    payment_days: 'Thời hạn chi trả kể từ ngày phê duyệt phương án (mẫu).',
    listing_days: 'Thời gian niêm yết dự thảo phương án (mẫu).',
    notice_days_agri: 'Thời hạn thông báo thu hồi đất nông nghiệp (mẫu).',
    notice_days_nonagri: 'Thời hạn thông báo thu hồi đất phi nông nghiệp (mẫu).'
  },
  milestones: MILESTONES,
  teams: [{ id: 11, code: 'TOBT1', name: 'Tổ mẫu 1' }],
  departments: [],
  can_edit: false
};
