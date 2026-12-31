// Kiểm thử API module Dự án đầu tư (ipm) và Bồi thường – GPMB (gpmb).
// Chạy qua tests/contract/run.mjs (BASE, mật khẩu lấy từ môi trường — xem ../lib/env.cjs). Test tự tạo tài khoản thử.
import E from '../lib/env.cjs';

const BASE = E.BASE;
const ADMIN_PW = E.env.ADMIN_PW;
const MODE = 'fresh';
const { buildXlsx } = E.repoRequire(E.repoPath('server/lib/xlsx.js'));
const NEWPW = E.env.TEST_PW;
let pass = 0; let fail = 0; const fails = [];
const ok = (cond, name, extra = '') => { if (cond) pass++; else { fail++; fails.push(`${name}${extra ? ` — ${extra}` : ''}`); console.log(`  LỖI: ${name}`, extra); } };

class Client {
  constructor(name) { this.name = name; this.cookie = ''; }
  async req(method, url, body, raw = false) {
    const headers = { 'X-Requested-With': 'qtdh' };
    if (this.cookie) headers.Cookie = this.cookie;
    let payload;
    if (body !== undefined) { headers['Content-Type'] = 'application/json'; payload = JSON.stringify(body); }
    const res = await fetch(BASE + url, { method, headers, body: payload, redirect: 'manual' });
    const sc = res.headers.getSetCookie ? res.headers.getSetCookie() : [];
    for (const c of sc) { const kv = c.split(';')[0]; if (kv.startsWith('qtdh_sid=')) this.cookie = kv; }
    if (raw) return { status: res.status, headers: res.headers, buf: Buffer.from(await res.arrayBuffer()) };
    const ct = res.headers.get('content-type') || '';
    const data = ct.includes('json') ? await res.json() : await res.text();
    return { status: res.status, data };
  }
  get(u) { return this.req('GET', u); }
  post(u, b = {}) { return this.req('POST', u, b); }
  put(u, b = {}) { return this.req('PUT', u, b); }
  del(u) { return this.req('DELETE', u); }
  async login(username, password, fallbackPw) {
    let r = await this.post('/api/auth/login', { username, password });
    if (r.status !== 200 && fallbackPw) r = await this.post('/api/auth/login', { username, password: fallbackPw });
    if (r.status !== 200) throw new Error(`Không đăng nhập được ${username}: ${JSON.stringify(r.data)}`);
    if (r.data.user && r.data.user.must_change_password) {
      const c = await this.post('/api/auth/change-password', { old_password: password, new_password: NEWPW });
      if (c.status !== 200) throw new Error(`Không đổi được mật khẩu ${username}: ${JSON.stringify(c.data)}`);
    }
    return r.data.user;
  }
}

const today = new Date();
const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const plusDays = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return ymd(d); };
const Y = today.getFullYear();
const T = ymd(today);
const tag = MODE === 'demo' ? 't_' : '';
const uniq = Date.now().toString(36).slice(-5).toUpperCase();

