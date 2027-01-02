'use strict';
// Dòng 522 — ĐỒNG BỘ ĐẦU MỤC HỘI NHẬP THEO SỰ KIỆN (không chờ vòng quét, không chờ ai mở trang).
//
// Phép đo phải ĐỌC THẲNG CSDL: mọi tuyến `/api/onboarding/processes*` đều tự gọi đối soát khi được
// gọi, nên đọc qua API thì luôn thấy "đã đồng bộ" và phép kiểm không chứng minh được gì.
const { DatabaseSync } = require('node:sqlite');
const { Client, check, summary, E } = require('../news-drive-chat/client');

const nghi = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const U = await E.personas();
  const hr = await new Client().login(U.hr.username);
  const staff = await new Client().login(U.staff.username);
  const B = '/api/onboarding';
  const db = new DatabaseSync(E.env.DB_PATH);
  db.exec('PRAGMA busy_timeout = 8000');
  const g = (s, ...p) => db.prepare(s).get(...p);

  // ── Dựng một quy trình có đầu mục GẮN CÔNG VIỆC ──
  let r = await hr.post(`${B}/templates`, { name: `Mẫu đồng bộ ${Date.now() % 100000}`, kind: 'onboard' });
  if (r.status !== 200) { check('Phép dò hỏng: không tạo được mẫu', false, r.data); return summary('ĐỒNG BỘ THEO SỰ KIỆN'); }
  const tid = r.data.id;
  r = await hr.post(`${B}/templates/${tid}/items`, { title: 'Bàn giao tài liệu', owner_type: 'user', owner_user_id: U.hr.id, due_days: 1, item_kind: 'task' });
  check('Thêm đầu mục kiểu công việc vào mẫu', r.status === 200, r.data);
  r = await hr.post(`${B}/processes`, { template_id: tid, employee_id: U.staff2.id, start_date: '2026-12-14' });
  if (r.status !== 200) { check('Phép dò hỏng: không khởi tạo được quy trình', false, r.data); return summary('ĐỒNG BỘ THEO SỰ KIỆN'); }
  const pid = r.data.id;

  const dong = g('SELECT id, task_id, status FROM ob_items WHERE process_id = ? AND task_id IS NOT NULL', pid);
  if (!dong) {
    check('Phép dò hỏng: đầu mục không gắn công việc nào (bản này chưa sinh công việc từ đầu mục)', false, pid);
    return summary('ĐỒNG BỘ THEO SỰ KIỆN');
  }
  check('Đầu mục đã gắn một công việc thật', dong.task_id > 0 && dong.status !== 'done', dong);

  // ── Hoàn thành công việc liên kết, KHÔNG mở lại trang quy trình ──
  // Hoàn thành ĐÚNG ĐƯỜNG: bắt đầu rồi báo cáo kết quả. `PUT /api/tasks/{id}` KHÔNG đổi trạng thái
  // (đó là lý do lần chạy đầu của phép kiểm này báo lỗi: việc vẫn 'todo' nên đầu mục đứng yên là đúng).
  await hr.post(`/api/tasks/${dong.task_id}/start`);
  r = await hr.post(`/api/tasks/${dong.task_id}/submit`, { result: 'Đã bàn giao xong' });
  check('Hoàn thành được công việc liên kết', r.status === 200, r.data);
  const viec = g('SELECT status FROM tasks WHERE id = ?', dong.task_id);
  check('Công việc đã ở trạng thái xong', viec && viec.status === 'done', viec);

  // Móc chạy ở tác vụ nền ngay sau khi ghi xong; chờ ngắn, KHÔNG chờ tới vòng quét mỗi phút.
  let sau = null;
  for (let i = 0; i < 12; i++) {
    await nghi(250);
    sau = g('SELECT status, done_at FROM ob_items WHERE id = ?', dong.id);
    if (sau && sau.status === 'done') break;
  }
  check('Đầu mục tự xong NGAY sau khi công việc xong (≤ 3 giây, không chờ vòng quét mỗi phút)', sau && sau.status === 'done', sau);

  // ── Mở lại công việc thì đầu mục cũng mở lại, cũng theo sự kiện ──
  r = await hr.post(`/api/tasks/${dong.task_id}/reopen`, { reason: 'làm lại' });
  if (r.status === 200) {
    let lai = null;
    for (let i = 0; i < 12; i++) {
      await nghi(250);
      lai = g('SELECT status FROM ob_items WHERE id = ?', dong.id);
      if (lai && lai.status !== 'done') break;
    }
    check('Mở lại công việc thì đầu mục cũng mở lại ngay', lai && lai.status !== 'done', lai);
  }

  // ── Dọn ──
  await hr.post(`${B}/processes/${pid}/cancel`, { reason: 'kiểm thử xong' });
  await hr.del(`${B}/templates/${tid}`);
  db.close();
  return summary('ĐỒNG BỘ THEO SỰ KIỆN');
})().catch((e) => { console.error(e); process.exit(2); });
