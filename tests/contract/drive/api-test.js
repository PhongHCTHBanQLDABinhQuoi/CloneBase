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

  // =========================================================== SOẠN THEO KHỐI, NHẮC @, NHÚNG THẺ (dòng 583)
  // Chỉ cổng Rust. Dò bằng tuyến `/blocks` — KHÔNG phải thứ đang thử sâu bên dưới (mã khối bền
  // vững, nhắc @ có kiểm quyền, thẻ nhúng giải nghĩa theo quyền người xem).
  {
    console.log('\n--- Soạn thảo theo khối, nhắc @, nhúng thẻ');
    let rk = await staff.post('/api/drive/docs', { name: 'Tài liệu theo khối', space: 'my', html: '<h1>Đề mục</h1><p>Đoạn một</p>' });
    const dk = rk.data.id;
    let bl = await staff.get(`/api/drive/docs/${dk}/blocks`);
    const laRust = bl.status === 200 && Array.isArray((bl.data || {}).blocks);
    // CANH ĐIỀU KIỆN DÒ: không phải cổng Rust thì tuyến PHẢI chưa có. Mã khác ⇒ phép dò hỏng.
    if (!laRust) check('Không phải cổng Rust: tuyến chỉ mục khối chưa có (mã khác 404 ⇒ phép dò hỏng)', [404, 501].includes(bl.status), { ma: bl.status, than: bl.data });
    if (laRust) {
      // --- mã khối: máy chủ cấp, giữ nguyên qua các lần lưu, bỏ mã trùng
      rk = await staff.put(`/api/drive/docs/${dk}/content`, { html: '<h1>Đề mục</h1><p>Đoạn một</p><p>Đoạn hai</p>' });
      check('Lưu tài liệu theo khối', rk.status === 200 && rk.data.blocks === 3, rk.data);
      bl = (await staff.get(`/api/drive/docs/${dk}/blocks`)).data;
      const ma = bl.blocks.map((b) => b.key);
      check('Mỗi khối có mã riêng, không trùng', new Set(ma).size === 3 && ma.every((k) => /^[a-z0-9]{1,16}$/.test(k)), ma);
      check('Chỉ mục khối ghi đúng loại và chữ', bl.blocks[0].type === 'h1' && bl.blocks[0].text === 'Đề mục' && bl.blocks[2].text === 'Đoạn hai', bl.blocks);
      const htmlCo = (await staff.get(`/api/drive/docs/${dk}`)).data.html;
      check('HTML lưu lại mang sẵn mã khối', new RegExp(`data-k="${ma[1]}"`).test(htmlCo), htmlCo);
      // Chèn một đoạn Ở TRÊN: mã các khối cũ phải GIỮ NGUYÊN, không đánh số lại.
      const chen = htmlCo.replace(/^<h1/, '<p>Chèn trên cùng</p><h1');
      rk = await staff.put(`/api/drive/docs/${dk}/content`, { html: chen });
      check('Chèn khối mới ở trên: lưu được', rk.status === 200 && rk.data.blocks === 4, rk.data);
      bl = (await staff.get(`/api/drive/docs/${dk}/blocks`)).data;
      const ma2 = bl.blocks.map((b) => b.key);
      check('Chèn ở trên KHÔNG làm đổi mã các khối cũ', ma.every((k) => ma2.includes(k)) && ma2.length === 4, { truoc: ma, sau: ma2 });
      check('Khối mới nhận mã khác hẳn', ma2.filter((k) => !ma.includes(k)).length === 1, ma2);
      // Người gửi tự đặt mã trùng: máy chủ cấp mã mới cho khối sau, không để hai khối chung mã.
      rk = await staff.put(`/api/drive/docs/${dk}/content`, { html: '<p data-k="zz">A</p><p data-k="zz">B</p>' });
      bl = (await staff.get(`/api/drive/docs/${dk}/blocks`)).data;
      check('Mã trùng do người gửi đặt bị tách ra', bl.blocks.length === 2 && bl.blocks[0].key !== bl.blocks[1].key, bl.blocks);
      // Mã sai dạng thì bộ làm sạch bỏ, máy chủ cấp mã hợp lệ.
      rk = await staff.put(`/api/drive/docs/${dk}/content`, { html: '<p data-k="MÃ SAI!!">A</p>' });
      bl = (await staff.get(`/api/drive/docs/${dk}/blocks`)).data;
      check('Mã khối sai dạng bị thay bằng mã hợp lệ', /^[a-z0-9]{1,16}$/.test(bl.blocks[0].key), bl.blocks);
      // Đoạn nằm trong ô bảng không thành khối riêng của tài liệu.
      rk = await staff.put(`/api/drive/docs/${dk}/content`, { html: '<table><tr><td><p>Trong ô</p></td></tr></table><p>Ngoài bảng</p>' });
      bl = (await staff.get(`/api/drive/docs/${dk}/blocks`)).data;
      check('Đoạn trong ô bảng không thành khối riêng', bl.blocks.length === 2 && bl.blocks[0].type === 'table' && /Trong ô/.test(bl.blocks[0].text), bl.blocks);

      // --- nhắc @: chỉ báo cho người XEM ĐƯỢC tài liệu, và chỉ báo MỘT lần
      const dmRieng = (await staff.post('/api/drive/docs', { name: 'Tài liệu riêng của tôi', space: 'my', html: '<p>Riêng</p>' })).data.id;
      const demTb = async (c) => ((await c.get('/api/notifications?size=100')).data.items || []).filter((x) => x.type === 'drive.mention').length;
      const truocNgoai = await demTb(mgrKt);
      rk = await staff.put(`/api/drive/docs/${dmRieng}/content`, { html: `<p>Nhờ <span data-mention="${mgrKt.user.id}">anh</span> xem giúp</p>` });
      check('Lưu tài liệu có nhắc @ người ngoài phạm vi', rk.status === 200, rk.data);
      check('Nhắc @ KHÔNG báo cho người không có quyền xem (nhắc không phải cách chia sẻ)', rk.data.mentioned.length === 0 && (await demTb(mgrKt)) === truocNgoai, rk.data.mentioned);
      // Chia sẻ rồi mới nhắc: lúc này mới được báo.
      await staff.post('/api/drive/shares', { item_type: 'file', item_id: dmRieng, user_ids: [staff2.user.id], permission: 'view' });
      const truocTrong = await demTb(staff2);
      rk = await staff.put(`/api/drive/docs/${dmRieng}/content`, { html: `<p>Nhờ <span data-mention="${staff2.user.id}">bạn</span> xem giúp</p>` });
      check('Nhắc @ người có quyền xem thì được báo', rk.data.mentioned.includes(staff2.user.id), rk.data.mentioned);
      check('Người được nhắc nhận đúng một thông báo', (await demTb(staff2)) === truocTrong + 1);
      // Lưu lại lần nữa: KHÔNG báo lại, để sửa một dấu phẩy không thành mười thông báo.
      rk = await staff.put(`/api/drive/docs/${dmRieng}/content`, { html: `<p>Nhờ <span data-mention="${staff2.user.id}">bạn</span> xem giúp nhé</p>` });
      check('Lưu lại không báo lại người đã nhắc', rk.data.mentioned.length === 0 && (await demTb(staff2)) === truocTrong + 1, rk.data.mentioned);
      bl = (await staff.get(`/api/drive/docs/${dmRieng}/blocks`)).data;
      check('Chỉ mục ghi ai đã được nhắc', bl.mentions.length === 1 && bl.mentions[0].user_id === staff2.user.id && !!bl.mentions[0].name, bl.mentions);
      // Tự nhắc mình thì không báo.
      rk = await staff.put(`/api/drive/docs/${dmRieng}/content`, { html: `<p>Tôi <span data-mention="${staff.user.id}">tự</span> ghi</p>` });
      check('Tự nhắc mình thì không báo', rk.data.mentioned.length === 0, rk.data.mentioned);
      // Mã người dùng bịa thì bộ làm sạch giữ nhưng không ai được báo.
      rk = await staff.put(`/api/drive/docs/${dmRieng}/content`, { html: '<p><span data-mention="999999">ai đó</span></p>' });
      check('Nhắc một mã người dùng không có thì không báo ai', rk.data.mentioned.length === 0, rk.data.mentioned);
      check('Nhắc @ sai dạng bị bộ làm sạch bỏ', !/data-mention/.test((await staff.put(`/api/drive/docs/${dmRieng}/content`, { html: '<p><span data-mention="abc">x</span></p>' })).data.sanitized || ''));

      // --- nhúng thẻ: giải nghĩa THEO QUYỀN của người đang xem
      rk = await staff.put(`/api/drive/docs/${dk}/content`, { html: `<p>Xem thêm:</p><div data-embed="drive_file:${dmRieng}"></div><div data-embed="lung_tung:5"></div>` });
      check('Thẻ nhúng loại lạ bị bộ làm sạch bỏ', !/lung_tung/.test((await staff.get(`/api/drive/docs/${dk}`)).data.html));
      bl = (await staff.get(`/api/drive/docs/${dk}/blocks`)).data;
      check('Thẻ nhúng giải nghĩa ra tên cho người có quyền', bl.embeds.length === 1 && bl.embeds[0].can_view === true && bl.embeds[0].title === 'Tài liệu riêng của tôi', bl.embeds);
      await staff.post('/api/drive/shares', { item_type: 'file', item_id: dk, user_ids: [mgrKt.user.id], permission: 'view' });
      const blNgoai = (await mgrKt.get(`/api/drive/docs/${dk}/blocks`)).data;
      check('Người không có quyền xem mục được nhúng thì KHÔNG thấy cả tên', blNgoai.embeds.length === 1 && blNgoai.embeds[0].can_view === false && !blNgoai.embeds[0].title, blNgoai.embeds);
      check('Thẻ nhúng trỏ mục không tồn tại thì báo không xem được', (await (async () => { await staff.put(`/api/drive/docs/${dk}/content`, { html: '<div data-embed="task:999999"></div>' }); return (await staff.get(`/api/drive/docs/${dk}/blocks`)).data; })()).embeds[0].can_view === false);
      // Quyền đọc chỉ mục: y như quyền xem tài liệu.
      check('Người ngoài phạm vi không đọc được chỉ mục khối', [403, 404].includes((await mgrKt.get(`/api/drive/docs/${dmRieng}/blocks`)).status));
      check('Khách chưa đăng nhập không đọc được chỉ mục khối', [401, 403].includes((await anon.get(`/api/drive/docs/${dk}/blocks`)).status));
    }
  }

  // =========================================================== XEM TRƯỚC WORD / EXCEL (dòng 587)
  // Chỉ cổng Rust. Dò bằng chính tuyến mới: Node chưa có `/preview` nên trả 404. Tuyến này KHÔNG
  // phải thứ đang thử sâu bên dưới (nội dung HTML dựng ra), nên không tự xác nhận lấy mình.
  {
    console.log('\n--- Xem trước Word / Excel');
    // Dựng .docx / .xlsx THẬT: tệp nén không nén (phương thức store), tự tay ghép đầu mục.
    const crcBang = (() => {
      const b = new Int32Array(256);
      for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; b[n] = c; }
      return b;
    })();
    const crc32 = (buf) => { let c = -1; for (const x of buf) c = crcBang[(c ^ x) & 0xff] ^ (c >>> 8); return (c ^ -1) >>> 0; };
    const nenStore = (muc) => {
      const cuc = []; const tt = []; let off = 0;
      for (const [ten, noi] of muc) {
        const n = Buffer.from(ten, 'utf8'); const d = Buffer.from(noi, 'utf8'); const c = crc32(d);
        const lh = Buffer.alloc(30);
        lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(0, 6); lh.writeUInt16LE(0, 8);
        lh.writeUInt32LE(c, 14); lh.writeUInt32LE(d.length, 18); lh.writeUInt32LE(d.length, 22);
        lh.writeUInt16LE(n.length, 26); lh.writeUInt16LE(0, 28);
        cuc.push(lh, n, d);
        const ch = Buffer.alloc(46);
        ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6);
        ch.writeUInt32LE(c, 16); ch.writeUInt32LE(d.length, 20); ch.writeUInt32LE(d.length, 24);
        ch.writeUInt16LE(n.length, 28); ch.writeUInt32LE(off, 42);
        tt.push(ch, n);
        off += lh.length + n.length + d.length;
      }
      const than = Buffer.concat(cuc); const tthu = Buffer.concat(tt);
      const cuoi = Buffer.alloc(22);
      cuoi.writeUInt32LE(0x06054b50, 0); cuoi.writeUInt16LE(muc.length, 8); cuoi.writeUInt16LE(muc.length, 10);
      cuoi.writeUInt32LE(tthu.length, 12); cuoi.writeUInt32LE(than.length, 16);
      return Buffer.concat([than, tthu, cuoi]);
    };
    const RELS = '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"/>';
    const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
    const docx = nenStore([
      ['[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/></Types>'],
      ['_rels/.rels', RELS],
      ['word/document.xml', `<?xml version="1.0" encoding="UTF-8"?><w:document ${W}><w:body>`
        + '<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Báo cáo tháng 5</w:t></w:r></w:p>'
        + '<w:p><w:r><w:t xml:space="preserve">Kính gửi </w:t></w:r><w:r><w:rPr><w:b/></w:rPr><w:t>Ban Giám đốc</w:t></w:r>'
        + '<w:r><w:t xml:space="preserve"> về &lt;hồ sơ&gt; &amp; tiến độ</w:t></w:r></w:p>'
        + '<w:p><w:pPr><w:numPr><w:ilvl w:val="0"/></w:numPr></w:pPr><w:r><w:t>Việc thứ nhất</w:t></w:r></w:p>'
        + '<w:p><w:pPr><w:numPr><w:ilvl w:val="0"/></w:numPr></w:pPr><w:r><w:t>Việc thứ hai</w:t></w:r></w:p>'
        + '<w:p><w:r><w:rPr><w:i/></w:rPr><w:t>Ghi chú nghiêng</w:t></w:r><w:r><w:br/></w:r><w:r><w:t>Xuống dòng</w:t></w:r></w:p>'
        + '<w:tbl><w:tr><w:tc><w:p><w:r><w:t>Cột A</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>Cột B</w:t></w:r></w:p></w:tc></w:tr>'
        + '<w:tr><w:tc><w:p><w:r><w:t>1</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>2</w:t></w:r></w:p></w:tc></w:tr></w:tbl>'
        + '<w:p><w:r><w:t>&lt;script&gt;alert(1)&lt;/script&gt;</w:t></w:r></w:p>'
        + '</w:body></w:document>'],
    ]);
    const S = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"';
    const xlsx = nenStore([
      ['[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/></Types>'],
      ['_rels/.rels', RELS],
      ['xl/workbook.xml', `<?xml version="1.0" encoding="UTF-8"?><workbook ${S}><sheets><sheet name="Tổng hợp" sheetId="1" r:id="rId1"/><sheet name="Chi tiết" sheetId="2" r:id="rId2"/></sheets></workbook>`],
      ['xl/sharedStrings.xml', `<?xml version="1.0" encoding="UTF-8"?><sst ${S} count="3" uniqueCount="3"><si><t>Họ tên</t></si><si><t>Số hồ sơ</t></si><si><t>Nguyễn Văn &amp; Bé</t></si></sst>`],
      ['xl/worksheets/sheet1.xml', `<?xml version="1.0" encoding="UTF-8"?><worksheet ${S}><sheetData>`
        + '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c></row>'
        + '<row r="2"><c r="A2" t="s"><v>2</v></c><c r="C2"><v>12</v></c></row>'
        + '<row r="3"><c r="A3" t="b"><v>1</v></c><c r="B3"><f>SUM(C2:C2)</f><v>12</v></c></row>'
        + '</sheetData></worksheet>'],
      ['xl/worksheets/sheet2.xml', `<?xml version="1.0" encoding="UTF-8"?><worksheet ${S}><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>Trang hai</t></is></c></row></sheetData></worksheet>`],
    ]);

    const upW = await staff.upload('bao-cao.docx', docx, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
    const taoW = await staff.post('/api/drive/files', { file_ids: [upW.id], space: 'my' });
    check('Đưa tệp .docx vào Tài liệu', taoW.status === 200 && taoW.data.items && taoW.data.items[0], taoW.data);
    const idW = ((taoW.data.items || [])[0] || {}).id;
    let pv = await staff.get(`/api/drive/files/${idW}/preview`);
    const laRust = pv.status === 200 && typeof (pv.data || {}).html === 'string';
    // CANH ĐIỀU KIỆN DÒ: không phải cổng Rust thì tuyến PHẢI chưa có. Mã khác nghĩa là phép dò hỏng.
    if (!laRust) check('Không phải cổng Rust: tuyến xem trước chưa có (mã khác 404 ⇒ phép dò hỏng)', [404, 501].includes(pv.status), { ma: pv.status, than: pv.data, idW });
    if (laRust) {
      const h = pv.data.html;
      check('Xem trước .docx: đề mục', /<h1>Báo cáo tháng 5<\/h1>/.test(h), h.slice(0, 200));
      check('Xem trước .docx: in đậm trong đoạn', /Kính gửi <strong>Ban Giám đốc<\/strong>/.test(h), h);
      check('Xem trước .docx: in nghiêng và xuống dòng', /<em>Ghi chú nghiêng<\/em>/.test(h) && /<br>/.test(h), h);
      check('Xem trước .docx: danh sách gạch đầu dòng', /<ul class="xt-ds"><li>Việc thứ nhất<\/li><li>Việc thứ hai<\/li><\/ul>/.test(h), h);
      check('Xem trước .docx: bảng dựng thành <table>', /<table class="xt-bang"><tr><td><p>Cột A<\/p><\/td>/.test(h), h);
      check('Xem trước .docx: dấu < > & trong tệp được che', /&lt;hồ sơ&gt; &amp; tiến độ/.test(h), h);
      check('Xem trước .docx: không để lọt thẻ script từ nội dung tệp', !/<script/i.test(h) && /&lt;script&gt;alert\(1\)/.test(h), h);
      check('Xem trước .docx: nói rõ chỉ là bản xem trước', /bản in/.test(pv.data.note || '') && pv.data.kind === 'word', pv.data.note);

      const upX = await staff.upload('so-lieu.xlsx', xlsx, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      const idX = (await staff.post('/api/drive/files', { file_ids: [upX.id], space: 'my' })).data.items[0].id;
      pv = await staff.get(`/api/drive/files/${idX}/preview`);
      check('Xem trước .xlsx trả 200', pv.status === 200 && pv.data.kind === 'excel', pv.data);
      const x = pv.data.html || '';
      check('Xem trước .xlsx: tên trang tính theo đúng thứ tự trong sổ', /<h3 class="xt-trang">Tổng hợp<\/h3>[\s\S]*<h3 class="xt-trang">Chi tiết<\/h3>/.test(x), x.slice(0, 300));
      check('Xem trước .xlsx: chuỗi dùng chung được tra đúng', /<td>Họ tên<\/td><td>Số hồ sơ<\/td>/.test(x), x);
      check('Xem trước .xlsx: dấu & trong ô được che', /Nguyễn Văn &amp; Bé/.test(x), x);
      check('Xem trước .xlsx: ô rỗng giữ chỗ nên không lệch cột', /<td>Nguyễn Văn &amp; Bé<\/td><td><\/td><td class="xt-so">12<\/td>/.test(x), x);
      check('Xem trước .xlsx: ô đúng/sai đọc ra chữ', /<td>ĐÚNG<\/td>/.test(x), x);
      check('Xem trước .xlsx: công thức hiện kết quả đã lưu trong tệp', /<td class="xt-so">12<\/td><\/tr>/.test(x), x);
      check('Xem trước .xlsx: chữ nhập thẳng trong ô cũng đọc được', /Trang hai/.test(x), x);

      // Không phải Word/Excel thì từ chối, không đoán bừa.
      const upT = await staff.upload('ghi-chu.txt', Buffer.from('xin chào', 'utf8'), 'text/plain');
      const idT = (await staff.post('/api/drive/files', { file_ids: [upT.id], space: 'my' })).data.items[0].id;
      check('Không xem trước tệp .txt', (await staff.get(`/api/drive/files/${idT}/preview`)).status === 400);
      // Tệp hỏng: báo lỗi rõ ràng chứ không vỡ máy chủ.
      const upH = await staff.upload('hong.docx', Buffer.from('day khong phai tep nen', 'utf8'), 'application/octet-stream');
      const idH = (await staff.post('/api/drive/files', { file_ids: [upH.id], space: 'my' })).data.items[0].id;
      const hong = await staff.get(`/api/drive/files/${idH}/preview`);
      check('Tệp .docx hỏng báo lỗi rõ ràng', hong.status === 400 && /hỏng|không phải/.test(hong.data.error || ''), hong.data);
      // Quyền: xem trước không nới quyền xem.
      check('Người ngoài phạm vi không xem trước được', [403, 404].includes((await mgrKt.get(`/api/drive/files/${idW}/preview`)).status));
      check('Khách chưa đăng nhập không xem trước được', [401, 403].includes((await anon.get(`/api/drive/files/${idW}/preview`)).status));
    }
  }

  process.exitCode = summary() ? 1 : 0;
})().catch((e) => { console.error('LỖI KỊCH BẢN:', e); summary(); process.exitCode = 2; });
