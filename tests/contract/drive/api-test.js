'use strict';
// Hợp đồng API phân hệ Tài liệu (drive). Chạy trên thư mục dữ liệu trống: node tests/contract/run.mjs drive
const { Client, check, summary, E } = require('../news-drive-chat/client');
const { readZip } = require(E.repoPath('server/lib/zip.js'));

(async () => {
  const U = await E.personas();
  const staff = await new Client().login(U.staff.username);     // Nhân viên HCTH
  const staff2 = await new Client().login(U.staff2.username);   // Nhân viên HCTH
  const mgrKt = await new Client().login(U.mgrKt.username);     // Phụ trách phòng KH-TC (ngoài phạm vi)
  const admin = await new Client().login('admin', E.env.ADMIN_PW);
  const anon = new Client();
  let r;

  // =========================================================== TÀI LIỆU
  console.log('\n--- Hạn mức dung lượng');
  r = await staff.get('/api/drive/quota');
  check('Xem hạn mức của tôi và phòng', r.status === 200 && r.data.user.quota_mb === 2048 && r.data.depts.length >= 1, r.data);
  r = await staff.get('/api/drive/quotas');
  check('Nhân viên không quản trị hạn mức (403)', r.status === 403);
  r = await admin.put('/api/drive/quotas', { scope: 'user', target_id: staff.user.id, quota_mb: 1 });
  check('Quản trị đặt hạn mức riêng 1 MB', r.status === 200 && r.data.quota_mb === 1, r.data);
  r = await admin.put('/api/drive/quotas', { scope: 'user', target_id: 999999, quota_mb: 1 });
  check('Người dùng không tồn tại bị từ chối (400)', r.status === 400);
  const big = await staff.upload('lon.bin', Buffer.alloc(800 * 1024, 1), 'application/octet-stream');
  r = await staff.post('/api/drive/files', { file_ids: [big.id], space: 'my' });
  check('Tải lên trong hạn mức', r.status === 200, r.data);
  const big2 = await staff.upload('lon2.bin', Buffer.alloc(400 * 1024, 2), 'application/octet-stream');
  r = await staff.post('/api/drive/files', { file_ids: [big2.id], space: 'my' });
  check('Vượt hạn mức bị chặn (413)', r.status === 413 && /hạn mức/.test(r.data.error), r.data);
  r = await staff.get('/api/drive/quota');
  check('Đã dùng hiển thị đúng (khoảng 800 KB, trên 80%)', r.data.user.used === 800 * 1024 && r.data.user.pct > 75, r.data.user);
  r = await admin.get('/api/drive/quotas');
  check('Bảng quản trị hạn mức người và phòng', r.data.users.find((u) => u.id === staff.user.id).custom === true && r.data.depts.length > 0);
  r = await admin.put('/api/drive/quotas/defaults', { user_mb: 4096, dept_mb: 30720 });
  check('Đổi hạn mức mặc định', r.status === 200 && (await staff2.get('/api/drive/quota')).data.user.quota_mb === 4096);
  await admin.put('/api/drive/quotas', { scope: 'user', target_id: staff.user.id, quota_mb: null });
  r = await staff.post('/api/drive/files', { file_ids: [big2.id], space: 'my' });
  check('Bỏ hạn mức riêng thì tải lên được', r.status === 200, r.data);

  console.log('\n--- Tài liệu soạn thảo');
  r = await staff.post('/api/drive/docs', { name: 'Dự thảo kế hoạch', space: 'my', html: '<h1>Kế hoạch</h1><p>Nội dung <b>đậm</b></p>' });
  check('Tạo tài liệu soạn thảo', r.status === 200 && r.data.id, r.data);
  const docId = r.data.id;
  r = await staff.get(`/api/drive/docs/${docId}`);
  check('Mở tài liệu: nội dung, phiên bản 1, chưa khóa', r.data.html.includes('<b>đậm</b>') && r.data.version === 1 && !r.data.lock, r.data);
  const evil = '<p>An toàn</p><script>alert(document.cookie)</script><img src=x onerror="alert(1)"><a href="javascript:alert(1)" onmouseover="x()">bấm</a><iframe src="https://evil"></iframe><table><tr><td colspan="2" style="background:url(javascript:x)">ô</td></tr></table><svg onload=alert(1)></svg><a href="https://gov.vn">ok</a>';
  r = await staff.put(`/api/drive/docs/${docId}/content`, { html: evil, rev: 1 });
  check('Lưu nội dung có mã độc: máy chủ làm sạch', r.status === 200 && r.data.sanitized !== undefined, r.data);
  r = await staff.get(`/api/drive/docs/${docId}`);
  const clean = r.data.html;
  check('Không còn script, onerror, javascript:, iframe, style, svg', !/script|onerror|onmouseover|javascript:|iframe|style=|svg|onload/i.test(clean) && clean.includes('<td colspan="2">ô</td>') && clean.includes('href="https://gov.vn"'), clean);
  check('Người sửa giữ khóa mềm', r.data.lock && r.data.lock.mine === true);
  await staff.post('/api/drive/shares', { item_type: 'file', item_id: docId, user_ids: [staff2.user.id], permission: 'edit' });
  r = await staff2.post(`/api/drive/files/${docId}/lock`);
  check('Người khác mở khi đang bị khóa: 409 kèm thông tin khóa', r.status === 409 && r.data.lock && r.data.lock.user_id === staff.user.id, r.data);
  r = await staff2.put(`/api/drive/docs/${docId}/content`, { html: '<p>Ghi đè</p>' });
  check('Người khác không lưu được khi đang bị khóa (409)', r.status === 409);
  r = await mgrKt.get(`/api/drive/docs/${docId}`);
  check('Người không được chia sẻ không mở được (403)', r.status === 403);
  r = await staff.post(`/api/drive/docs/${docId}/versions`, { note: 'Bản trình lần 1' });
  check('Lưu phiên bản thủ công', r.status === 200 && r.data.version >= 2, r.data);
  r = await staff.put(`/api/drive/docs/${docId}/content`, { html: '<p>Bản sửa tiếp</p>' });
  r = await staff.get(`/api/drive/docs/${docId}/versions`);
  check('Lịch sử phiên bản tài liệu', r.data.length >= 2, r.data.length);
  const firstV = r.data[r.data.length - 1];
  r = await staff.get(`/api/drive/docs/${docId}/versions/${firstV.id}`);
  check('Xem nội dung phiên bản cũ', r.data.html.includes('Kế hoạch'));
  r = await staff.post(`/api/drive/docs/${docId}/versions/${firstV.id}/restore`);
  check('Khôi phục phiên bản cũ', r.status === 200 && (await staff.get(`/api/drive/docs/${docId}`)).data.html.includes('Kế hoạch'));
  r = await staff.req('GET', `/api/drive/docs/${docId}/export`, undefined, { raw: true });
  const z = r.status === 200 ? readZip(r.buf) : new Map();
  check('Xuất .docx đủ 3 phần tối giản, có nội dung', z.has('[Content_Types].xml') && z.has('_rels/.rels') && z.has('word/document.xml') && z.get('word/document.xml').toString().includes('Kế hoạch'), [...z.keys()]);
  r = await staff.post(`/api/drive/files/${docId}/unlock`);
  check('Mở khóa khi rời trình soạn', r.status === 200);
  r = await staff2.post(`/api/drive/files/${docId}/lock`);
  check('Sau khi mở khóa người khác sửa được', r.status === 200 && r.data.lock.mine === true);
  r = await staff2.put(`/api/drive/docs/${docId}/content`, { html: '<p>Nhân viên 2 sửa</p>' });
  check('Người được chia sẻ quyền sửa lưu được', r.status === 200);
  await staff2.post(`/api/drive/files/${docId}/unlock`);
  r = await staff.put(`/api/drive/docs/${docId}/content`, { html: '<p>x</p>', rev: 1 });
  check('Lưu với phiên lưu cũ sau khi người khác sửa: 409', r.status === 409, r.data);
  r = await staff.post(`/api/drive/files/${docId}/versions`, { file_id: big.id });
  check('Tài liệu soạn thảo không nhận tệp làm phiên bản (400)', r.status === 400);

  console.log('\n--- Sửa trực tiếp .txt, .md, .csv');
  const csv = await staff.upload('danh-sach.csv', Buffer.from('\ufeffHọ tên,Phòng\nAn,HCTH\n'), 'text/csv');
  r = await staff.post('/api/drive/files', { file_ids: [csv.id], space: 'my' });
  const csvId = r.data.items[0].id;
  r = await staff.get(`/api/drive/files/${csvId}/text`);
  check('Đọc nội dung CSV (bỏ BOM)', r.data.text.startsWith('Họ tên') && r.data.bom === true && r.data.can_edit, r.data);
  r = await staff.put(`/api/drive/files/${csvId}/text`, { text: 'Họ tên,Phòng\nAn,HCTH\nBình,KHTC\n', bom: true, note: 'Thêm dòng', version: 1 });
  check('Lưu CSV tạo phiên bản 2', r.data.version === 2, r.data);
  r = await staff.get(`/api/drive/files/${csvId}`);
  check('Chi tiết tệp: 2 phiên bản, có thể sửa trực tiếp', r.data.versions.length === 2 && r.data.text_editable === true);
  r = await staff2.get(`/api/drive/files/${csvId}/text`);
  check('Người không có quyền không đọc được (403)', r.status === 403);
  r = await staff.put(`/api/drive/files/${csvId}/text`, { text: 'x', version: 1 });
  check('Lưu dựa trên phiên bản cũ bị từ chối (409)', r.status === 409);
  r = await staff.get(`/api/drive/files/${r.status && (await staff.get('/api/drive/list?space=my')).data.files.find((f) => f.name === 'lon.bin').id}/text`);
  check('Tệp không phải văn bản không sửa trực tiếp (400)', r.status === 400);

  console.log('\n--- Sao chép thư mục, liên kết, yêu thích, gần đây');
  r = await staff.post('/api/drive/folders', { name: 'Hồ sơ dự án', space: 'my' });
  const fA = r.data.id;
  r = await staff.post('/api/drive/folders', { name: 'Con', parent_id: fA });
  const fB = r.data.id;
  const inner = await staff.upload('bien-ban.txt', Buffer.from('Biên bản'), 'text/plain');
  await staff.post('/api/drive/files', { file_ids: [inner.id], folder_id: fB });
  await staff.post('/api/drive/docs', { name: 'Ghi chú', folder_id: fA, html: '<p>ghi chú</p>' });
  r = await staff.post('/api/drive/copy', { items: [{ type: 'folder', id: fA }], space: 'my' });
  check('Sao chép thư mục cả cây (2 thư mục, 2 tệp)', r.status === 200 && r.data.folders === 2 && r.data.files === 2, r.data);
  r = await staff.get('/api/drive/list?space=my');
  const copyF = r.data.folders.find((x) => x.name === 'Hồ sơ dự án (2)');
  check('Bản sao có tên không trùng', !!copyF, r.data.folders.map((x) => x.name));
  r = await staff.post('/api/drive/copy', { items: [{ type: 'folder', id: fA }], folder_id: fB });
  check('Không sao chép thư mục vào chính thư mục con (400)', r.status === 400);
  r = await mgrKt.post('/api/drive/copy', { items: [{ type: 'folder', id: fA }], space: 'my' });
  check('Không sao chép thư mục không được xem (403)', r.status === 403);
  r = await staff.post('/api/drive/favorites', { item_type: 'folder', item_id: fA });
  check('Thêm thư mục vào Yêu thích', r.data.favorite === true);
  r = await staff.get('/api/drive/list?space=favorites');
  check('Mục Yêu thích', r.data.folders.some((x) => x.id === fA && x.favorite));
  r = await mgrKt.post('/api/drive/favorites', { item_type: 'folder', item_id: fA });
  check('Không yêu thích mục không được xem (403)', r.status === 403);
  await staff.get(`/api/drive/list?folder=${fB}`);
  await staff.get(`/api/drive/files/${csvId}`);
  r = await staff.get('/api/drive/list?space=recent');
  check('Mục Mới xem gần đây có thư mục và tệp vừa mở', r.data.folders.some((x) => x.id === fB) && r.data.files.some((x) => x.id === csvId) && r.data.files[0].link, r.data);
  r = await staff.get(`/api/drive/list?folder=${fA}`);
  check('Danh sách thư mục đánh dấu yêu thích, loại tài liệu soạn thảo', r.data.folder.favorite === true && r.data.files.some((f) => f.kind === 'doc'));

  console.log('\n--- Di chuyển, thùng rác, chia sẻ, kiểm quyền từng đối tượng');
  r = await anon.get('/api/drive/list?space=my');
  check('Chưa đăng nhập bị chặn (401)', r.status === 401, r.status);
  r = await staff.req('POST', '/api/drive/folders', { name: 'Thiếu header', space: 'my' }, { headers: { 'X-Requested-With': '' } });
  check('Lệnh ghi thiếu X-Requested-With bị chặn (403)', r.status === 403, r.status);
  const src = (await staff.post('/api/drive/folders', { name: 'Nguồn', space: 'my' })).data.id;
  const dst = (await staff.post('/api/drive/folders', { name: 'Đích', space: 'my' })).data.id;
  r = await staff.put(`/api/drive/folders/${src}`, { name: 'Nguồn đổi tên', description: 'mô tả' });
  check('Đổi tên thư mục', r.status === 200, r.data);
  r = await staff.put(`/api/drive/folders/${src}`, { name: 'Đích' });
  check('Đổi tên trùng bị chặn (409)', r.status === 409, r.data);
  r = await mgrKt.put(`/api/drive/folders/${src}`, { name: 'x' });
  check('Người ngoài không sửa được thư mục (403)', r.status === 403);
  r = await staff.post('/api/drive/move', { items: [{ type: 'folder', id: src }], folder_id: dst });
  check('Di chuyển thư mục', r.status === 200 && r.data.moved === 1, r.data);
  r = await staff.post('/api/drive/move', { items: [{ type: 'folder', id: dst }], folder_id: src });
  check('Không di chuyển vào thư mục con của chính nó (400)', r.status === 400, r.data);
  r = await staff.post('/api/drive/shares', { item_type: 'folder', item_id: dst, user_ids: [staff2.user.id], permission: 'view' });
  check('Chia sẻ quyền xem', r.status === 200 && r.data.count === 1, r.data);
  r = await staff2.get(`/api/drive/folders/${src}`);
  check('Quyền chia sẻ kế thừa xuống thư mục con', r.status === 200, r.data);
  r = await staff2.put(`/api/drive/folders/${src}`, { name: 'x' });
  check('Quyền xem không sửa được (403)', r.status === 403);
  r = await staff.get(`/api/drive/shares?item_type=folder&item_id=${dst}`);
  const shares = r.data.direct;
  const sid = Array.isArray(shares) && shares[0] && shares[0].id;
  check('Danh sách chia sẻ', !!sid, r.data);
  r = await staff.put(`/api/drive/shares/${sid}`, { permission: 'edit' });
  check('Đổi quyền chia sẻ thành Chỉnh sửa', r.status === 200 && (await staff2.put(`/api/drive/folders/${src}`, { name: 'Đổi bởi người được chia sẻ' })).status === 200, r.data);
  r = await staff.del(`/api/drive/shares/${sid}`);
  check('Thu hồi chia sẻ: mất quyền', r.status === 200 && (await staff2.get(`/api/drive/folders/${src}`)).status === 403, r.data);
  r = await staff.post('/api/drive/trash', { items: [{ type: 'folder', id: dst }] });
  check('Chuyển vào thùng rác', r.status === 200 && r.data.count === 1, r.data);
  r = await staff.put(`/api/drive/folders/${src}`, { name: 'x' });
  check('Không sửa mục nằm trong thùng rác (400)', r.status === 400, r.data);
  r = await mgrKt.post('/api/drive/purge', { items: [{ type: 'folder', id: dst }] });
  check('Người ngoài không xóa vĩnh viễn được (403)', r.status === 403, r.data);
  r = await staff.post('/api/drive/restore', { items: [{ type: 'folder', id: dst }] });
  check('Khôi phục từ thùng rác', r.status === 200 && (await staff.get(`/api/drive/folders/${src}`)).status === 200, r.data);
  r = await staff.post('/api/drive/purge', { items: [{ type: 'folder', id: dst }] });
  check('Chưa ở thùng rác thì không xóa vĩnh viễn (400)', r.status === 400, r.data);
  await staff.post('/api/drive/trash', { items: [{ type: 'folder', id: dst }] });
  r = await staff.post('/api/drive/purge', { items: [{ type: 'folder', id: dst }] });
  check('Xóa vĩnh viễn', r.status === 200 && (await staff.get(`/api/drive/folders/${dst}`)).status === 404, r.data);

  console.log('\n--- Thùng rác theo quyền hiện tại; lời lỗi không lộ tên mục');
  const NO_RIGHT = 'Bạn không có quyền với mục đã chọn';
  const kin = (await staff.post('/api/drive/folders', { name: 'Riêng tư thử quyền', space: 'my' })).data.id;
  r = await mgrKt.post('/api/drive/copy', { items: [{ type: 'folder', id: kin }], space: 'my' });
  check('Sao chép mục không được xem: 403, lời lỗi không kèm tên', r.status === 403 && r.data.error === NO_RIGHT, r.data);
  r = await mgrKt.post('/api/drive/purge', { items: [{ type: 'folder', id: kin }] });
  check('Xóa vĩnh viễn mục không có quyền (chưa ở thùng rác): 403, lời lỗi không kèm tên', r.status === 403 && r.data.error === NO_RIGHT, r.data);
  await staff.post('/api/drive/shares', { item_type: 'folder', item_id: kin, user_ids: [staff2.user.id], permission: 'edit' });
  const guestSub = (await staff2.post('/api/drive/folders', { name: 'Khách tạo', parent_id: kin })).data.id;
  r = await staff2.post('/api/drive/trash', { items: [{ type: 'folder', id: guestSub }] });
  check('Người được chia sẻ quyền sửa xóa mục mình tạo vào thùng rác', r.status === 200 && r.data.count === 1, r.data);
  r = await staff2.get('/api/drive/list?space=trash');
  check('Còn chia sẻ: thấy mục trong thùng rác, được khôi phục và xóa vĩnh viễn', r.status === 200 && r.data.folders.some((x) => x.id === guestSub && x.can.restore && x.can.purge), r.data.folders);
  const kinShare = (await staff.get(`/api/drive/shares?item_type=folder&item_id=${kin}`)).data.direct[0].id;
  await staff.del(`/api/drive/shares/${kinShare}`);
  r = await staff2.get('/api/drive/list?space=trash');
  check('Bị gỡ chia sẻ: không còn thấy mục trong thùng rác', r.status === 200 && !r.data.folders.some((x) => x.id === guestSub), r.data.folders);
  r = await staff2.post('/api/drive/restore', { items: [{ type: 'folder', id: guestSub }] });
  check('Bị gỡ chia sẻ: không khôi phục được (403), lời lỗi không kèm tên', r.status === 403 && r.data.error === NO_RIGHT, r.data);
  r = await staff2.post('/api/drive/purge', { items: [{ type: 'folder', id: guestSub }] });
  check('Bị gỡ chia sẻ: không xóa vĩnh viễn được (403), lời lỗi không kèm tên', r.status === 403 && r.data.error === NO_RIGHT, r.data);
  r = await staff2.post('/api/drive/purge', { all: true });
  check('Bị gỡ chia sẻ: dọn sạch thùng rác không đụng mục đã mất quyền', r.status === 200 && (await staff.get(`/api/drive/folders/${guestSub}`)).status === 200, r.data);
  r = await staff.get('/api/drive/list?space=trash');
  check('Chủ không gian vẫn thấy mục, được khôi phục và xóa vĩnh viễn', r.status === 200 && r.data.folders.some((x) => x.id === guestSub && x.can.restore && x.can.purge), r.data.folders);
  r = await staff.post('/api/drive/purge', { items: [{ type: 'folder', id: guestSub }] });
  check('Chủ không gian xóa vĩnh viễn mục do người khác tạo', r.status === 200 && r.data.count === 1, r.data);
  await staff.post('/api/drive/trash', { items: [{ type: 'folder', id: kin }] });
  await staff.post('/api/drive/purge', { items: [{ type: 'folder', id: kin }] });
  for (const p of ['spaces', 'tree?space=my', 'targets', 'search?q=ke+hoach', 'stats', 'list?space=shared', 'list?space=trash', 'list?space=org', 'list?space=dept']) {
    r = await staff.get(`/api/drive/${p}`);
    check(`GET /api/drive/${p}`, r.status === 200, r.data);
  }

  // --- Tải lên cả thư mục (tuyến riêng của bản Rust; Node chưa có ⇒ tự bỏ qua)
  // Khóa đúng điểm dễ sai nhất: gọi LẠI cùng đường dẫn phải DÙNG LẠI cây cũ, không đẻ ra "A (2)".
  console.log('\n--- Tải lên cả thư mục');
  {
    const probe = await staff.post('/api/drive/folders/path', { path: 'BaoCao/2026/quy1', space: 'my' });
    if (probe.status === 404) {
      console.log('  [bỏ qua] bản này chưa có tuyến tạo cây thư mục theo đường dẫn');
    } else {
      check('Tạo cây thư mục theo đường dẫn', probe.status === 200 && probe.data.path === 'BaoCao/2026/quy1' && probe.data.created.length === 3 && probe.data.id > 0, probe.data);
      const lai = await staff.post('/api/drive/folders/path', { path: 'BaoCao/2026/quy1', space: 'my' });
      check('Gọi lại cùng đường dẫn: DÙNG LẠI cây cũ, không tạo thêm', lai.status === 200 && lai.data.id === probe.data.id && lai.data.created.length === 0, lai.data);
      const them = await staff.post('/api/drive/folders/path', { path: 'BaoCao/2026/quy2', space: 'my' });
      check('Nhánh mới chỉ tạo đúng cấp còn thiếu', them.status === 200 && them.data.created.length === 1 && them.data.id !== probe.data.id, them.data);
      const hoa = await staff.post('/api/drive/folders/path', { path: 'baocao/2026/quy1', space: 'my' });
      check('Không phân biệt hoa thường: vẫn ra đúng thư mục cũ', hoa.status === 200 && hoa.data.id === probe.data.id && hoa.data.created.length === 0, hoa.data);
      // Tệp tải vào phải nằm đúng trong thư mục lá, không rơi về gốc.
      const f = await staff.upload('bc-quy1.txt', Buffer.from('noi dung'), 'text/plain');
      const dat = await staff.post('/api/drive/files', { file_ids: [f.id], folder_id: probe.data.id });
      const ds = await staff.get(`/api/drive/list?folder=${probe.data.id}`);
      check('Tệp nằm đúng trong thư mục lá của đường dẫn', dat.status === 200 && ds.status === 200 && ds.data.files.some((x) => x.name === 'bc-quy1.txt'), { dat: dat.data, files: ds.data.files });
      for (const [nhan, body] of [['rỗng', { path: '   ', space: 'my' }], ['leo cấp trên', { path: 'a/../b', space: 'my' }], ['quá sâu', { path: Array.from({ length: 11 }, (_, i) => `c${i}`).join('/'), space: 'my' }]]) {
        const x = await staff.post('/api/drive/folders/path', body);
        check(`Đường dẫn ${nhan} bị từ chối (400)`, x.status === 400, x.data);
      }
      const ngoai = await mgrKt.post('/api/drive/folders/path', { path: 'Len/Lut', parent_id: probe.data.id });
      check('Người ngoài phạm vi không tạo được cây trong thư mục của người khác', ngoai.status === 403 || ngoai.status === 404, ngoai.data);
    }
  }

  process.exitCode = summary() ? 1 : 0;
})().catch((e) => { console.error('LỖI KỊCH BẢN:', e); summary(); process.exitCode = 2; });
