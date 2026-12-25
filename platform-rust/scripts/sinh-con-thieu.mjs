// Sinh lại docs/giao-dien/CON-THIEU.md từ mục 2 của các bảng đối chiếu `<phân hệ>.md`.
//   node platform-rust/scripts/sinh-con-thieu.mjs [--ngay dd/mm/yyyy]
// Dòng không đọc được (sai số cột, cột /ui không phải Có / Một phần / Thiếu) hoặc số đếm ở mục 1 lệch với
// bảng thì báo lỗi và thoát mã 1, KHÔNG ghi tệp — thà dừng còn hơn làm rơi việc khỏi danh sách.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'docs', 'giao-dien');
const PII = new Set(['hrm', 'payroll', 'citizen', 'gpmb', 'ipm']);
const HEADER = /^\|\s*#\s*\|\s*Nhóm \/ màn hình\s*\|/;
const i = process.argv.indexOf('--ngay');
const day = i > 0 ? process.argv[i + 1] : new Date().toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric' });

const cells = (line) => line.trim().replace(/^\|/, '').replace(/\|$/, '').split(/(?<!\\)\|/).map((c) => c.trim());
const errors = [];
const modules = [];

for (const name of fs.readdirSync(DIR).filter((f) => /^[a-z]+\.md$/.test(f)).sort()) {
  const code = name.slice(0, -3);
  const lines = fs.readFileSync(path.join(DIR, name), 'utf8').split(/\r?\n/);
  const title = (lines[0].match(/—\s*(.+?)\s*:/) || [])[1] || code;
  const count = { 'Có': 0, 'Một phần': 0, 'Thiếu': 0 };
  const todo = [];
  let inTable = false;
  lines.forEach((line, n) => {
    if (HEADER.test(line)) { inTable = true; return; }
    if (!line.startsWith('|')) { inTable = false; return; }
    if (!inTable || /^\|[\s:|-]+\|$/.test(line)) return;
    const c = cells(line);
    const where = `${name}:${n + 1}`;
    if (c.length !== 6) { errors.push(`${where}: ${c.length} cột thay vì 6`); return; }
    const [, group, feature, api, ui, note] = c;
    const m = ui.replace(/\*\*/g, '').match(/^(Có|Một phần|Thiếu)(?![\p{L}])\s*(.*)$/u);
    if (!m) { errors.push(`${where}: cột /ui không đọc được: ${ui.slice(0, 60)}`); return; }
    count[m[1]] += 1;
    if (m[1] !== 'Có') todo.push({ status: m[1], group, feature, api, note: [m[2], note].filter(Boolean).join(' — ') });
  });
  const total = count['Có'] + count['Một phần'] + count['Thiếu'];
  if (!total) { errors.push(`${name}: không thấy bảng chức năng`); continue; }
  const summary = lines.find((l) => l.startsWith('- Số chức năng'));
  const num = (re) => Number(((summary || '').replace(/\*\*/g, '').match(re) || [])[1] ?? NaN);
  const said = [num(/\):\s*(\d+)/), num(/đã Có:\s*(\d+)/), num(/Một phần:\s*(\d+)/), num(/Thiếu:\s*(\d+)/)];
  const real = [total, count['Có'], count['Một phần'], count['Thiếu']];
  if (said.join() !== real.join()) errors.push(`${name}: mục 1 ghi ${said.join('/')} nhưng bảng là ${real.join('/')} (tổng/Có/Một phần/Thiếu)`);
  modules.push({ code, title, total, count, todo });
}

if (errors.length) { console.error(errors.join('\n')); process.exit(1); }

const sum = (f) => modules.reduce((a, m) => a + f(m), 0);
const missing = sum((m) => m.count['Thiếu']);
const partial = sum((m) => m.count['Một phần']);
const open = modules.filter((m) => m.todo.length).sort((a, b) => b.todo.length - a.todo.length || a.code.localeCompare(b.code));
const lock = (code) => (PII.has(code) ? ' 🔒' : '');

const out = [
  '# CÒN THIẾU — danh sách việc để hoàn thiện giao diện /ui',
  '',
  `> Sinh bằng \`node platform-rust/scripts/sinh-con-thieu.mjs\` từ ${modules.length} bảng đối chiếu trong \`platform-rust/docs/giao-dien/<phân hệ>.md\` (${day}). Đừng sửa tay: sửa bảng rồi sinh lại.`,
  '> Mỗi dòng là một thao tác người dùng còn thiếu hoặc mới làm một phần, kèm tuyến API tương ứng.',
  '> **Thiếu** = chưa có trên màn hình. **Một phần** = có nhưng khuyết, cột Ghi chú nói khuyết gì.',
  '',
  `**Tổng: ${missing + partial} việc** — ${missing} thiếu hẳn, ${partial} mới một phần, trên ${open.length} phân hệ (trong ${sum((m) => m.total)} chức năng).`,
  '',
  '## ⛔ Ranh giới giao việc',
  '',
  '`CLAUDE.md` §4: **Antigravity gửi dữ liệu về Google** nên KHÔNG được chạm 5 phân hệ có dữ liệu cá nhân:',
  '**Hồ sơ nhân sự (hrm), Tiền lương (payroll), Tiếp công dân (citizen), Giải phóng mặt bằng (gpmb), Dự án đầu tư (ipm)**,',
  'và không chạm `auth/rbac`, `.env`, `data/`. Các phân hệ đó (đánh dấu 🔒) phải do phiên chạy tại máy làm.',
  '',
  '## Bảng tổng theo phân hệ',
  '',
  '| Phân hệ | Chức năng | Có | Một phần | Thiếu |',
  '|---|---|---|---|---|',
  ...[...modules].sort((a, b) => b.todo.length - a.todo.length || a.code.localeCompare(b.code))
    .map((m) => `| \`${m.code}\`${lock(m.code)} | ${m.total} | ${m.count['Có']} | ${m.count['Một phần']} | ${m.count['Thiếu']} |`),
  `| **Tổng** | **${sum((m) => m.total)}** | **${sum((m) => m.count['Có'])}** | **${partial}** | **${missing}** |`,
  '',
  '---',
];
for (const m of open) {
  out.push('', `## \`${m.code}\` — ${m.title} · ${m.todo.length} việc (${m.count['Thiếu']} thiếu, ${m.count['Một phần']} một phần)${lock(m.code)}`,
    '', '| # | Trạng thái | Nhóm | Chức năng cần làm | API | Ghi chú |', '|---|---|---|---|---|---|');
  m.todo.sort((a, b) => (a.status === 'Thiếu' ? 0 : 1) - (b.status === 'Thiếu' ? 0 : 1));
  m.todo.forEach((t, k) => out.push(`| ${k + 1} | ${t.status} | ${t.group} | ${t.feature} | ${t.api} | ${t.note} |`));
}
fs.writeFileSync(path.join(DIR, 'CON-THIEU.md'), `${out.join('\n')}\n`);
console.log(`CON-THIEU.md: ${missing} thiếu, ${partial} một phần, ${open.length}/${modules.length} phân hệ còn việc.`);
