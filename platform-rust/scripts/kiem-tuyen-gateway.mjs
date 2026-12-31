// kiem-tuyen-gateway.mjs — đối chiếu tuyến (route) của cổng Rust với tuyến API của bản Node.
//
// Mục đích: trong giai đoạn strangler-fig, request đi vào cổng Rust; tuyến nào Rust KHÔNG khai
// báo thì rơi xuống fallback → proxy sang Node. Nhưng axum (matchit) chọn tuyến theo MẪU đường
// dẫn, nên khi Rust mới chuyển MỘT PHẦN phân hệ sẽ có hai kiểu hỏng:
//   1. "Nuốt nhầm": Rust có `/api/tasks/{id}` → `GET /api/tasks/labels` (Node có) khớp mẫu đó,
//      vào handler Rust với id="labels" thay vì xuống Node.
//   2. "405": đường dẫn khớp một tuyến Rust nhưng phương thức chưa khai báo (vd Rust chỉ có GET
//      `/api/news/{id}`, giao diện gọi PUT để sửa bài) → axum trả 405, KHÔNG gọi fallback.
//
// Dùng (từ thư mục gốc kho):
//   node platform-rust/scripts/kiem-tuyen-gateway.mjs            # mọi phân hệ Rust đã có
//   node platform-rust/scripts/kiem-tuyen-gateway.mjs tasks --all # liệt kê cả tuyến OK
// Mã thoát 1 nếu còn tuyến nuốt nhầm hoặc 405 — dùng làm cổng kiểm trước khi bật phân hệ.
//
// Giới hạn: đọc mã nguồn bằng biểu thức chính quy (không chạy máy chủ); giả định router Node của
// phân hệ <m> gắn ở /api/<m>; mô phỏng matchit "tĩnh thắng tham số" ở từng đoạn, không quay lui.
// Kết quả là ước lượng tốt — xác nhận lại bằng tests/contract chạy qua cổng.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..', '..');
const rustSrc = path.join(root, 'platform-rust', 'crates', 'platform-web', 'src');
const nodeMods = path.join(root, 'server', 'modules');

const args = process.argv.slice(2);
const showAll = args.includes('--all');
const only = args.filter((a) => !a.startsWith('--'));

function walk(dir) {
  const out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...walk(p));
    else if (/\.(rs|js|mjs)$/.test(e.name)) out.push(p);
  }
  return out;
}

// Tuyến Rust: .route("/api/x/{id}", get(a).post(b))
const rust = [];
for (const f of walk(rustSrc)) {
  const src = fs.readFileSync(f, 'utf8');
  for (const m of src.matchAll(/\.route\(\s*"([^"]+)"\s*,\s*([^;]*?)\)\s*(?=\n\s*\.|\n\s*\/\/|\s*$|;)/gm)) {
    // `::` phải nằm trong mẫu: `axum::routing::post(h)` viết đủ đường dẫn thì ký tự ngay trước
    // `post` là `:`, không thuộc [.\s(,] -> trước đây bóc ra DANH SÁCH RỖNG và báo 405 OAN
    // (31/12: `POST /api/assets/import` có thật, bị báo hỏng nhầm).
    const methods = [...m[2].matchAll(/(?:^|[.\s(,]|::)(get|post|put|delete|patch)\(/g)].map((x) => x[1]);
    // `any(proxy::proxy_handler)` = chuyển thẳng sang Node (mọi phương thức) — tuyến tường minh để `{id}` không nuốt/405.
    if (/\bany\(\s*(?:crate::)?(?:proxy::)?proxy_handler\s*\)/.test(m[2])) { rust.push({ p: m[1], segs: m[1].split('/').filter(Boolean), methods: [], passthrough: true }); continue; }
    rust.push({ p: m[1], segs: m[1].split('/').filter(Boolean), methods });
  }
}
const rustModules = [...new Set(rust.map((r) => r.segs[0] === 'api' && r.segs[1]).filter((x) => x && !x.startsWith('_') && x !== 'auth'))];
const modules = only.length ? only : rustModules;

let bad = 0;
for (const mod of modules) {
  const dir = path.join(nodeMods, mod);
  if (!fs.existsSync(dir)) { console.log(`\n## ${mod}: không có thư mục server/modules/${mod}`); continue; }
  const nodeRoutes = new Set();
  for (const f of walk(dir)) {
    for (const m of fs.readFileSync(f, 'utf8').matchAll(/\b[a-zA-Z_]+\.(get|post|put|patch|delete)\(\s*['`](\/[^'`]*)['`]/g)) nodeRoutes.add(`${m[1]} ${m[2]}`);
  }
  const rows = { rust: [], swallowed: [], trap405: [], node: [] };
  const rustMod = rust.filter((r) => r.segs[1] === mod);
  for (const l of [...nodeRoutes].sort()) {
    const [meth, p] = l.split(' ');
    const nsegs = ['api', mod, ...p.split('/').filter(Boolean)];
    const conc = nsegs.map((s) => (s.startsWith(':') ? '5' : s));
    const cands = rustMod.filter((r) => r.segs.length === conc.length && r.segs.every((s, i) => s.startsWith('{') || s === conc[i]));
    cands.sort((a, b) => {
      for (let i = 0; i < conc.length; i++) {
        const as = !a.segs[i].startsWith('{'), bs = !b.segs[i].startsWith('{');
        if (as !== bs) return as ? -1 : 1;
      }
      return 0;
    });
    const hit = cands[0];
    const label = `${meth.toUpperCase()} /api/${mod}${p === '/' ? '' : p}`;
    if (!hit || hit.passthrough) { rows.node.push(label); continue; }
    const sameShape = hit.segs.every((s, i) => s.startsWith('{') === nsegs[i].startsWith(':'));
    if (!sameShape) rows.swallowed.push(`${label}   ← bị tuyến Rust ${hit.p} nuốt`);
    else if (!hit.methods.includes(meth)) rows.trap405.push(`${label}   ← 405 (Rust ${hit.p} chỉ có ${hit.methods.join('/').toUpperCase()})`);
    else rows.rust.push(label);
  }
  bad += rows.swallowed.length + rows.trap405.length;
  console.log(`\n## ${mod}: Node ${nodeRoutes.size} tuyến | Rust xử lý ${rows.rust.length} | nuốt nhầm ${rows.swallowed.length} | 405 ${rows.trap405.length} | xuống Node ${rows.node.length}`);
  for (const x of rows.swallowed) console.log('  ✗ ' + x);
  for (const x of rows.trap405) console.log('  ✗ ' + x);
  if (showAll) {
    for (const x of rows.rust) console.log('  ✓ Rust ' + x);
    for (const x of rows.node) console.log('  → Node ' + x);
  }
}
console.log(bad ? `\n${bad} tuyến hỏng khi đi qua cổng Rust.` : '\nKhông phát hiện tuyến hỏng.');
process.exit(bad ? 1 : 0);
