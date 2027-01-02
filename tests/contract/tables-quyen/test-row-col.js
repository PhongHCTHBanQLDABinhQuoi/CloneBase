// Quyền cấp DÒNG (luật theo giá trị trường) và cấp CỘT (không thấy / chỉ xem / sửa) của Bảng dữ liệu.
// Hai lớp quyền này CHỈ CÓ ở bản Rust, nên bộ kiểm tự bỏ qua khi chạy vào Node (nhận biết qua /health).
const { ok, section, summary, Client, E, BASE } = require('../tables-automation/lib');
const NEWPW = E.env.TEST_PW;
const ADMINPW = E.env.ADMIN_PW;
const DEFPW = E.env.DEFAULT_PW;

(async () => {
  // Node cũng trả 200 cho /health (trang tĩnh), nên phải xét nội dung: chỉ cổng Rust báo khóa `sqlite`.
  const health = await fetch(`${BASE}/health`).then((r) => r.json()).catch(() => null);
  // CANH PHÉP DÒ: ở lượt cổng Rust mà phép dò trượt thì cả TỆP này im lặng bỏ qua trong khi cổng
  // vẫn báo ĐẠT — sai nguy hiểm nhất, vì đây là bộ kiểm quyền cấp dòng/cột.
  ok(E.LA_RUST !== true || !!(health && health.sqlite !== undefined), 'Ở lượt cổng Rust thì bộ kiểm quyền dòng/cột BẮT BUỘC phải chạy', { health, leg: process.env.CONTRACT_LEG });
  if (!health || health.sqlite === undefined) {
    console.log('  BỎ QUA  máy chủ này không phải cổng Rust');
    return summary();
  }
  const PS = await E.personas();
  await new Client('admin').login('admin', ADMINPW, NEWPW);
  const chu = await new Client('chu').login(PS.staff.username, DEFPW, NEWPW);    // quản lý bảng (HCTH)
  const tp = await new Client('tp').login(PS.mgr.username, DEFPW, NEWPW);        // biên tập (HCTH)
  const kh = await new Client('kh').login(PS.mgrKt.username, DEFPW, NEWPW);      // biên tập (KHTC)
  const xem = await new Client('xem').login(PS.staff2.username, DEFPW, NEWPW);   // chỉ xem (HCTH)
  const depts = (await chu.get('/api/directory/departments')).data;
  const tenPhong = (id) => depts.find((d) => d.id === id).name;
  const HC = tenPhong(PS.mgr.department_id);
  const KH = tenPhong(PS.mgrKt.department_id);
  const k = (id) => `c${id}`;
  const enc = (v) => encodeURIComponent(JSON.stringify(v));

  section('Dựng bảng');
  const T = (await chu.post('/api/tables', { name: 'Bảng dùng chung nhiều phòng' })).data.id;
  const ten = (await chu.get(`/api/tables/${T}`)).data.columns[0].id;
  const cot = async (t, c) => (await chu.post(`/api/tables/${t}/columns`, c)).data.id;
  const cPB = await cot(T, { name: 'Phòng ban', type: 'select', options: { choices: [HC, KH] } });
  const cLuong = await cot(T, { name: 'Lương', type: 'currency', options: { acl: { editor: 'read', viewer: 'hidden' } } });
  const cMat = await cot(T, { name: 'Ghi chú riêng', type: 'text', options: { acl: { editor: 'hidden', viewer: 'hidden' } } });
  const cTep = await cot(T, { name: 'Hồ sơ riêng', type: 'file', options: { acl: { editor: 'read', viewer: 'hidden' } } });
  const cPT = await cot(T, { name: 'Phụ trách', type: 'user' });
  let r = await chu.put(`/api/tables/${T}/members`, { members: [
    { kind: 'user', ref_id: PS.mgr.id, role: 'editor' }, { kind: 'user', ref_id: PS.mgrKt.id, role: 'editor' }, { kind: 'user', ref_id: PS.staff2.id, role: 'viewer' },
  ] });
  ok(r.status === 200 && cPB && cLuong && cMat && cTep && cPT, 'tạo bảng, cột có quyền, thành viên', r.data);

  const upload = async (name, body) => {
    const fd = new FormData();
    fd.append('files', new Blob([body], { type: 'application/pdf' }), name);
    return (await chu.req('POST', '/api/files', undefined, { form: fd })).data[0].id;
  };
  const F1 = await upload('hcth.pdf', '%PDF-1.4 hcth');
  const F2 = await upload('khtc.pdf', '%PDF-1.4 khtc');
  const them = async (name, pb, luong, mat, extra = {}) => (await chu.post(`/api/tables/${T}/records`, { data: { [k(ten)]: name, [k(cPB)]: pb, [k(cLuong)]: luong, [k(cMat)]: mat, ...extra } })).data.id;
  const H1 = await them('Alpha hcth', HC, 111, 'matmaalpha', { [k(cTep)]: [F1], [k(cPT)]: PS.mgr.id });
  const H2 = await them('Beta hcth', HC, 222, 'matmabeta');
  const H3 = await them('Gamma hcth', HC, 333, 'matmagamma');
  const K1 = await them('Delta khtc', KH, 1000, 'matmadelta', { [k(cTep)]: [F2], [k(cPT)]: PS.mgrKt.id });
  const K2 = await them('Epsilon khtc', KH, 2000, 'matmaepsilon');
  ok([H1, H2, H3, K1, K2].every(Boolean), 'thêm 5 bản ghi của hai phòng');

  const list = async (c, qs = '', t = T) => (await c.get(`/api/tables/${t}/records${qs}`)).data;
  const timChung = async (c, q) => JSON.stringify((await c.get(`/api/search?q=${encodeURIComponent(q)}`)).data);
  const link = (id) => `/tables/${T}?record=${id}`;

  section('Chưa đặt luật dòng: như cũ');
  r = await chu.get(`/api/tables/${T}/row-rules`);
  ok(r.status === 200 && Array.isArray(r.data.rules) && r.data.rules.length === 0, 'bảng mới chưa có luật', r.data);
  ok((await list(kh)).total === 5 && (await list(xem)).total === 5, 'mọi thành viên thấy đủ 5 dòng');
  r = await kh.get(`/api/tables/${T}`);
  ok(r.data.record_count === 5 && r.data.row_restricted === undefined, 'phản hồi bảng không thêm trường khi không có luật', r.data.record_count);

  section('Cột: thấy mà không sửa');
  r = await tp.get(`/api/tables/${T}/records/${H1}`);
  ok(r.data.data[k(cLuong)] === 111, 'biên tập thấy giá trị cột chỉ xem', r.data.data);
  r = await tp.put(`/api/tables/${T}/records/${H1}`, { data: { [k(cLuong)]: 999 } });
  ok(r.status === 403, 'biên tập không sửa được cột chỉ xem', r.status);
  r = await tp.post(`/api/tables/${T}/records`, { data: { [k(ten)]: 'x', [k(cLuong)]: 5 } });
  ok(r.status === 403, 'không ghi cột chỉ xem khi thêm bản ghi', r.status);
  r = await tp.post(`/api/tables/${T}/import`, { mapping: [ten, cLuong], rows: [['Nhập thử', '7']], dry_run: false });
  const nhap = (await list(chu, `?q=${encodeURIComponent('Nhập thử')}`)).records[0];
  ok(r.status === 200 && nhap && nhap.data[k(cLuong)] === undefined, 'nhập dữ liệu không ghi được cột chỉ xem', nhap && nhap.data);
  await chu.del(`/api/tables/${T}/records/${nhap.id}`);
  r = await tp.del(`/api/files/${F1}`);
  ok(r.status === 403, 'không xóa được tệp nằm ở cột chỉ xem', r.status);

  section('Cột: không thấy, kể cả qua đường vòng');
  r = await list(xem);
  ok(r.records.every((x) => x.data[k(cLuong)] === undefined && x.data[k(cMat)] === undefined), 'danh sách không có cột ẩn');
  r = await xem.get(`/api/tables/${T}`);
  ok(!r.data.columns.some((c) => [cLuong, cMat, cTep].includes(c.id)), 'khai báo cột không lộ cột ẩn');
  ok((await list(xem, '?q=matmaalpha')).total === 0, 'tìm trong bảng không khớp giá trị cột ẩn');
  r = await list(xem, `?filters=${enc([{ col: k(cLuong), op: 'gt', value: 500 }])}`);
  ok(r.total === 5, 'lọc theo cột ẩn bị bỏ qua', r.total);
  r = await xem.get(`/api/tables/${T}/summary?fields=${k(cLuong)}:sum&group=${k(cMat)}`);
  ok(r.data.values[k(cLuong)] === undefined && r.data.groups === undefined, 'tổng và nhóm theo cột ẩn không trả gì', r.data);
  r = await xem.get(`/api/tables/${T}/export`);
  ok(!/Lương|Ghi chú riêng|matmaalpha|1000/.test(r.data), 'kết xuất không có cột ẩn', String(r.data).slice(0, 200));
  ok(!(await timChung(xem, 'matmaalpha')).includes(link(H1)), 'tìm kiếm chung không khớp giá trị cột ẩn');
  ok((await timChung(chu, 'matmaalpha')).includes(link(H1)), 'người quản lý vẫn tìm ra theo cột đó');
  ok((await timChung(xem, 'Alpha hcth')).includes(link(H1)), 'người xem vẫn tìm ra theo cột được xem');
  r = await xem.get(`/api/files/${F1}`);
  ok(r.status === 403, 'không tải được tệp của cột ẩn', r.status);
  r = await xem.get(`/api/files?entity=tables_record&entity_id=${H1}`);
  ok(r.status === 200 && !r.data.some((f) => f.id === F1), 'danh sách tệp không liệt kê tệp của cột ẩn', r.data);

  section('Lịch sử của cột ẩn đã xóa');
  const cTam = await cot(T, { name: 'Cột tạm kín', type: 'text', options: { acl: { viewer: 'hidden' } } });
  await chu.put(`/api/tables/${T}/records/${H2}`, { data: { [k(cTam)]: 'vetkin' } });
  await chu.del(`/api/tables/${T}/columns/${cTam}`);
  ok(JSON.stringify((await chu.get(`/api/tables/${T}/records/${H2}`)).data.history).includes('vetkin'), 'đối chứng: lịch sử của người quản lý vẫn còn giá trị đó');
  r = await xem.get(`/api/tables/${T}/records/${H2}`);
  ok(r.status === 200 && !JSON.stringify(r.data.history).includes('vetkin'), 'lịch sử không lộ giá trị cột ẩn đã xóa', r.data.history);

  section('Đặt luật dòng');
  const luatPhong = [{ roles: ['viewer', 'editor'], match: 'all', when: [{ col: k(cPB), op: 'eq', value: '$my_dept' }] }];
  r = await tp.put(`/api/tables/${T}/row-rules`, { rules: luatPhong });
  ok(r.status === 403, 'biên tập không đặt được luật', r.status);
  r = await tp.get(`/api/tables/${T}/row-rules`);
  ok(r.status === 403, 'biên tập không đọc được luật', r.status);
  r = await chu.put(`/api/tables/${T}/row-rules`, { rules: [{ roles: ['viewer'], when: [{ col: k(cLuong), op: 'eq', value: '1' }] }] });
  ok(r.status === 400, 'luật trên cột kiểu không hỗ trợ bị từ chối', r.data);
  r = await chu.put(`/api/tables/${T}/row-rules`, { rules: [{ roles: ['manager'], when: [{ col: k(cPB), op: 'eq', value: HC }] }] });
  ok(r.status === 400, 'không đặt luật cho người quản lý', r.data);
  r = await chu.put(`/api/tables/${T}/row-rules`, { rules: luatPhong });
  ok(r.status === 200 && r.data.rules.length === 1, 'quản lý lưu luật "chỉ thấy dòng của phòng mình"', r.data);

  section('Dòng: lọc theo giá trị trường');
  ok((await list(chu)).total === 5, 'quản lý vẫn thấy đủ');
  r = await list(kh);
  ok(r.total === 2 && r.records.every((x) => x.data[k(cPB)] === KH), 'phòng KHTC chỉ thấy 2 dòng của mình', r.total);
  ok((await list(tp)).total === 3 && (await list(xem)).total === 3, 'người phòng HCTH thấy 3 dòng');
  const H4 = await them('Zeta hcth', HC, 444, 'matmazeta');
  ok((await list(tp)).total === 4 && (await list(kh)).total === 2, 'dòng mới thêm tự vào đúng phạm vi, không cần sửa luật');

  section('Dòng: không rò qua đường vòng');
  r = await kh.get(`/api/tables/${T}`);
  ok(r.data.record_count === 2 && r.data.row_restricted === true, 'số dòng của bảng chỉ đếm dòng được xem', r.data.record_count);
  r = (await kh.get('/api/tables')).data.find((t) => t.id === T);
  ok(r && r.record_count === 2, 'số dòng ở danh sách bảng cũng vậy', r && r.record_count);
  r = await kh.get(`/api/tables/${T}/summary?fields=${k(cLuong)}:sum,${k(ten)}:count&group=${k(cPB)}`);
  ok(r.data.total === 2 && r.data.values[k(cLuong)].value === 3000, 'đếm và tổng chỉ tính dòng được xem', r.data);
  ok(r.data.groups.length === 1 && r.data.groups[0].value === KH && r.data.groups[0].count === 2, 'nhóm không lộ phòng khác', r.data.groups);
  r = await list(kh, `?sort=${enc([{ col: k(cLuong), dir: 'asc' }])}&size=1`);
  ok(r.total === 2 && r.records[0].id === K1, 'sắp xếp và phân trang chỉ trong phạm vi', r.records[0]);
  ok((await list(kh, `?filters=${enc([{ col: k(cPB), op: 'eq', value: HC }])}`)).total === 0, 'lọc theo phòng khác ra rỗng');
  ok((await list(kh, `?filters=${enc([{ col: k(cPB), op: 'eq', value: HC }, { col: k(cPB), op: 'eq', value: KH }])}&match=any`)).total === 2, 'lọc kiểu "một trong" không mở rộng phạm vi');
  ok((await list(kh, '?q=Alpha')).total === 0, 'tìm trong bảng không ra dòng ngoài phạm vi');
  ok(!(await timChung(kh, 'Alpha hcth')).includes(link(H1)), 'tìm kiếm chung không ra dòng ngoài phạm vi');
  ok((await timChung(kh, 'Delta khtc')).includes(link(K1)), 'tìm kiếm chung vẫn ra dòng trong phạm vi');
  r = await kh.get(`/api/tables/${T}/export`);
  ok(/Delta khtc/.test(r.data) && !/Alpha|Beta|Gamma|Zeta/.test(r.data), 'kết xuất chỉ có dòng được xem', String(r.data).slice(0, 300));
  r = await kh.get(`/api/tables/${T}/options`);
  ok(r.data.length === 2 && r.data.every((x) => [K1, K2].includes(x.id)), 'danh sách chọn liên kết chỉ có dòng được xem', r.data);
  r = await kh.get(`/api/tables/${T}/options?q=${H1}`);
  ok(!r.data.some((x) => x.id === H1), 'tra theo mã dòng ngoài phạm vi không ra', r.data);
  ok((await kh.get(`/api/tables/${T}/records/${H1}`)).status === 404, 'mở dòng ngoài phạm vi trả 404');
  ok((await kh.put(`/api/tables/${T}/records/${H1}`, { data: { [k(ten)]: 'đổi' } })).status === 404, 'sửa dòng ngoài phạm vi trả 404');
  ok((await kh.del(`/api/tables/${T}/records/${H1}`)).status === 404, 'xóa dòng ngoài phạm vi trả 404');
  r = await kh.post(`/api/tables/${T}/records/bulk-delete`, { ids: [H1, H2] });
  ok(r.status === 200 && r.data.deleted === 0 && (await list(chu)).total === 6, 'xóa hàng loạt không đụng dòng ngoài phạm vi', r.data);
  await chu.del(`/api/tables/${T}/records/${H3}`);
  ok((await list(kh, '?trash=1')).total === 0 && (await list(tp, '?trash=1')).total >= 1, 'thùng rác cũng lọc theo phạm vi');
  ok((await kh.post(`/api/tables/${T}/records/${H3}/restore`)).status === 404, 'không khôi phục được dòng ngoài phạm vi');
  ok((await kh.get(`/api/tables/${T}`)).data.trash_count === 0, 'số dòng trong thùng rác cũng lọc');

  section('Dòng: tệp và bình luận của bản ghi');
  ok((await kh.get(`/api/files/${F1}`)).status === 403, 'không tải được tệp của dòng ngoài phạm vi');
  ok((await kh.get(`/api/files?entity=tables_record&entity_id=${H1}`)).status === 403, 'không liệt kê được tệp của dòng ngoài phạm vi');
  ok((await kh.get(`/api/files/${F2}`)).status === 200, 'tệp của dòng trong phạm vi vẫn tải được');
  r = await chu.post('/api/comments', { entity: 'tables_record', entity_id: H1, body: 'binhluankin' });
  ok(r.status === 200, 'quản lý bình luận vào dòng', r.data);
  r = await kh.get(`/api/comments?entity=tables_record&entity_id=${H1}`);
  ok(r.status === 403 && !JSON.stringify(r.data).includes('binhluankin'), 'không đọc được bình luận của dòng ngoài phạm vi', r.status);
  r = await kh.post('/api/comments', { entity: 'tables_record', entity_id: H1, body: 'chen vào' });
  ok(r.status === 403, 'không bình luận được vào dòng ngoài phạm vi', r.status);
  ok((await kh.get(`/api/comments?entity=tables_record&entity_id=${K1}`)).status === 200, 'bình luận của dòng trong phạm vi vẫn đọc được');

  section('Dòng: ghi không được đẩy dữ liệu ra ngoài phạm vi');
  r = await kh.post(`/api/tables/${T}/records`, { data: { [k(ten)]: 'gài sang', [k(cPB)]: HC } });
  ok(r.status === 403, 'không thêm dòng cho phòng khác', r.status);
  r = await kh.put(`/api/tables/${T}/records/${K2}`, { data: { [k(cPB)]: HC } });
  ok(r.status === 403, 'không chuyển dòng sang phòng khác', r.status);
  r = await kh.post(`/api/tables/${T}/import`, { mapping: [ten, cPB], rows: [['nhập sang', HC], ['nhập đúng', KH]], dry_run: true });
  ok(r.status === 200 && r.data.valid === 1 && r.data.error_count === 1, 'nhập dữ liệu báo lỗi dòng ngoài phạm vi', r.data);
  r = await kh.post(`/api/tables/${T}/records`, { data: { [k(ten)]: 'Eta khtc', [k(cPB)]: KH } });
  ok(r.status === 200, 'thêm dòng của phòng mình được', r.data);

  section('Dòng: qua bảng liên kết');
  const T2 = (await chu.post('/api/tables', { name: 'Bảng tham chiếu' })).data.id;
  const ten2 = (await chu.get(`/api/tables/${T2}`)).data.columns[0].id;
  const cLK = await cot(T2, { name: 'Hồ sơ gốc', type: 'link', options: { table_id: T, lookup_cols: [cPB] } });
  const cTC = await cot(T2, { name: 'Tra lương', type: 'lookup', options: { link_col: cLK, target_col: cLuong } });
  const cTH = await cot(T2, { name: 'Tổng lương', type: 'rollup', options: { link_col: cLK, target_col: cLuong, agg: 'sum' } });
  await chu.put(`/api/tables/${T2}/members`, { members: [{ kind: 'user', ref_id: PS.mgrKt.id, role: 'editor' }] });
  const L = (await chu.post(`/api/tables/${T2}/records`, { data: { [k(ten2)]: 'Phiếu nối', [k(cLK)]: [H1, K1] } })).data.id;
  r = (await list(kh, '', T2)).records[0];
  const chip = r.links[k(cLK)];
  ok(chip.find((x) => x.id === H1).hidden === true && chip.find((x) => x.id === K1).label === 'Delta khtc', 'nhãn dòng nguồn ngoài phạm vi bị che', chip);
  ok(r.data[k(cTC)] === 1000 && r.data[k(cTH)] === 1000, 'Tra cứu, Tổng hợp chỉ tính dòng nguồn được xem', r.data);
  ok((await list(kh, '?q=Alpha', T2)).total === 0, 'tìm ở bảng liên kết không khớp nhãn dòng bị che');
  r = await kh.get(`/api/tables/${T2}/summary?fields=${k(cTH)}:sum`);
  ok(r.data.values[k(cTH)].value === 1000, 'tổng cuối bảng của cột Tổng hợp chỉ tính dòng được xem', r.data);
  r = await kh.post(`/api/tables/${T2}/records`, { data: { [k(ten2)]: 'thử nối', [k(cLK)]: [H2] } });
  ok(r.status === 400, 'không nối tới dòng ngoài phạm vi', r.data);
  r = await kh.put(`/api/tables/${T2}/records/${L}`, { data: { [k(cLK)]: [H1, K1, K2] } });
  ok(r.status === 200, 'sửa phiếu vẫn giữ được liên kết cũ không thấy', r.data);
  ok(JSON.stringify((await chu.get(`/api/tables/${T2}/records/${L}`)).data.history).includes('Alpha hcth'), 'đối chứng: lịch sử bảng liên kết có lưu nhãn dòng nguồn');
  r = await kh.get(`/api/tables/${T2}/records/${L}`);
  ok(!JSON.stringify(r.data.history).includes('Alpha'), 'người bị giới hạn không đọc được nhãn đó trong lịch sử', r.data.history);

  section('Cột đang dùng trong luật');
  ok((await chu.del(`/api/tables/${T}/columns/${cPB}`)).status === 400, 'không xóa được cột đang dùng trong luật');
  ok((await chu.put(`/api/tables/${T}/columns/${cPB}`, { type: 'text' })).status === 400, 'không đổi kiểu cột đang dùng trong luật');

  section('Luật theo người');
  await chu.put(`/api/tables/${T}/row-rules`, { rules: [{ roles: ['editor'], when: [{ col: k(cPT), op: 'eq', value: '$me' }] }] });
  r = await list(kh);
  ok(r.total === 1 && r.records[0].id === K1, '"cột Phụ trách là tôi" chỉ ra dòng của tôi', r.total);
  ok((await list(xem)).total >= 6, 'vai trò không bị luật nhắc tới thì thấy đủ');
  await chu.put(`/api/tables/${T}/row-rules`, { rules: [{ roles: ['editor'], when: [{ col: '_created_by', op: 'eq', value: '$me' }] }] });
  r = await list(kh);
  ok(r.total === 1 && r.records[0].data[k(ten)] === 'Eta khtc', '"người tạo là tôi" chỉ ra dòng tôi tạo', r.total);

  section('Gỡ luật');
  r = await chu.put(`/api/tables/${T}/row-rules`, { rules: [] });
  ok(r.status === 200 && (await list(kh)).total === (await list(chu)).total, 'gỡ hết luật thì thấy lại như cũ', r.data);

  return summary();
})().catch((e) => { console.error(e); ok(false, 'bộ kiểm dừng bất thường', e.message); summary(); });
