// Kiểm tra sự kiện liên module qua webhook (bắt sự kiện vào hàng đợi giao): node test-events.mjs setup|check
// PHỤ THUỘC SQLite: bước check đọc bảng webhook_deliveries trong DB_PATH.
import { DatabaseSync } from 'node:sqlite';
import { E, Client, ok, summary, ADMIN_PW } from './lib.mjs';

const [mode] = process.argv.slice(2);
if (mode === 'setup') {
  const admin = await new Client('admin').login('admin', ADMIN_PW);
  const r = await admin.post('/api/admin/webhooks', { name: 'Kiểm thử sự kiện Văn bản – Ký', url: 'http://127.0.0.1:9/hook', events: ['docs.incoming.created', 'docs.outgoing.issued', 'esign.completed', 'esign.voided', 'esign.rejected'] });
  console.log('webhook', r.status, JSON.stringify(r.data).slice(0, 200));
  E.report(r.status === 200 ? 1 : 0, r.status === 200 ? 0 : 1);
  // KHÔNG `process.exit()` ở đây: nhánh setup thoát NGAY sau một POST, trúng lúc socket
  // keep-alive của fetch đang đóng dở → libuv assertion `!(handle->flags & UV_HANDLE_CLOSING)`
  // (async.c:94) → abort 0xC0000409, cổng kiểm báo LỖI dù mọi phép thử đều đạt.
  // Đặt mã thoát rồi để Node rút hết handle; socket keep-alive của fetch được unref nên
  // tiến trình vẫn thoát ngay.
  process.exitCode = r.status === 200 ? 0 : 1;
} else {
const db = new DatabaseSync(E.env.DB_PATH, { readOnly: true });
const rows = db.prepare('SELECT event, payload FROM webhook_deliveries ORDER BY id').all();
const by = (e) => rows.filter((x) => x.event === e).map((x) => JSON.parse(x.payload));
const pick = (b) => b.data || b.payload || b;
const inc = by('docs.incoming.created'); const out = by('docs.outgoing.issued'); const es = by('esign.completed');
ok(inc.length >= 5, `Sự kiện docs.incoming.created được phát (${inc.length})`);
const secretEv = inc.map(pick).find((p) => /văn bản mật/.test(p.title || ''));
ok(secretEv && !inc.some((p) => /Nội dung mật/.test(JSON.stringify(p))), 'Payload văn bản mật chỉ có số đến, không chứa trích yếu', secretEv);
ok(inc.map(pick).every((p) => p.id && p.type === 'doc_incoming' && p.actor_id), 'Payload tối thiểu { id, type, actor_id }');
ok(out.length >= 3 && out.map(pick).every((p) => p.id && p.type === 'doc_outgoing' && /Văn bản đi số|\//.test(p.title || '')), `Sự kiện docs.outgoing.issued được phát (${out.length})`);
ok(es.length >= 4 && es.map(pick).every((p) => p.id && p.type === 'esign_doc' && p.actor_id), `Sự kiện esign.completed được phát (${es.length})`);
ok(by('esign.voided').length >= 2 && by('esign.rejected').length >= 1, 'Sự kiện bổ sung esign.voided, esign.rejected');
// Đóng SQLite TRƯỚC khi thoát: `process.exit()` khi handle còn mở làm libuv trên Windows
// bật assertion `!(handle->flags & UV_HANDLE_CLOSING)` (async.c:94) → abort 0xC0000409,
// cổng kiểm báo LỖI dù mọi phép thử đều đạt.
db.close();
const r = summary();
process.exitCode = r.fail ? 1 : 0;
}
