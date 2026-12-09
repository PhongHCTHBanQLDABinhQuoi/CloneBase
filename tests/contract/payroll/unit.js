// Kiểm thử đơn vị: công thức, THUE_TNCN, đọc số thành chữ
const { repoPath, report } = require('../lib/env.cjs');
const base = repoPath('server/modules/payroll') + '/';
const F = require(base + 'formula');
const W = require(base + 'words');
const C = require(base + 'config');
let pass = 0, fail = 0;
const eq = (name, got, exp) => {
  const ok = typeof exp === 'number' ? Math.abs(got - exp) < 1e-9 : JSON.stringify(got) === JSON.stringify(exp);
  if (ok) pass++; else { fail++; console.log('FAIL', name, 'got', got, 'expected', exp); }
};
const throws = (name, fn, re) => { try { fn(); fail++; console.log('FAIL (no throw)', name); } catch (e) { if (!re || re.test(e.message)) pass++; else { fail++; console.log('FAIL msg', name, e.message); } } };
const NEW = C.TAX_DEFAULT[1].brackets, OLD = C.TAX_DEFAULT[0].brackets;
const ev = (src, vars = {}, env = { tax: NEW }) => F.evaluate(F.parse(src), (c) => { if (!(c in vars)) throw new Error('no ' + c); return vars[c]; }, env);

