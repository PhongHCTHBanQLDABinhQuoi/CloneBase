// Tương thích dữ liệu có sẵn (bài tin, hội thoại tạo bởi dữ liệu mẫu/seed) sau khi nâng cấp module.
const { Client, check, summary, E } = require('./client');
(async () => {
  const U = await E.personas();
  const c = await new Client().login(U.mgr.username);
  let r = await c.get('/api/news?tab=feed'); check('Bài cũ hiển thị', r.status === 200 && r.data.items.some((p) => p.id <= 2), r.data.total);
  r = await c.get('/api/news/1'); check('Chi tiết bài cũ', r.status === 200 && r.data.review.required === false);
  r = await c.get('/api/chat/conversations'); check('Hội thoại cũ', r.status === 200);
  for (const cv of r.data.filter((x) => x.last_message_id && x.kind !== 'bot').slice(0, 3)) {
    const m = await c.get(`/api/chat/conversations/${cv.id}/messages`); check(`Tin cũ hội thoại ${cv.id}`, m.status === 200 && m.data.items.length > 0);
  }
  r = await c.get('/api/home/summary'); check('Trang Tổng quan', r.status === 200);
  r = await c.get('/api/search?q=quy che'); check('Tìm kiếm toàn cục', r.status === 200);
  r = await c.get('/api/drive/stats'); check('Thống kê dung lượng drive', r.status === 200);
  process.exitCode = summary() ? 1 : 0;
})().catch((e) => { console.error('LỖI KỊCH BẢN:', e); summary(); process.exitCode = 2; });