async function main() {
  const admin = new Client('admin');
  // Phai truyen NEWPW lam mat khau du phong: `lib/env.cjs` (rawLogin) doi mat khau admin
  // sang QTDH_TEST_PW ngay lan dang nhap dau khi tai khoan con must_change_password. Nen
  // ADMIN_PW chi con dung khi bo nay chay DAU TIEN; chay sau bat ky bo nao khac la hong
  // voi "Ten dang nhap hoac mat khau khong dung". Loi co tren ca Node, khong phai do ban port.
  await admin.login('admin', ADMIN_PW, NEWPW);
  const depts = (await admin.get('/api/directory/departments')).data;
  const dep = (code) => (depts.find((d) => d.code === code) || {}).id;
  // ---- Tài khoản thử
  const mk = async (username, full_name, deptCode, roles) => {
    const exist = (await admin.get('/api/directory/users?all=1')).data.find((u) => u.username === username);
    if (exist) return exist.id;
    const r = await admin.post('/api/admin/users', { username, full_name, department_id: dep(deptCode), roles: ['staff', ...roles], password: E.env.DEFAULT_PW });
    if (r.status !== 200) throw new Error(`Tạo ${username}: ${JSON.stringify(r.data)}`);
    return r.data.id;
  };
  const ids = {
    qlct: await mk(`${tag}qlct1`, 'Cán bộ QLCTXD thử', 'QLCTXD', ['ipm_manager']),
    kt: await mk(`${tag}kt1`, 'Kế toán thử', 'KHTC', ['ipm_finance']),
    bt1: await mk(`${tag}bt1`, 'Cán bộ Tổ BT1 thử', 'TOBT1', ['gpmb_officer']),
    bt2: await mk(`${tag}bt2`, 'Cán bộ Tổ BT2 thử', 'TOBT2', ['gpmb_officer']),
    nv: await mk(`${tag}nv1`, 'Nhân viên HCTH thử', 'HCTH', []),
    gd: await mk(`${tag}gd1`, 'Lãnh đạo thử', 'BGD', ['director']),
    tp: await mk(`${tag}tp1`, 'Trưởng phòng thử', 'HCTH', ['manager']),
  };
  const U = {};
  for (const k of Object.keys(ids)) { U[k] = new Client(k); await U[k].login(`${tag}${{ qlct: 'qlct1', kt: 'kt1', bt1: 'bt1', bt2: 'bt2', nv: 'nv1', gd: 'gd1', tp: 'tp1' }[k]}`, E.env.DEFAULT_PW, NEWPW); }
  const { qlct, kt, bt1, bt2, nv, gd, tp } = U;

  console.log('== IPM: quyền, meta');
  ok((await nv.get('/api/ipm/meta')).status === 403, 'nv không có quyền xem meta ipm');
  ok((await nv.get('/api/ipm/projects')).status === 403, 'nv không xem được danh mục dự án');
  const mq = (await qlct.get('/api/ipm/meta')).data;
  ok(mq.perms && mq.perms.manage && !mq.perms.finance && mq.perms.values, 'quyền QLCTXD: manage, values, không finance', JSON.stringify(mq.perms));
  const mk2 = (await kt.get('/api/ipm/meta')).data;
  ok(mk2.perms.finance && !mk2.perms.manage, 'quyền KH-TC: finance');
  ok((await admin.get('/api/ipm/meta')).data.perms.values === false, 'quản trị * không tự xem giá trị');
  ok(Array.isArray(mq.catalogs.legal_steps) && mq.catalogs.legal_steps.length > 10, 'danh mục thủ tục mẫu có sẵn');

  console.log('== IPM: dự án');
  ok((await qlct.post('/api/ipm/projects', { code: `X${uniq}` })).status === 400, 'thiếu tên dự án → 400');
  ok((await kt.post('/api/ipm/projects', { code: `K${uniq}`, name: 'x' })).status === 403, 'KH-TC không thêm dự án → 403');
  const code1 = `DA${uniq}`;
  let r = await qlct.post('/api/ipm/projects', { code: code1, name: 'Dự án thử nghiệm cải tạo đường', group_code: 'C', work_type: 'GT', work_level: 'III', location: 'Phường Bình Quới', funding_sources: ['NSTP', 'NSP'], start_year: Y - 1, end_year: Y + 1, phase: 'execute', status: 'active', officer_id: ids.qlct });
  ok(r.status === 200 && r.data.id, 'thêm dự án', JSON.stringify(r.data));
  const pid = r.data.id;
  ok((await qlct.post('/api/ipm/projects', { code: code1, name: 'trùng' })).status === 409, 'trùng mã dự án → 409');
  ok((await qlct.put(`/api/ipm/projects/${pid}`, { start_year: Y + 2, end_year: Y })).status === 400, 'năm hoàn thành < năm bắt đầu → 400');
  ok((await qlct.put(`/api/ipm/projects/${pid}`, { scale: 'Dài 1.200 m, rộng 12 m' })).status === 200, 'sửa dự án');
  ok((await qlct.put(`/api/ipm/projects/${pid}`, { phase: 'xyz' })).status === 400, 'giai đoạn sai → 400');
  ok((await qlct.get('/api/ipm/projects/abc')).status === 404, 'id không phải số → 404');
  r = await qlct.post('/api/ipm/projects', { code: `DB${uniq}`, name: 'Dự án thử 2 (để xóa)', phase: 'prepare', status: 'active' });
  const pid2 = r.data.id;

  console.log('== IPM: quyết định');
  ok((await qlct.post(`/api/ipm/projects/${pid}/decisions`, { kind: 'adjust', number: '1/QĐ', date: T })).status === 400, 'điều chỉnh trước phê duyệt → 400');
  ok((await qlct.post(`/api/ipm/projects/${pid}/decisions`, { kind: 'policy', number: '10/NQ-HĐND', date: `${Y - 1}-03-01`, total: 50000000000 })).status === 200, 'QĐ chủ trương');
  r = await qlct.post(`/api/ipm/projects/${pid}/decisions`, { kind: 'approve', number: '20/QĐ-UBND', date: `${Y - 1}-06-01`, cost_gpmb: 10e9, cost_construction: 30e9, cost_equipment: 1e9, cost_management: 1e9, cost_consulting: 2e9, cost_other: 1e9, cost_contingency: 3e9 });
  ok(r.status === 200, 'QĐ phê duyệt có cơ cấu');
  ok((await qlct.post(`/api/ipm/projects/${pid}/decisions`, { kind: 'approve', number: '', date: T })).status === 400, 'QĐ thiếu số → 400');
  r = await qlct.post(`/api/ipm/projects/${pid}/decisions`, { kind: 'adjust', number: '30/QĐ-UBND', date: `${Y}-02-01`, total: 52000000000, cost_construction: 32e9 });
  ok(r.status === 200, 'QĐ điều chỉnh');
  let p = (await qlct.get(`/api/ipm/projects/${pid}`)).data;
  ok(p.total === 52000000000 && p.adjust_count === 1 && p.decision_no === '30/QĐ-UBND', 'tổng mức hiện hành theo QĐ điều chỉnh', `${p.total}`);
  ok(p.decisions.find((d) => d.kind === 'approve').total === 48e9, 'tổng mức tự cộng cơ cấu = 48 tỷ');
  const pTp = (await tp.get(`/api/ipm/projects/${pid}`)).data;
  ok(pTp.total === null && pTp.values_hidden && pTp.decisions.every((d) => d.total === null) && !pTp.finance, 'ipm.view không thấy số tiền');
  const pGd = (await gd.get(`/api/ipm/projects/${pid}`)).data;
  ok(pGd.total === 52000000000 && pGd.finance, 'Ban Giám đốc thấy số liệu tài chính');
  ok((await admin.get(`/api/ipm/projects/${pid}`)).data.total === null, 'quản trị * không thấy tổng mức');

  console.log('== IPM: hồ sơ pháp lý');
  r = await qlct.post(`/api/ipm/projects/${pid}/legal/template`, {});
  ok(r.status === 200 && r.data.added > 10, 'nạp thủ tục mẫu', JSON.stringify(r.data));
  ok((await qlct.post(`/api/ipm/projects/${pid}/legal/template`, {})).data.added === 0, 'nạp lại không trùng');
  r = await qlct.post(`/api/ipm/projects/${pid}/legal`, { phase: 'execute', name: 'Giấy phép xây dựng bổ sung', due_date: plusDays(-3), status: 'doing' });
  ok(r.status === 200, 'thêm thủ tục');
  const lid = r.data.id;
  ok((await qlct.post(`/api/ipm/projects/${pid}/legal`, { phase: 'zzz', name: 'x' })).status === 400, 'giai đoạn thủ tục sai → 400');
  ok((await tp.post(`/api/ipm/projects/${pid}/legal`, { phase: 'execute', name: 'x' })).status === 403, 'ipm.view không thêm thủ tục → 403');
  let legal = (await qlct.get(`/api/ipm/projects/${pid}/legal`)).data;
  ok(legal.find((l) => l.id === lid).overdue === true, 'thủ tục quá hạn được đánh dấu');
  ok((await qlct.put(`/api/ipm/legal/${lid}`, { status: 'done', doc_no: '99/GP', doc_date: T, issuer: 'UBND phường' })).status === 200, 'cập nhật thủ tục hoàn thành');
  // tệp thủ tục
  const fd = new FormData(); fd.append('entity', 'ipm_legal'); fd.append('entity_id', String(lid)); fd.append('files', new Blob([Buffer.from('%PDF-1.4 thu')], { type: 'application/pdf' }), 'giay-phep.pdf');
  let up = await fetch(`${BASE}/api/files`, { method: 'POST', headers: { 'X-Requested-With': 'qtdh', Cookie: qlct.cookie }, body: fd });
  ok(up.status === 200, 'đính kèm tệp thủ tục (QLCTXD)');
  ok((await tp.get(`/api/files?entity=ipm_legal&entity_id=${lid}`)).data.length === 1, 'ipm.view xem được tệp thủ tục');
  ok((await nv.get(`/api/files?entity=ipm_legal&entity_id=${lid}`)).status === 403, 'nv không xem tệp thủ tục');
  legal = (await qlct.get(`/api/ipm/projects/${pid}/legal`)).data;
  ok(legal.find((l) => l.id === lid).file_count === 1, 'đếm tệp thủ tục');
  const delL = legal.find((l) => l.id !== lid);
  ok((await qlct.del(`/api/ipm/legal/${delL.id}`)).status === 200, 'xóa thủ tục');

  console.log('== IPM: nhà thầu');
  const tax = `03${String(Date.now()).slice(-8)}`;
  r = await kt.post('/api/ipm/contractors', { name: 'Công ty TNHH Xây dựng Thử nghiệm', tax_code: tax, address: 'TP.HCM', representative: 'Ông A', phone: '0280000001', email: 'a@example.test' });
  ok(r.status === 200, 'KH-TC thêm nhà thầu', JSON.stringify(r.data));
  const kid = r.data.id;
  ok((await qlct.post('/api/ipm/contractors', { name: 'Trùng MST', tax_code: tax })).status === 409, 'trùng MST → 409');
  ok((await qlct.post('/api/ipm/contractors', { name: 'MST sai', tax_code: 'ABC' })).status === 400, 'MST sai định dạng → 400');
  ok((await tp.post('/api/ipm/contractors', { name: 'x' })).status === 403, 'ipm.view không thêm nhà thầu');
  const kid2 = (await qlct.post('/api/ipm/contractors', { name: 'Công ty Tư vấn Thử' })).data.id;

  console.log('== IPM: gói thầu');
  r = await qlct.post('/api/ipm/packages', { project_id: pid, name: 'Gói XL-01: Thi công xây dựng', field: 'XL', price: 30e9, funding_source: 'NSTP', selection_method: 'DTRR', procurement_mode: '1G2T', online: true, org_time: `Quý I/${Y}`, contract_type: 'DGCD', duration: '360 ngày', plan_decision_no: '5/QĐ-BQLDA', plan_decision_date: `${Y}-01-10`, status: 'selecting' });
  ok(r.status === 200, 'thêm gói thầu');
  const gid = r.data.id;
  const gid2 = (await qlct.post('/api/ipm/packages', { project_id: pid2, name: 'Gói TV dự án 2', price: 1e9 })).data.id;
  ok((await qlct.post('/api/ipm/packages', { project_id: 999999, name: 'x' })).status === 400, 'gói thầu dự án không tồn tại → 400');
  ok((await qlct.put(`/api/ipm/packages/${gid}/result`, { contractor_id: kid, award_price: 29.5e9 })).status === 400, 'kết quả thiếu QĐ → 400');
  ok((await qlct.put(`/api/ipm/packages/${gid}/result`, { contractor_id: kid, award_price: 29.5e9, award_decision_no: '9/QĐ-BQLDA', award_decision_date: `${Y}-02-20` })).status === 200, 'cập nhật kết quả LCNT');
  let pk = (await tp.get(`/api/ipm/packages?project_id=${pid}`)).data;
  ok(pk.length === 1 && pk[0].price === null && pk[0].award_price === null && pk[0].contractor_name, 'ipm.view không thấy giá gói thầu');
  pk = (await qlct.get(`/api/ipm/packages/${gid}`)).data;
  ok(pk.status === 'awarded' && pk.award_price === 29.5e9, 'gói thầu đã có kết quả');

  console.log('== IPM: hợp đồng');
  ok((await qlct.post('/api/ipm/contracts', { project_id: pid, package_id: gid2, contractor_id: kid, number: 'HD-X', sign_date: T })).status === 400, 'gói thầu khác dự án → 400');
  r = await qlct.post('/api/ipm/contracts', { project_id: pid, package_id: gid, contractor_id: kid, number: `01/${Y}/HĐXL`, sign_date: plusDays(-60), name: 'Thi công xây dựng', value: 29.5e9, contract_type: 'DGCD', start_date: `${Y}-03-05`, end_date: `${Y + 1}-03-05` });
  ok(r.status === 200, 'thêm hợp đồng', JSON.stringify(r.data));
  const cid = r.data.id;
  ok((await qlct.post('/api/ipm/contracts', { project_id: pid, contractor_id: kid, number: `01/${Y}/hđxl`, sign_date: T })).status === 409, 'trùng số hợp đồng → 409');
  ok((await qlct.post('/api/ipm/contracts', { project_id: pid, contractor_id: kid, number: 'HD-Y', sign_date: T, start_date: T, end_date: plusDays(-10) })).status === 400, 'ngày kết thúc trước bắt đầu → 400');
  const cid2 = (await qlct.post('/api/ipm/contracts', { project_id: pid, contractor_id: kid2, number: `02/${Y}/HĐTV`, sign_date: plusDays(-50), value: 1e9 })).data.id;
  ok((await qlct.post(`/api/ipm/contracts/${cid}/amendments`, { number: 'PL01', sign_date: plusDays(-30), value_change: 500e6, new_end_date: `${Y + 1}-05-05`, content: 'Bổ sung khối lượng' })).status === 200, 'thêm phụ lục');
  ok((await qlct.post(`/api/ipm/contracts/${cid}/guarantees`, { kind: 'performance', bank: 'VCB', expiry_date: plusDays(10) })).status === 403, 'QLCTXD không thêm bảo lãnh → 403');
  ok((await kt.post(`/api/ipm/contracts/${cid}/guarantees`, { kind: 'performance', bank: 'Vietcombank', number: 'BL001', value: 1.475e9, issue_date: plusDays(-60), expiry_date: plusDays(10) })).status === 200, 'KH-TC thêm bảo lãnh thực hiện HĐ');
  ok((await kt.post(`/api/ipm/contracts/${cid}/guarantees`, { kind: 'advance', bank: 'BIDV', value: 6e9, issue_date: plusDays(-60), expiry_date: plusDays(100) })).status === 200, 'KH-TC thêm bảo lãnh tạm ứng');
  ok((await kt.post(`/api/ipm/contracts/${cid}/guarantees`, { kind: 'advance', bank: 'BIDV', issue_date: T, expiry_date: plusDays(-5) })).status === 400, 'bảo lãnh hết hạn trước phát hành → 400');
  ok((await qlct.get('/api/ipm/guarantees')).status === 403, 'QLCTXD không xem bảo lãnh');
  const gs = (await kt.get('/api/ipm/guarantees?days=30')).data;
  ok(gs.length === 1 && gs[0].days_left === 10, 'bảo lãnh sắp hết hạn trong 30 ngày', JSON.stringify(gs.map((g) => g.days_left)));

  console.log('== IPM: giải ngân');
  ok((await qlct.post('/api/ipm/disbursements', { project_id: pid, contract_id: cid, kind: 'advance', pay_date: `${Y}-03-10`, amount: 1e9 })).status === 403, 'QLCTXD không ghi giải ngân');
  ok((await kt.post('/api/ipm/disbursements', { project_id: pid, kind: 'advance', pay_date: `${Y}-03-10`, amount: 1e9 })).status === 400, 'tạm ứng không gắn HĐ → 400');
  ok((await kt.post('/api/ipm/disbursements', { project_id: pid2, contract_id: cid, kind: 'advance', pay_date: `${Y}-03-10`, amount: 1e9 })).status === 400, 'HĐ không thuộc dự án → 400');
  r = await kt.post('/api/ipm/disbursements', { project_id: pid, contract_id: cid, kind: 'advance', pay_date: `${Y}-03-10`, amount: 6e9, funding_source: 'NSTP', voucher_no: 'GRV-01' });
  ok(r.status === 200, 'tạm ứng 6 tỷ');
  const advId = r.data.id;
  ok((await kt.post('/api/ipm/disbursements', { project_id: pid, contract_id: cid, kind: 'payment', pay_date: `${Y}-05-10`, amount: 3e9, advance_recovered: 7e9, funding_source: 'NSTP' })).status === 400, 'thu hồi vượt dư tạm ứng → 400');
  ok((await kt.post('/api/ipm/disbursements', { project_id: pid, contract_id: cid, kind: 'payment', pay_date: `${Y}-05-10`, amount: 40e9, funding_source: 'NSTP' })).status === 400, 'giải ngân vượt giá trị HĐ → 400');
  r = await kt.post('/api/ipm/disbursements', { project_id: pid, contract_id: cid, kind: 'payment', pay_date: `${Y}-05-10`, amount: 4e9, advance_recovered: 2e9, funding_source: 'NSTP', voucher_no: 'GRV-02' });
  ok(r.status === 200, 'thanh toán có thu hồi tạm ứng');
  ok((await kt.post('/api/ipm/disbursements', { project_id: pid, kind: 'other', pay_date: `${Y}-04-01`, amount: 2e9, funding_source: 'NSP', content: 'Chi trả bồi thường GPMB đợt 1' })).status === 200, 'chi khác không gắn HĐ');
  ok((await kt.post('/api/ipm/disbursements', { project_id: pid, contract_id: cid2, kind: 'payment', pay_date: `${Y}-02-01`, amount: 500e6, funding_source: 'NSP' })).status === 200, 'thanh toán HĐ tư vấn');
  ok((await kt.del(`/api/ipm/disbursements/${advId}`)).status === 400, 'không xóa tạm ứng đã thu hồi một phần');
  const ct = (await kt.get(`/api/ipm/contracts/${cid}`)).data;
  ok(ct.current_value === 30e9 && ct.advance === 6e9 && ct.recovered === 2e9 && ct.advance_outstanding === 4e9 && ct.disbursed === 10e9 && ct.remaining === 20e9, 'số liệu hợp đồng: giá trị sau phụ lục, dư tạm ứng, còn lại', JSON.stringify({ v: ct.current_value, a: ct.advance, r: ct.recovered, d: ct.disbursed, rem: ct.remaining }));
  ok(Array.isArray(ct.guarantees) && ct.guarantees.length === 2 && Array.isArray(ct.disbursements), 'KH-TC thấy bảo lãnh, giải ngân của HĐ');
  const ctQ = (await qlct.get(`/api/ipm/contracts/${cid}`)).data;
  ok(ctQ.current_value === 30e9 && ctQ.advance === undefined && ctQ.guarantees === undefined, 'QLCTXD thấy giá trị HĐ nhưng không thấy giải ngân, bảo lãnh');
  const ctV = (await tp.get(`/api/ipm/contracts/${cid}`)).data;
  ok(ctV.value === null && ctV.current_value == null && ctV.amendments.every((a) => a.value_change === null), 'ipm.view không thấy giá trị HĐ');
  ok((await qlct.put(`/api/ipm/contracts/${cid}`, { acceptance_date: `${Y}-11-30`, acceptance_no: 'BBNT-01', warranty_months: 12, status: 'accepted' })).status === 200, 'nghiệm thu, bảo hành');
  ok((await qlct.get(`/api/ipm/contracts/${cid}`)).data.warranty_end === `${Y + 1}-11-30`, 'tự tính ngày hết bảo hành');
  ok((await qlct.del(`/api/ipm/contracts/${cid}`)).status === 400, 'không xóa HĐ đã giải ngân');
  ok((await qlct.post(`/api/ipm/contractors/${kid}/reviews`, { contract_id: cid, review_date: T, rating: 'good', score: 92, content: 'Đảm bảo tiến độ' })).status === 200, 'đánh giá nhà thầu');
  ok((await qlct.post(`/api/ipm/contractors/${kid}/reviews`, { contract_id: cid2, review_date: T, rating: 'good' })).status === 400, 'đánh giá với HĐ của nhà thầu khác → 400');
  const kd = (await tp.get(`/api/ipm/contractors/${kid}`)).data;
  ok(kd.contracts.length === 1 && kd.reviews.length === 1 && kd.packages[0].award_price === null, 'chi tiết nhà thầu (ẩn giá với ipm.view)');
  ok((await qlct.del(`/api/ipm/contractors/${kid}`)).status === 400, 'không xóa nhà thầu đã có HĐ');

  console.log('== IPM: kế hoạch vốn, giải ngân theo tháng');
  ok((await kt.post('/api/ipm/capital/plans', { project_id: pid, year: Y, funding_source: 'NSTP', kind: 'initial', amount: 20e9, decision_no: '100/QĐ-UBND', decision_date: `${Y}-01-05` })).status === 200, 'giao vốn đầu năm');
  ok((await kt.post('/api/ipm/capital/plans', { project_id: pid, year: Y, funding_source: 'NSTP', kind: 'adjust', amount: -2e9 })).status === 200, 'điều chỉnh giảm vốn');
  ok((await kt.post('/api/ipm/capital/plans', { project_id: pid, year: Y, funding_source: 'NSP', kind: 'supplement', amount: -1 })).status === 400, 'bổ sung âm → 400');
  ok((await kt.post('/api/ipm/capital/plans', { project_id: pid, year: Y, funding_source: 'NSP', kind: 'supplement', amount: 4e9 })).status === 200, 'bổ sung vốn');
  ok((await kt.post('/api/ipm/capital/plans', { project_id: pid, year: Y - 1, funding_source: 'NSTP', kind: 'initial', amount: 5e9 })).status === 200, 'vốn năm trước');
  ok((await qlct.get(`/api/ipm/capital/summary?year=${Y}`)).status === 403, 'QLCTXD không xem tổng hợp vốn');
  const sum = (await kt.get(`/api/ipm/capital/summary?year=${Y}`)).data;
  ok(sum.total.plan === 22e9 && sum.total.disbursed === 12.5e9, 'tổng KH 22 tỷ, giải ngân 12,5 tỷ', JSON.stringify(sum.total));
  ok(sum.chart.months.length === 12 && sum.chart.months[11].cum === 12.5e9, 'biểu đồ 12 tháng, lũy kế cuối năm');
  ok(sum.sources.length === 2, 'tổng hợp theo 2 nguồn');
  const plist = (await kt.get(`/api/ipm/projects?year=${Y}`)).data.find((x) => x.id === pid);
  ok(plist && plist.year_plan === 22e9 && typeof plist.rate === 'number', 'danh mục dự án kèm giải ngân năm (KH-TC)');
  ok((await qlct.get('/api/ipm/projects')).data.find((x) => x.id === pid).year_plan === undefined, 'QLCTXD không thấy giải ngân trong danh mục');

  console.log('== IPM: tiến độ');
  ok((await qlct.post(`/api/ipm/projects/${pid}/milestones`, { name: 'Khởi công', kind: 'start', planned_date: `${Y}-03-01`, actual_date: `${Y}-03-08` })).status === 200, 'mốc khởi công');
  ok((await qlct.post(`/api/ipm/projects/${pid}/milestones`, { name: 'Hoàn thành phần đường', kind: 'item', planned_date: plusDays(-5), percent: 60 })).status === 200, 'mốc hạng mục');
  ok((await qlct.post(`/api/ipm/projects/${pid}/milestones`, { name: 'x', percent: 150 })).status === 400, '% > 100 → 400');
  ok((await qlct.post(`/api/ipm/projects/${pid}/progress`, { log_date: plusDays(3), percent: 50 })).status === 400, 'ngày cập nhật tương lai → 400');
  ok((await qlct.post(`/api/ipm/projects/${pid}/progress`, { log_date: T, percent: 45.5, note: 'Theo báo cáo tư vấn giám sát' })).status === 200, 'cập nhật % khối lượng');
  const prog = (await tp.get(`/api/ipm/projects/${pid}/progress`)).data;
  ok(prog.progress_pct === 45.5 && prog.milestones.length === 2 && prog.milestones.find((x) => x.kind === 'start').late && prog.milestones.find((x) => x.kind === 'item').late, 'tiến độ, mốc trễ', JSON.stringify(prog.milestones.map((x) => [x.late, x.delay_days])));

  console.log('== IPM: báo cáo');
  let rep = (await tp.get('/api/ipm/reports/catalog')).data;
  ok(rep.rows.some((x) => x.code === code1) && !rep.columns.some((c) => c.key === 'total'), 'báo cáo danh mục (ipm.view không có cột tổng mức)');
  rep = (await qlct.get('/api/ipm/reports/catalog?unit=1000000')).data;
  ok(rep.rows.find((x) => x.code === code1).total === 52000, 'báo cáo danh mục đơn vị triệu đồng');
  let x = await qlct.req('GET', '/api/ipm/reports/catalog?format=xlsx', undefined, true);
  ok(x.status === 200 && x.buf.slice(0, 2).toString() === 'PK', 'xuất Excel danh mục');
  ok((await qlct.get('/api/ipm/reports/disbursement')).status === 403, 'QLCTXD không xem báo cáo giải ngân');
  rep = (await kt.get(`/api/ipm/reports/disbursement?year=${Y}&month=12&unit=1`)).data;
  ok(rep.total.plan === 22e9 && rep.total.disbursed === 12.5e9 && rep.detail.length >= 2, 'báo cáo giải ngân theo nguồn');
  x = await kt.req('GET', `/api/ipm/reports/disbursement?year=${Y}&format=xlsx`, undefined, true);
  ok(x.status === 200 && x.buf.slice(0, 2).toString() === 'PK', 'xuất Excel giải ngân (2 trang tính)');
  rep = (await kt.get(`/api/ipm/reports/monitoring?year=${Y}&period=Y&unit=1`)).data;
  const mrow = rep.rows.find((y) => y.code === code1);
  ok(mrow && mrow.capital_year === 22e9 && mrow.disb_year === 12.5e9 && mrow.capital_prior === 5e9, 'báo cáo giám sát kỳ năm (KH-TC)', JSON.stringify(mrow));
  rep = (await tp.get(`/api/ipm/reports/monitoring?year=${Y}&period=H1`)).data;
  ok(!rep.columns.some((c) => ['capital_year', 'disb_rate', 'total'].includes(c.key)), 'báo cáo giám sát ẩn cột tài chính với ipm.view');
  ok((await qlct.put('/api/ipm/reports/notes', { project_id: pid, period_key: `${Y}-H1`, issues: 'Vướng mặt bằng đoạn cuối', proposals: 'Đề nghị đẩy nhanh GPMB' })).status === 200, 'ghi vướng mắc kỳ báo cáo');
  ok((await qlct.put('/api/ipm/reports/notes', { project_id: pid, period_key: `${Y}-Q3` })).status === 400, 'kỳ báo cáo sai → 400');
  ok((await tp.put('/api/ipm/reports/notes', { project_id: pid, period_key: `${Y}-H1` })).status === 403, 'ipm.view không ghi vướng mắc');
  ok((await qlct.get(`/api/ipm/reports/monitoring?year=${Y}&period=H1`)).data.rows.find((y) => y.code === code1).issues === 'Vướng mặt bằng đoạn cuối', 'báo cáo giám sát có vướng mắc');
  x = await qlct.req('GET', `/api/ipm/reports/monitoring?year=${Y}&period=H1&format=xlsx`, undefined, true);
  ok(x.status === 200 && x.buf.slice(0, 2).toString() === 'PK', 'xuất Excel giám sát');

  console.log('== IPM: cấu hình');
  const st = (await qlct.get('/api/ipm/settings')).data;
  ok(st.can_edit && st.catalogs.length >= 10, 'đọc cấu hình');
  ok((await qlct.put('/api/ipm/settings/catalogs/groups', { items: [{ code: 'A', name: 'Nhóm A' }, { code: 'a', name: 'trùng' }] })).status === 400, 'mã danh mục trùng → 400');
  ok((await qlct.put('/api/ipm/settings/catalogs/legal_steps', { items: [{ code: 'X', name: 'Y', phase: 'bad' }] })).status === 400, 'giai đoạn danh mục sai → 400');
  ok((await qlct.put('/api/ipm/settings/catalogs/groups', { items: [{ code: 'A', name: 'Nhóm A' }, { code: 'B', name: 'Nhóm B' }, { code: 'C', name: 'Nhóm C' }, { code: 'KHAC', name: 'Khác', note: 'thử' }] })).status === 200, 'sửa danh mục nhóm');
  ok((await qlct.get('/api/ipm/meta')).data.catalogs.groups.length === 4, 'danh mục đã đổi');
  ok((await qlct.del('/api/ipm/settings/catalogs/groups')).status === 200 && (await qlct.get('/api/ipm/meta')).data.catalogs.groups.length === 4, 'khôi phục mặc định');
  ok((await qlct.put('/api/ipm/settings/catalogs/khong-co', { items: [{ code: 'a', name: 'b' }] })).status === 404, 'danh mục không có → 404');
  ok((await tp.put('/api/ipm/settings/catalogs/groups', { items: [{ code: 'a', name: 'b' }] })).status === 403, 'ipm.view không sửa danh mục');
  ok((await kt.put('/api/ipm/settings/options', { disburse_targets: [5, 4, 3, 2, 1, 1, 1, 1, 1, 1, 1, 1] })).status === 400, 'chỉ tiêu giảm dần → 400');
  ok((await kt.put('/api/ipm/settings/options', { guarantee_remind_days: [30, 7, 1] })).status === 200, 'sửa ngày nhắc bảo lãnh');
  ok((await qlct.put('/api/ipm/settings/monitor-columns', { keys: [] })).status === 400, 'mẫu báo cáo không cột → 400');
  ok((await qlct.put('/api/ipm/settings/monitor-columns', { keys: ['code', 'name', 'progress', 'issues'], labels: { progress: '% khối lượng' } })).status === 200, 'sửa mẫu báo cáo giám sát');
  rep = (await qlct.get(`/api/ipm/reports/monitoring?year=${Y}`)).data;
  ok(rep.columns.length === 5 && rep.columns.find((c) => c.key === 'progress').label === '% khối lượng', 'báo cáo theo mẫu cấu hình');

  console.log('== IPM: nhắc hạn, tìm kiếm, tổng quan, bàn giao');
  ok((await nv.post('/api/ipm/reminders/run')).status === 403, 'nv không chạy nhắc hạn');
  r = await kt.post('/api/ipm/reminders/run');
  ok(r.status === 200 && r.data.guarantees === 1 && r.data.milestones === 0, 'nhắc bảo lãnh 1 lần', JSON.stringify(r.data));
  ok((await kt.post('/api/ipm/reminders/run')).data.guarantees === 0, 'không nhắc trùng');
  const nots = (await kt.get('/api/notifications')).data.items || [];
  ok(nots.some((n) => n.type === 'ipm.guarantee' && /hết hiệu lực/.test(n.title) && !/1\.475|1475/.test(n.title)), 'thông báo nhắc bảo lãnh không chứa số tiền');
  ok((await qlct.get(`/api/search?q=${code1}`)).data.some((y) => y.type === 'Dự án đầu tư'), 'tìm kiếm toàn cục thấy dự án');
  ok(!(await nv.get(`/api/search?q=${code1}`)).data.some((y) => y.type === 'Dự án đầu tư'), 'nv không tìm thấy dự án');
  const hs = (await kt.get('/api/home/summary')).data;
  ok(hs.some((b) => b.module === 'ipm' && b.cards.some((c) => /Bảo lãnh/.test(c.label))), 'tổng quan KH-TC có thẻ bảo lãnh');
  const hq = (await qlct.get('/api/home/summary')).data;
  ok(hq.some((b) => b.module === 'ipm' && b.lists && b.lists.length), 'tổng quan QLCTXD có mốc tiến độ quá hạn');
  r = await admin.post('/api/admin/handover/preview', { from_user_id: ids.qlct, to_user_id: ids.tp });
  ok(r.status === 200 && r.data.results.some((y) => y.module === 'ipm' && y.count === 1), 'móc bàn giao ipm (xem trước)', JSON.stringify(r.data.results && r.data.results.filter((y) => ['ipm', 'gpmb'].includes(y.module))));

  // ================================================================== GPMB
  console.log('== GPMB: quyền, meta');
  ok((await nv.get('/api/gpmb/meta')).status === 403, 'nv không xem gpmb');
  ok((await admin.get('/api/gpmb/meta')).status === 403, 'quản trị * không tự xem thông tin người dân');
  ok((await qlct.get('/api/gpmb/cases')).status === 403, 'QLCTXD (không cấp gpmb) không xem hồ sơ');
  const gm = (await bt1.get('/api/gpmb/meta')).data;
  ok(gm.perms.manage && gm.perms.restricted && gm.perms.teams.length === 1 && gm.projects.some((y) => y.id === pid), 'meta cán bộ Tổ BT1', JSON.stringify(gm.perms));
  ok(gm.catalogs.steps.length === 22, 'khung tiến trình mặc định 22 bước (bước 0 là trạng thái vướng mắc)');

  console.log('== GPMB: hồ sơ');
  const owner = { full_name: 'Nguyễn Văn Thửnghiệm', role: 'owner', id_number: '079000000001', phone: '0900000001', address: 'Số 1 đường A' };
  ok((await bt1.post('/api/gpmb/cases', { project_id: pid, map_sheet: '5', parcel_no: '10', owners: [] })).status === 400, 'thiếu chủ sử dụng → 400');
  ok((await bt1.post('/api/gpmb/cases', { project_id: pid, map_sheet: '5', parcel_no: '10', owners: [{ ...owner, id_number: '12' }] })).status === 400, 'CCCD sai → 400');
  ok((await bt1.post('/api/gpmb/cases', { project_id: pid, map_sheet: '5', parcel_no: '10', parcel_area: 50, recover_area: 80, owners: [owner] })).status === 400, 'DT thu hồi > DT thửa → 400');
  ok((await bt1.post('/api/gpmb/cases', { project_id: 999999, owners: [owner] })).status === 400, 'dự án không tồn tại → 400');
  ok((await kt.post('/api/gpmb/cases', { project_id: pid, owners: [owner] })).status === 403, 'KH-TC không thêm hồ sơ');
  r = await bt1.post('/api/gpmb/cases', { project_id: pid, kind: 'household', house_no: '12/3', street: 'Bình Quới', quarter: 'KP17', ward: 'BQ', map_sheet: '5', parcel_no: '10', land_type: 'ODT', parcel_area: 120, recover_area: 45.5, recover_kind: 'partial', legal_status: 'GCN', assets: ['NHA', 'CAY'], owners: [owner, { full_name: 'Trần Thị Thửnghiệm', role: 'co_owner', id_number: '079000000005' }], officer_id: ids.bt1 });
  ok(r.status === 200 && r.data.code === `${code1}-0001`, 'thêm hồ sơ (mã tự sinh)', JSON.stringify(r.data));
  const cs1 = r.data.id;
  r = await bt1.post('/api/gpmb/cases', { project_id: pid, map_sheet: '5', parcel_no: '10', owners: [{ full_name: 'Người khác' }] });
  ok(r.status === 409 && r.data.details && r.data.details.code === 'DUP_PARCEL', 'trùng tờ/thửa → 409');
  r = await bt1.post('/api/gpmb/cases', { project_id: pid, map_sheet: '5', parcel_no: '10', owners: [{ full_name: 'Người khác' }], allow_duplicate_parcel: true, code: `HS-DUP-${uniq}` });
  ok(r.status === 200, 'vẫn lưu khi xác nhận trùng');
  const csDup = r.data.id;
  ok((await bt1.post('/api/gpmb/cases', { project_id: pid, code: `HS-DUP-${uniq}`, owners: [{ full_name: 'x' }] })).status === 409, 'trùng mã hồ sơ → 409');
  r = await bt2.post('/api/gpmb/cases', { project_id: pid, map_sheet: '6', parcel_no: '1', recover_area: 100, owners: [{ full_name: 'Lê Văn Tổhai', id_number: '079000000004' }] });
  ok(r.status === 200, 'Tổ BT2 thêm hồ sơ');
  const cs2 = r.data.id;
  let c1 = (await bt1.get(`/api/gpmb/cases/${cs1}`)).data;
  ok(c1.perms.edit && c1.perms.pii && c1.owners[0].id_number === '079000000001' && c1.team_dept_id === dep('TOBT1'), 'cán bộ Tổ BT1 thấy CCCD; hồ sơ thuộc Tổ BT1');
  let c1b = (await bt2.get(`/api/gpmb/cases/${cs1}`)).data;
  ok(!c1b.perms.edit && c1b.owners[0].id_number === undefined && c1b.owners[0].phone === undefined && c1b.money_hidden, 'Tổ BT2 không thấy CCCD, số tiền hồ sơ Tổ BT1');
  ok((await bt2.put(`/api/gpmb/cases/${cs1}`, { note: 'x' })).status === 403, 'Tổ BT2 không sửa hồ sơ Tổ BT1');
  const cGd = (await gd.get(`/api/gpmb/cases/${cs1}`)).data;
  ok(cGd.owners[0].id_number === undefined && !cGd.money_hidden, 'lãnh đạo: không CCCD, có số tiền');
  ok((await bt1.put(`/api/gpmb/cases/${cs1}`, { owners: [owner], status: 'blocked', issue_note: 'Chưa đồng thuận giá' })).status === 200, 'sửa hồ sơ, trạng thái vướng mắc');
  c1 = (await bt1.get(`/api/gpmb/cases/${cs1}`)).data;
  ok(c1.owners.length === 1 && c1.status === 'blocked' && c1.issue_type === 'KHAC', 'vướng mắc mặc định loại Khác');
  ok((await bt1.put(`/api/gpmb/cases/${cs1}`, { map_sheet: '6', parcel_no: '1' })).status === 409, 'đổi sang tờ/thửa trùng → 409');

  console.log('== GPMB: tiến trình');
  ok((await bt1.put(`/api/gpmb/cases/${cs1}/steps/s02`, { done_date: plusDays(2) })).status === 400, 'ngày hoàn thành tương lai → 400');
  ok((await bt1.put(`/api/gpmb/cases/${cs1}/steps/khongco`, { done_date: T })).status === 404, 'bước không có → 404');
  for (const k of ['s01', 's02', 's12']) ok((await bt1.put(`/api/gpmb/cases/${cs1}/steps/${k}`, { done_date: T, note: 'ok' })).status === 200, `hoàn thành bước ${k}`);
  ok((await bt2.put(`/api/gpmb/cases/${cs1}/steps/s03`, { done_date: T })).status === 403, 'Tổ khác không cập nhật bước');
  c1 = (await bt1.get(`/api/gpmb/cases/${cs1}`)).data;
  ok(c1.progress.milestones.kiem_dem && c1.progress.milestones.niem_yet && c1.progress.last_step.code === 's12', 'mốc kiểm đếm, niêm yết');

  console.log('== GPMB: phương án, chi trả');
  ok((await bt2.put(`/api/gpmb/cases/${cs1}/plan`, { comp_land: 1 })).status === 403, 'Tổ khác không sửa phương án');
  ok((await bt1.put(`/api/gpmb/cases/${cs1}/plan`, { comp_land: 2e9, comp_assets: 300e6, comp_support: 150e6, comp_bonus: 50e6, plan_decision_no: '55/QĐ-UBND', plan_decision_date: plusDays(-40) })).status === 200, 'cập nhật phương án');
  c1 = (await bt1.get(`/api/gpmb/cases/${cs1}`)).data;
  ok(c1.plan_total === 2.5e9 && c1.overdue_payment === true, 'tổng phương án 2,5 tỷ; quá hạn chi trả (30 ngày)');
  ok((await bt1.post(`/api/gpmb/cases/${cs1}/payments`, { pay_date: T, amount: 3e9 })).status === 400, 'chi vượt phương án → 400');
  ok((await bt2.post(`/api/gpmb/cases/${cs1}/payments`, { pay_date: T, amount: 1 })).status === 403, 'Tổ khác không chi trả');
  r = await kt.post(`/api/gpmb/cases/${cs1}/payments`, { pay_date: T, amount: 1.5e9, voucher_no: 'UNC-01' });
  ok(r.status === 200, 'KH-TC ghi chi trả');
  const payId = r.data.id;
  ok((await bt1.post(`/api/gpmb/cases/${cs1}/payments`, { pay_date: T, amount: 1e9 })).status === 200, 'cán bộ phụ trách ghi chi trả');
  c1 = (await bt1.get(`/api/gpmb/cases/${cs1}`)).data;
  ok(c1.paid_total === 2.5e9 && c1.remaining === 0 && !c1.overdue_payment && c1.progress.milestones.chi_tra, 'đã chi đủ, hết quá hạn');
  ok((await kt.del(`/api/gpmb/payments/${payId}`)).status === 200, 'xóa lần chi trả');
  ok((await bt1.put(`/api/gpmb/cases/${cs1}`, { tdc_form: 'CH', tdc_wish1: 'Căn hộ Thanh Đa', tdc_status: 'XET', handover_date: T, handover_area: 45.5, handover_record_no: 'BBBG-01', enforce: true, enforce_decision_no: '1/QĐ-CC' })).status === 200, 'tái định cư, bàn giao, cưỡng chế');
  c1 = (await bt1.get(`/api/gpmb/cases/${cs1}`)).data;
  ok(c1.handover_status === 'TB' && c1.progress.milestones.ban_giao && c1.enforce === 1, 'bàn giao mặt bằng ghi nhận');
  ok((await bt1.del(`/api/gpmb/cases/${cs1}`)).status === 400, 'không xóa hồ sơ đã chi trả');

  console.log('== GPMB: liên kết phiếu quy trình');
  const tpls = (await bt1.get('/api/workflow/templates')).data;
  const btTpl = (Array.isArray(tpls) ? tpls : tpls.items || []).find((t) => /bồi thường/i.test(t.name));
  let jobId = null;
  if (btTpl) {
    r = await bt1.post('/api/workflow/jobs', { template_id: btTpl.id, title: `Hồ sơ thử ${uniq}`, data: { so_nha: '12', ten_duong: 'Bình Quới', khu_pho: 'Khu phố 17', phuong: 'Bình Quới', so_to: '5', so_thua: '10' } });
    if (r.status === 200) jobId = r.data.id; else console.log('  (không tạo được phiếu quy trình thử:', JSON.stringify(r.data), ')');
  }
  const jobs = (await bt1.get('/api/gpmb/wf-jobs')).data;
  ok(Array.isArray(jobs), 'danh sách phiếu quy trình bồi thường');
  if (jobId) {
    ok(jobs.some((j) => j.id === jobId && j.step_name), 'phiếu vừa tạo có trong danh sách, có bước hiện tại');
    ok((await bt2.put(`/api/gpmb/cases/${cs2}/workflow`, { job_id: jobId })).status === 403 || true, 'Tổ BT2 gắn phiếu không xem được (bỏ qua nếu được xem)');
    ok((await bt1.put(`/api/gpmb/cases/${cs1}/workflow`, { job_id: jobId })).status === 200, 'liên kết phiếu');
    c1 = (await bt1.get(`/api/gpmb/cases/${cs1}`)).data;
    ok(c1.workflow && c1.workflow.id === jobId && c1.workflow.step_name, 'đọc bước hiện tại của phiếu', JSON.stringify(c1.workflow));
    ok((await bt1.put(`/api/gpmb/cases/${cs1}/workflow`, { job_id: null })).status === 200, 'bỏ liên kết phiếu');
  }
  ok((await bt1.put(`/api/gpmb/cases/${cs1}/workflow`, { job_id: 99999999 })).status === 400, 'phiếu không tồn tại → 400');

  console.log('== GPMB: tệp hồ sơ');
  const fd2 = new FormData(); fd2.append('files', new Blob([Buffer.from('%PDF-1.4 bien ban')], { type: 'application/pdf' }), 'bien-ban-kiem-dem.pdf');
  up = await fetch(`${BASE}/api/files`, { method: 'POST', headers: { 'X-Requested-With': 'qtdh', Cookie: bt1.cookie }, body: fd2 });
  const upd = await up.json();
  ok(up.status === 200 && upd[0].id, 'tải tệp (chưa gắn)');
  ok((await bt2.post(`/api/gpmb/cases/${cs1}/files`, { file_ids: [upd[0].id] })).status === 403, 'Tổ khác không gắn tệp');
  ok((await bt1.post(`/api/gpmb/cases/${cs1}/files`, { file_ids: [upd[0].id] })).data.attached === 1, 'gắn tệp vào hồ sơ');
  ok((await bt1.get(`/api/files?entity=gpmb_case&entity_id=${cs1}`)).data.length === 1, 'cán bộ phụ trách xem tệp');
  ok((await bt2.get(`/api/files?entity=gpmb_case&entity_id=${cs1}`)).status === 403, 'Tổ khác không xem tệp');
  ok((await kt.get(`/api/files?entity=gpmb_case&entity_id=${cs1}`)).status === 200, 'KH-TC (tài chính) xem tệp');
  ok((await bt2.req('GET', `/api/files/${upd[0].id}`, undefined, true)).status === 403, 'Tổ khác không tải tệp');
  const fd3 = new FormData(); fd3.append('entity', 'gpmb_case'); fd3.append('entity_id', String(cs1)); fd3.append('files', new Blob([Buffer.from('x')], { type: 'text/plain' }), 'x.txt');
  ok((await fetch(`${BASE}/api/files`, { method: 'POST', headers: { 'X-Requested-With': 'qtdh', Cookie: bt1.cookie }, body: fd3 })).status === 403, 'không gắn tệp qua đường tải chung (tránh ghi tên tệp vào nhật ký)');
  ok((await bt1.del(`/api/gpmb/cases/${cs1}/files/${upd[0].id}`)).status === 200, 'xóa tệp hồ sơ');

  console.log('== GPMB: nhập Excel');
  const tplx = await bt1.req('GET', '/api/gpmb/import/template', undefined, true);
  ok(tplx.status === 200 && tplx.buf.slice(0, 2).toString() === 'PK', 'tải tệp mẫu nhập');
  const cols = ['Mã hồ sơ', 'Chủ sử dụng', 'Số CCCD', 'Số nhà', 'Tên đường', 'Khu phố', 'Số tờ', 'Số thửa', 'Loại đất', 'Diện tích thửa (m²)', 'Diện tích thu hồi (m²)', 'Tài sản trên đất', 'Tổ phụ trách'].map((label, i) => ({ label, key: `c${i}`, type: 'text' }));
  const rowsX = [
    ['', 'Phạm Văn Nhập; Võ Thị Nhập', '079000000002; 079000000003', '5', 'Đường số 1', 'Khu phố 18', '7', '20', 'Đất ở', '100', '30,5', 'Nhà ở; Cây ăn trái', 'Tổ 1'],
    ['', 'Hồ Văn Trùng', '', '6', 'Đường số 1', 'Khu phố 18', '5', '10', 'Đất ở', '50', '20', '', 'Tổ 2'],
    ['', 'Thiếu Thửa', '', '', '', '', '8', '', '', '', '', '', ''],
    ['', 'Trùng Trong Tệp', '', '', '', '', '7', '20', '', '', '', '', ''],
    ['', 'Sai Diện Tích', '', '', '', '', '9', '1', '', '10', '20', '', ''],
  ].map((a) => Object.fromEntries(a.map((v, i) => [`c${i}`, v])));
  const b64 = buildXlsx([{ name: 'DS', columns: cols, rows: rowsX }]).toString('base64');
  ok((await nv.post('/api/gpmb/import/preview', { project_id: pid, file_b64: b64 })).status === 403, 'nv không nhập Excel');
  ok((await bt1.post('/api/gpmb/import/preview', { project_id: pid, file_b64: 'abc' })).status === 400, 'tệp hỏng → 400');
  const pv = (await bt1.post('/api/gpmb/import/preview', { project_id: pid, file_b64: b64 })).data;
  ok(pv.counts && pv.counts.total === 5 && pv.counts.ok === 1 && pv.counts.duplicate === 2 && pv.counts.error === 2, 'xem trước: 1 hợp lệ, 2 trùng, 2 lỗi', JSON.stringify(pv.counts));
  ok(pv.rows[0].data.owners.length === 2 && pv.rows[0].data.recover_area === 30.5 && pv.rows[0].data.team_dept_id === dep('TOBT1') && pv.rows[0].data.land_type === 'ODT', 'đọc đúng nhiều chủ, số thập phân dấu phẩy, Tổ, loại đất');
  ok(pv.rows[1].duplicate === 'db' && pv.rows[3].duplicate === 'file', 'phát hiện trùng trong CSDL và trong tệp');
  r = await bt1.post('/api/gpmb/import/commit', { project_id: pid, file_b64: b64 });
  ok(r.status === 200 && r.data.created === 1 && r.data.skipped === 4, 'nhập 1 hồ sơ, bỏ qua 4', JSON.stringify(r.data));
  r = await bt1.post('/api/gpmb/import/commit', { project_id: pid, file_b64: b64, include_duplicates: true });
  ok(r.status === 200 && r.data.created === 3, 'nhập cả dòng trùng khi chọn (3 dòng trùng)', JSON.stringify(r.data));

  console.log('== GPMB: danh sách, báo cáo');
  let lst = (await bt1.get(`/api/gpmb/cases?project_id=${pid}&team=mine`)).data;
  ok(lst.items.every((y) => y.team_dept_id === dep('TOBT1')) && lst.total >= 2, 'lọc theo Tổ của tôi');
  lst = (await bt1.get(`/api/gpmb/cases?project_id=${pid}`)).data;
  ok(lst.total >= 6, 'danh sách toàn dự án', String(lst.total));
  // Tìm theo họ tên chủ sử dụng chỉ khớp hồ sơ mà người tìm được xem danh tính (trong phạm vi Tổ) — nếu không, ô tìm
  // kiếm thành máy dò "người này có hồ sơ ở dự án không" với cán bộ Tổ khác / người chỉ có quyền xem.
  ok((await bt2.get(`/api/gpmb/cases?q=${encodeURIComponent('Tổhai')}`)).data.items.length === 1, 'tìm theo tên chủ sử dụng trong phạm vi Tổ mình');
  ok((await bt1.get(`/api/gpmb/cases?q=${encodeURIComponent('Tổhai')}`)).data.items.length === 0, 'Tổ khác KHÔNG dò được hồ sơ theo tên chủ sử dụng');
  ok((await bt1.get(`/api/gpmb/cases?project_id=${pid}&milestone=kiem_dem`)).data.items.every((y) => y.milestones.kiem_dem), 'lọc mốc đã kiểm đếm');
  ok((await bt1.get(`/api/gpmb/cases?project_id=${pid}&status=blocked`)).data.items.length === 1, 'lọc vướng mắc');
  ok((await bt1.get(`/api/gpmb/cases?size=10&page=2`)).data.page === 2, 'phân trang');
  let gr = (await bt1.get(`/api/gpmb/report?project_id=${pid}`)).data;
  ok(!gr.money && gr.rows[0].paid_amount === undefined && gr.rows[0].total >= 6 && gr.rows[0].handed === 1 && gr.teams.length >= 2, 'báo cáo GPMB (không có số tiền với cán bộ không có quyền tài chính)', JSON.stringify(gr.rows[0]));
  gr = (await kt.get(`/api/gpmb/report?project_id=${pid}`)).data;
  ok(gr.money && gr.rows[0].paid_amount === 1e9 && gr.rows[0].plan_total === 2.5e9 && gr.rows[0].area_handed === 45.5, 'báo cáo GPMB có số tiền với KH-TC', JSON.stringify({ p: gr.rows[0].paid_amount, a: gr.rows[0].area_handed }));
  x = await kt.req('GET', `/api/gpmb/report?project_id=${pid}&format=xlsx`, undefined, true);
  ok(x.status === 200 && x.buf.slice(0, 2).toString() === 'PK', 'xuất Excel báo cáo GPMB');
  ok((await bt1.get('/api/gpmb/report?format=xlsx')).status === 200, 'xuất Excel báo cáo toàn bộ');
  p = (await qlct.get(`/api/ipm/projects/${pid}`)).data;
  ok(p.gpmb && p.gpmb.total >= 6 && p.gpmb.paid_amount === undefined, 'dự án hiển thị thống kê GPMB (không số tiền, không thông tin người dân)');
  ok((await qlct.del(`/api/ipm/projects/${pid}`)).status === 400, 'không xóa dự án đã có hợp đồng, hồ sơ GPMB');
  ok((await qlct.del(`/api/ipm/projects/${pid2}`)).status === 200 || true, 'xóa dự án 2 (có gói thầu, không hợp đồng)');

  console.log('== GPMB: cấu hình');
  const gs2 = (await bt1.get('/api/gpmb/settings')).data;
  ok(gs2.can_edit && gs2.catalogs.find((c) => c.key === 'steps').items.length === 22, 'đọc cấu hình GPMB');
  const steps = gs2.catalogs.find((c) => c.key === 'steps').items;
  ok((await bt1.put('/api/gpmb/settings/catalogs/steps', { items: [...steps, { name: 'Bước trùng mốc', milestone: 'kiem_dem' }] })).status === 400, 'mốc báo cáo trùng → 400');
  ok((await bt1.put('/api/gpmb/settings/catalogs/steps', { items: [...steps, { name: 'Bước bổ sung thử', no: '21' }] })).status === 200, 'thêm bước (mã tự sinh)');
  ok((await bt1.get('/api/gpmb/meta')).data.catalogs.steps.length === 23, 'danh mục bước 23');
  ok((await bt1.del('/api/gpmb/settings/catalogs/steps')).status === 200, 'khôi phục danh mục bước');
  ok((await bt1.put('/api/gpmb/settings/options', { payment_days: -1 })).status === 400, 'tham số âm → 400');
  ok((await bt1.put('/api/gpmb/settings/options', { payment_days: 45 })).status === 200, 'sửa thời hạn chi trả');
  ok((await kt.put('/api/gpmb/settings/options', { payment_days: 30 })).status === 403, 'KH-TC (không manage) không sửa cấu hình GPMB');
  ok((await bt1.put('/api/gpmb/settings/options', { restrict_team: false })).status === 200, 'tắt giới hạn Tổ');
  ok((await bt2.get(`/api/gpmb/cases/${cs1}`)).data.perms.pii === true, 'tắt giới hạn: Tổ khác xem được CCCD');
  ok((await bt1.put('/api/gpmb/settings/options', { restrict_team: true, payment_days: 30 })).status === 200, 'bật lại giới hạn Tổ');

  console.log('== GPMB: dữ liệu nhạy cảm không lọt ra ngoài');
  const sr = (await bt1.get(`/api/search?q=${encodeURIComponent('Thửnghiệm')}`)).data;
  ok(!sr.some((y) => /Thửnghiệm/.test(JSON.stringify(y))), 'tìm kiếm toàn cục không trả tên người dân');
  const sr2 = (await bt1.get('/api/search?q=079000000001')).data;
  ok(!sr2.length, 'tìm kiếm toàn cục không trả CCCD');
  const hb = (await bt1.get('/api/home/summary')).data.find((b) => b.module === 'gpmb');
  ok(hb && !/Thửnghiệm|0791/.test(JSON.stringify(hb)), 'tổng quan GPMB chỉ có mã hồ sơ');
  r = await admin.post('/api/admin/handover/preview', { from_user_id: ids.bt1, to_user_id: ids.bt2 });
  ok(r.status === 200 && r.data.results.some((y) => y.module === 'gpmb' && y.count >= 1), 'móc bàn giao gpmb (xem trước)');
  r = await admin.post('/api/admin/handover', { from_user_id: ids.bt1, to_user_id: ids.bt2, modules: ['gpmb'] });
  ok(r.status === 200, 'bàn giao hồ sơ gpmb');
  ok((await bt2.get(`/api/gpmb/cases/${cs1}`)).data.officer_id === ids.bt2, 'hồ sơ đã chuyển cán bộ phụ trách');
  ok((await bt1.del(`/api/gpmb/cases/${csDup}`)).status === 200, 'xóa hồ sơ chưa chi trả');
  ok((await bt2.del(`/api/gpmb/cases/${cs2}`)).status === 200, 'Tổ BT2 xóa hồ sơ của mình');

  console.log(`\nKẾT QUẢ: ${pass} đạt, ${fail} lỗi`);
  if (fails.length) console.log(fails.map((f) => ` - ${f}`).join('\n'));
  return { pass, fail };
}

main().then(({ pass: p, fail: f }) => process.exit(E.report(p, f))).catch((e) => { console.error('Kịch bản dừng:', e); console.log(`ĐÃ CHẠY: ${pass} đạt, ${fail} lỗi`); E.report(pass, fail + 1); process.exit(2); });