// Phép toán cũ
eq('add', ev('1 + 2 * 3'), 7); eq('paren', ev('(1 + 2) * 3'), 9); eq('pct', ev('200 * 8%'), 16); eq('neg', ev('-3 + 5'), 2);
eq('unicode ops', ev('6 × 2 ÷ 4 − 1'), 2); eq('float clean', ev('0.1 + 0.2'), 0.3);
// So sánh
eq('=', ev('2 = 2'), 1); eq('= false', ev('2 = 3'), 0); eq('==', ev('2 == 2'), 1);
eq('<>', ev('2 <> 3'), 1); eq('!=', ev('2 != 2'), 0); eq('≠', ev('2 ≠ 3'), 1);
eq('<', ev('2 < 3'), 1); eq('< f', ev('3 < 2'), 0); eq('>', ev('3 > 2'), 1); eq('<=', ev('3 <= 3'), 1); eq('>=', ev('2 >= 3'), 0);
eq('≤', ev('2 ≤ 2'), 1); eq('≥', ev('1 ≥ 2'), 0);
eq('prec cmp lowest', ev('1 + 2 > 2'), 1); eq('prec cmp2', ev('2 * 3 = 6'), 1);
eq('cmp chained', ev('1 < 2 < 3'), 1);
eq('cmp float', ev('0.1 + 0.2 = 0.3'), 1);
// IF
eq('IF true', ev('IF(1 > 0, 10, 20)'), 10); eq('IF false', ev('IF(0, 10, 20)'), 20); eq('IF 2 args false', ev('IF(0, 10)'), 0);
eq('IF lazy (no div0)', ev('IF(B > 0, A / B, 0)', { A: 5, B: 0 }), 0);
eq('IF nested', ev('IF(A >= 14, 0, IF(A > 0, 1, 2))', { A: 3 }), 1);
eq('NEU alias', ev('NEU(1, 5, 6)'), 5);
throws('IF 1 arg', () => F.parse('IF(1)'), /cần 2 đến 3/);
throws('IF 4 args', () => F.parse('IF(1,2,3,4)'), /cần 2 đến 3/);
// AND OR NOT
eq('AND true', ev('AND(1, 2 > 1, 3)'), 1); eq('AND false', ev('AND(1, 0)'), 0); eq('AND short-circuit', ev('AND(B > 0, A / B > 1)', { A: 1, B: 0 }), 0);
eq('OR true', ev('OR(0, 1)'), 1); eq('OR false', ev('OR(0, 0)'), 0); eq('OR short-circuit', ev('OR(B = 0, A / B > 1)', { A: 1, B: 0 }), 1);
eq('NOT', ev('NOT(0)'), 1); eq('NOT 2', ev('NOT(5)'), 0); eq('VA/HOAC/KHONG', ev('VA(HOAC(0,1), KHONG(0))'), 1);
throws('NOT 2 args', () => F.parse('NOT(1,2)'), /cần 1 đối số/);
// MIN MAX SUM ABS
eq('MIN', ev('MIN(3, 1, 2)'), 1); eq('MAX', ev('MAX(3, 1, 2)'), 3); eq('MAX single', ev('MAX(-4)'), -4);
eq('SUM', ev('SUM(1, 2, 3.5)'), 6.5); eq('TONG', ev('TONG(1; 2)'), 3); eq('ABS', ev('ABS(-7)'), 7);
throws('SUM empty', () => F.parse('SUM()'), /cần 1 đến 30/);
// ROUND family
eq('ROUND', ev('ROUND(2.345, 2)'), 2.35); eq('ROUND 0', ev('ROUND(2.5)'), 3); eq('ROUND neg', ev('ROUND(-2.5)'), -3);
eq('ROUND -3', ev('ROUND(1234567, -3)'), 1235000); eq('ROUNDUP', ev('ROUNDUP(1.001, 0)'), 2); eq('ROUNDDOWN', ev('ROUNDDOWN(1.999, 0)'), 1);
eq('ROUNDUP neg', ev('ROUNDUP(-1.2, 0)'), -2); eq('ROUNDDOWN -3', ev('ROUNDDOWN(1234567, -3)'), 1234000);
eq('LAMTRON', ev('LAMTRON(1.15, 1)'), 1.2);
// Lỗi cú pháp và an toàn
throws('div0', () => ev('1 / 0'), /Chia cho 0/);
throws('unknown fn', () => F.parse('EVAL(1)'), /không được hỗ trợ/);
throws('bad char', () => F.parse('1 + "a"'), /Ký tự không hợp lệ/);
throws('js injection', () => F.parse('constructor.constructor("x")()'), /không hợp lệ|không mong đợi|Thừa/i);
throws('missing paren', () => F.parse('(1 + 2'), /Thiếu dấu/);
throws('trailing', () => F.parse('1 2'), /Thừa/);
throws('reserved ref', () => F.parse('IF + 1'), /tên hàm/);
throws('too deep', () => F.parse('('.repeat(60) + '1' + ')'.repeat(60)), /lồng quá sâu|quá phức tạp/);
throws('dangling cmp', () => F.parse('1 <'), /chưa kết thúc/);
// THUE_TNCN theo biểu 5 bậc (Luật 109/2025/QH15)
const T = (x, b = NEW) => F.progressiveTax(x, b);
eq('tax 0', T(0), 0); eq('tax neg', T(-5), 0); eq('tax 1tr', T(1e6), 50000);
eq('tax 10tr (hết bậc 1)', T(10e6), 500000); eq('tax 10tr+1', T(10e6 + 1), 500000.1);
eq('tax 30tr (hết bậc 2)', T(30e6), 2500000); eq('tax 60tr (hết bậc 3)', T(60e6), 8500000);
eq('tax 100tr (hết bậc 4)', T(100e6), 20500000); eq('tax 150tr (bậc 5)', T(150e6), 38000000);
// kiểm tra công thức rút gọn: bậc 3: 20% × TN − 3,5tr
eq('tax 45tr = 20%*45-3.5', T(45e6), 45e6 * 0.2 - 3.5e6);
// Biểu 7 bậc cũ
eq('old 5tr', T(5e6, OLD), 250000); eq('old 10tr', T(10e6, OLD), 750000); eq('old 18tr', T(18e6, OLD), 1950000);
eq('old 32tr', T(32e6, OLD), 4750000); eq('old 52tr', T(52e6, OLD), 9750000); eq('old 80tr', T(80e6, OLD), 18150000); eq('old 100tr', T(100e6, OLD), 25150000);
eq('THUE_TNCN in formula', ev('ROUND(THUE_TNCN(TN), 0)', { TN: 45e6 }), 5500000);
throws('THUE_TNCN no table', () => ev('THUE_TNCN(10)', {}, {}), /Chưa cấu hình biểu thuế/);
eq('annual brackets', F.progressiveTax(360e6, C.annualBrackets(NEW)), 2500000 * 12);
// kiểm tra biểu thuế
eq('brackets ok', F.checkBrackets(NEW), null);
eq('brackets bad order', !!F.checkBrackets([{ to: 10, rate: 0.1 }, { to: 5, rate: 0.2 }, { to: null, rate: 0.3 }]), true);
eq('brackets last has to', !!F.checkBrackets([{ to: 10, rate: 0.1 }, { to: 20, rate: 0.2 }]), true);
eq('brackets rate>1', !!F.checkBrackets([{ to: null, rate: 5 }]), true);
// compile: cột có mã trùng tên hàm mới được phép, gọi hàm vẫn được
const comp = F.compile([
  { code: 'TN', name: 'Thu nhập', kind: 'money', grp: 'income' },
  { code: 'THUE_TNCN', name: 'Thuế', kind: 'money', grp: 'deduction', formula: 'ROUND(THUE_TNCN(TN), 0)' },
  { code: 'SUM', name: 'Tổng', kind: 'money', grp: 'total', formula: 'SUM(TN, -THUE_TNCN)' },
  { code: 'HS', name: 'Hệ số', kind: 'coef', grp: 'info', source: 'hrm.salary_coef' },
], []);
eq('compile ok', comp.ok, true);
const row = F.computeRow(comp, { TN: 45e6, HS: 2.34 }, { tax: NEW });
eq('row tax', row.calc.THUE_TNCN, 5500000); eq('row sum', row.calc.SUM, 39500000);
const bad = F.compile([{ code: 'A', name: 'A', kind: 'money', grp: 'income', source: 'hrm.x', formula: '1+1' }], []);
eq('source+formula err', bad.ok, false);
const cyc = F.compile([{ code: 'A', name: 'A', kind: 'money', grp: 'income', formula: 'IF(B>0,B,0)' }, { code: 'B', name: 'B', kind: 'money', grp: 'income', formula: 'A' }], []);
eq('cycle detected', cyc.ok, false);
eq('employer group ok', F.compile([{ code: 'X', name: 'X', kind: 'money', grp: 'employer', formula: '1' }], []).ok, true);
// Đọc số thành chữ
const cases = [
  [0, 'không'], [1, 'một'], [4, 'bốn'], [5, 'năm'], [10, 'mười'], [11, 'mười một'], [14, 'mười bốn'], [15, 'mười lăm'], [20, 'hai mươi'],
  [21, 'hai mươi mốt'], [24, 'hai mươi bốn'], [25, 'hai mươi lăm'], [55, 'năm mươi lăm'], [100, 'một trăm'], [101, 'một trăm linh một'],
  [105, 'một trăm linh năm'], [110, 'một trăm mười'], [111, 'một trăm mười một'], [115, 'một trăm mười lăm'], [121, 'một trăm hai mươi mốt'],
  [1000, 'một nghìn'], [1001, 'một nghìn không trăm linh một'], [1010, 'một nghìn không trăm mười'], [1100, 'một nghìn một trăm'],
  [10000, 'mười nghìn'], [15000, 'mười lăm nghìn'], [21000, 'hai mươi mốt nghìn'], [105000, 'một trăm linh năm nghìn'],
  [1000000, 'một triệu'], [1000005, 'một triệu không trăm linh năm'], [1005000, 'một triệu không trăm linh năm nghìn'],
  [1250000, 'một triệu hai trăm năm mươi nghìn'], [2340000, 'hai triệu ba trăm bốn mươi nghìn'], [15500000, 'mười lăm triệu năm trăm nghìn'],
  [1000000000, 'một tỷ'], [1000000001, 'một tỷ không trăm linh một'], [2530000000, 'hai tỷ năm trăm ba mươi triệu'],
  [1000000000000, 'một nghìn tỷ'], [1234567891, 'một tỷ hai trăm ba mươi bốn triệu năm trăm sáu mươi bảy nghìn tám trăm chín mươi mốt'],
  [1000500000000, 'một nghìn tỷ năm trăm triệu'], [1e15, 'một triệu tỷ'], [7654321.6, 'bảy triệu sáu trăm năm mươi bốn nghìn ba trăm hai mươi hai'],
];
for (const [n, s] of cases) eq(`docSo ${n}`, W.docSo(n), s);
eq('soTien', W.soTienBangChu(105000), 'Một trăm linh năm nghìn đồng');
eq('soTien 0', W.soTienBangChu(0), 'Không đồng');
eq('soTien âm', W.soTienBangChu(-21000), 'Âm hai mươi mốt nghìn đồng');
console.log(`UNIT: ${pass} đạt, ${fail} lỗi`);
report(pass, fail);
process.exit(fail ? 1 : 0);
