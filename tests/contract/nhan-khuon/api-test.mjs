// Ghi đè cấu hình qua bảng `settings`: `org.place` và `meetings.config`.
// Trường hợp ĐỂ TRỐNG (mặc định) đã do các bộ citizen, meetings-booking, assets, docs-esign kiểm.
// Ghi thẳng CSDL tạm TRƯỚC mọi lượt đọc, vì Node nhớ đệm settings.
import { DatabaseSync } from 'node:sqlite';
import { Client, E } from '../meetings-booking/client.mjs';

const { docxText } = E.repoRequire(E.repoPath('server/lib/docx-template.js'));
let pass = 0; let fail = 0;
const ok = (cond, msg, extra) => { if (cond) { pass++; } else { fail++; console.log('  ✗', msg, extra !== undefined ? JSON.stringify(extra).slice(0, 300) : ''); } };

const db = new DatabaseSync(E.env.DB_PATH);
db.exec('PRAGMA busy_timeout = 5000');
const put = (key, value) => db.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)').run(key, JSON.stringify(value));
const dept = db.prepare("SELECT code, name FROM departments WHERE deleted_at IS NULL AND code <> 'HCTH' AND name NOT LIKE '%Hành chính%' ORDER BY id LIMIT 1").get();
const PLACE = 'Địa Danh Thử';
put('org.place', PLACE);
put('meetings.config', { office_dept_code: dept.code, director_title: 'Chủ tịch' });

const admin = await new Client('admin').login('admin', E.env.ADMIN_PW);

let r = await admin.get('/citizen/config');
ok(r.status === 200 && r.data.config.place === PLACE, 'đơn thư lấy địa danh chung khi chưa đặt riêng', r.data.config && r.data.config.place);
ok(r.data.defaults && r.data.defaults.place === 'Bình Quới', 'mặc định trong mã giữ nguyên', r.data.defaults && r.data.defaults.place);

const d = new Date(Date.now() + 9 * 86400000).toISOString().slice(0, 10);
r = await admin.post('/meetings', { title: 'Họp thử khuôn cấu hình', kind: 'topic', start_at: `${d} 09:00`, end_at: `${d} 10:00`, location: 'Phòng thử' });
ok(r.status === 200, 'tạo cuộc họp', r.data);
r = await admin.get(`/meetings/${r.data.id}/print-data?doc=invite`);
const p = r.data;
ok(r.status === 200 && String(p.date_line).startsWith(`${PLACE}, `), 'giấy mời ghi địa danh chung', p.date_line);
ok(p.signer && p.signer.tl === 'TL. CHỦ TỊCH', 'chức danh người đứng đầu theo cấu hình', p.signer);
ok(p.signer && p.signer.title === `TRƯỞNG ${dept.name.toUpperCase()}`, 'phòng hành chính theo mã cấu hình', p.signer);
ok(String(p.number).endsWith(`-${dept.code}`), 'số ký hiệu dùng mã phòng cấu hình', p.number);
ok(Array.isArray(p.recipients) && p.recipients.includes(`Lưu: VT, ${dept.code}.`), 'nơi lưu dùng mã phòng cấu hình', p.recipients);

// Phiếu giải quyết là mẫu có dòng địa danh; vào sổ cần người có quyền văn thư.
const U = await E.personas();
const clerk = await new Client('clerk').login(U.clerk.username);
const today = new Date().toISOString().slice(0, 10);
r = await clerk.post('/docs/incoming', { received_date: today, doc_date: today, issuer: 'Cơ quan thử', type_code: 'CV', summary: 'V/v thử khuôn cấu hình' });
ok(r.status === 200 && r.data.id, 'vào sổ văn bản đến', r.data);
r = await clerk.req('GET', `/docs/incoming/${r.data.id}/print.docx`, undefined, { raw: true });
const text = r.status === 200 ? docxText(Buffer.from(await r.arrayBuffer())) : '';
ok(r.status === 200 && text.includes(`${PLACE}, ngày`), 'phiếu giải quyết ghi địa danh chung', r.status);

r = await admin.get('/assets/meta');
ok(r.status === 200 && r.data.settings && r.data.settings.place_name === PLACE, 'tài sản lấy địa danh chung khi chưa đặt riêng', r.data.settings || r.data);

db.close();
process.exit(E.report(pass, fail));
