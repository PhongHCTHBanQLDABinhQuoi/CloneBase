// Kiểm thử API module Đào tạo – Bồi dưỡng (tách từ recruit-training, bổ sung hình dạng phản hồi, tệp bài học, sắp xếp bài, sửa câu hỏi). Chạy qua tests/contract/run.mjs (BASE, mật khẩu lấy từ môi trường).
import E from '../lib/env.cjs';
const BASE = E.BASE;
const ADMIN_PW = E.env.ADMIN_PW;
const DEF_PW = E.env.DEFAULT_PW;
const NEW_PW = E.env.TEST_PW;

let pass = 0; let fail = 0; const fails = [];
const ok = (cond, name, extra) => { if (cond) pass++; else { fail++; fails.push(`${name}${extra ? ` :: ${typeof extra === 'string' ? extra : JSON.stringify(extra).slice(0, 300)}` : ''}`); } };

class Client {
  constructor(name) { this.name = name; this.cookie = ''; }
  async req(method, path, body, { raw = false, form = null } = {}) {
    const h = { 'X-Requested-With': 'qtdh' };
    if (this.cookie) h.Cookie = this.cookie;
    let b;
    if (form) b = form; else if (body !== undefined) { h['Content-Type'] = 'application/json'; b = JSON.stringify(body); }
    const res = await fetch(BASE + path, { method, headers: h, body: b, redirect: 'manual' });
    const sc = res.headers.get('set-cookie'); if (sc) { const m = /qtdh_sid=[^;]+/.exec(sc); if (m) this.cookie = m[0]; }
    if (raw) return res;
    const ct = res.headers.get('content-type') || '';
    const data = ct.includes('json') ? await res.json() : await res.text();
    return { status: res.status, data };
  }
  get(p) { return this.req('GET', p); } post(p, b = {}) { return this.req('POST', p, b); } put(p, b = {}) { return this.req('PUT', p, b); } del(p) { return this.req('DELETE', p); }
  async login(username, password) {
    let r = await this.post('/api/auth/login', { username, password });
    if (r.status !== 200 && password !== NEW_PW) { password = NEW_PW; r = await this.post('/api/auth/login', { username, password: NEW_PW }); }
    if (r.status !== 200) throw new Error(`login ${username}: ${r.status} ${JSON.stringify(r.data)}`);
    const me = await this.get('/api/auth/me');
    const meUser = me.data.user || me.data; // Node: {user}, Rust: phẳng
    if (meUser.must_change_password) {
      const c = await this.post('/api/auth/change-password', { old_password: password, new_password: NEW_PW });
      if (c.status !== 200) throw new Error(`change pw ${username}: ${JSON.stringify(c.data)}`);
    }
    return this;
  }
}
const U = {};
async function login(key, username, pw = DEF_PW) { U[key] = await new Client(key).login(username, pw); return U[key]; }

async function main() {
  const P = await E.personas();
  await login('admin', 'admin', ADMIN_PW);
  // hr: nhân sự; dir: Giám đốc; mgr: phụ trách HCTH; mgr2: phụ trách KHTC; staff, member: nhân viên HCTH; sec: văn thư; out: bảo vệ
  await login('hr', P.hr.username); await login('dir', P.director.username); await login('mgr', P.mgr.username); await login('mgr2', P.mgrKt.username);
  await login('staff', P.staff.username); await login('member', P.staff5.username); await login('sec', P.clerk.username); await login('out', P.guard.username);
  const uid = {};
  for (const [k, c] of Object.entries(U)) { const d = (await c.get('/api/auth/me')).data; uid[k] = (d.user || d).id; }

  let r;
  // ================================================================ ĐÀO TẠO – BỒI DƯỠNG
  r = await U.staff.get('/api/training/meta'); ok(r.status === 200 && !r.data.perms.manage, 'staff có training.view, không quản lý');
  ok((await U.staff.post('/api/training/courses', { title: 'x' })).status === 403, 'staff không tạo khóa');
  ok((await U.hr.post('/api/training/courses', {})).status === 400, 'khóa thiếu tên → 400');
  r = await U.hr.post('/api/training/courses', { title: 'Nghiệp vụ quản lý dự án đầu tư công', kind: 'course', hours: 8, certificate: true }); const k1 = r.data.id; ok(!!k1, 'tạo khóa học');
  ok((await U.hr.post(`/api/training/courses/${k1}/lessons`, { title: 'Bài 1', kind: 'text', body: 'Nội dung bài 1: Luật Đầu tư công' })).status === 200, 'thêm bài văn bản');
  ok((await U.hr.post(`/api/training/courses/${k1}/lessons`, { title: 'Liên kết', kind: 'link', url: 'javascript:alert(1)' })).status === 400, 'liên kết không hợp lệ → 400');
  ok((await U.hr.post(`/api/training/courses/${k1}/lessons`, { title: 'Tài liệu tham khảo', kind: 'link', url: 'https://thuvienphapluat.vn', required: false })).status === 200, 'thêm bài liên kết tùy chọn');
  const fd2 = new FormData(); fd2.append('files', new Blob(['%PDF-1.4 tai lieu'], { type: 'application/pdf' }), 'tai-lieu.pdf');
  r = await U.hr.req('POST', '/api/files', undefined, { form: fd2 }); const pdfId = r.data[0].id;
  r = await U.hr.post(`/api/training/courses/${k1}/lessons`, { title: 'Bài 2 (PDF)', kind: 'file', file_ids: [pdfId] }); ok(r.status === 200, 'thêm bài tệp PDF'); const l2 = r.data.id;
  ok((await U.hr.post(`/api/training/courses/${k1}/lessons`, { title: 'Video', kind: 'video' })).status === 400, 'bài video thiếu tệp/liên kết → 400');
  r = await U.hr.post(`/api/training/courses/${k1}/quizzes`, { title: 'Kiểm tra cuối khóa', pass_percent: 60, max_attempts: 2, time_limit_min: 15 }); const qz = r.data.id; ok(!!qz, 'thêm bài kiểm tra');
  ok((await U.hr.put(`/api/training/courses/${k1}`, { status: 'published' })).status === 400, 'không mở khóa khi bài kiểm tra chưa có câu hỏi');
  ok((await U.hr.post(`/api/training/quizzes/${qz}/questions`, { type: 'single', text: 'Q', options: [{ text: 'a', correct: true }, { text: 'b', correct: true }] })).status === 400, 'câu một đáp án có 2 đáp án đúng → 400');
  ok((await U.hr.post(`/api/training/quizzes/${qz}/questions`, { type: 'multi', text: 'Q', options: [{ text: 'a' }] })).status === 400, 'câu trắc nghiệm 1 phương án → 400');
  r = await U.hr.post(`/api/training/quizzes/${qz}/questions`, { type: 'single', text: 'Cơ quan nào phê duyệt chủ trương đầu tư dự án nhóm C cấp xã?', options: [{ text: 'HĐND phường', correct: true }, { text: 'Bộ Xây dựng' }, { text: 'Sở Tài chính' }], explanation: 'Theo Luật Đầu tư công' }); const q1 = r.data.id;
  r = await U.hr.post(`/api/training/quizzes/${qz}/questions`, { type: 'multi', text: 'Chọn các giai đoạn của dự án', options: [{ text: 'Chuẩn bị dự án', correct: true }, { text: 'Thực hiện dự án', correct: true }, { text: 'Giải trí' }] }); const q2 = r.data.id;
  r = await U.hr.post(`/api/training/quizzes/${qz}/questions`, { type: 'truefalse', text: 'Ban QLDA là đơn vị sự nghiệp công lập', correct_tf: 'true' }); const q3 = r.data.id;
  r = await U.hr.post(`/api/training/quizzes/${qz}/questions`, { type: 'short', text: 'Nêu vai trò của chủ đầu tư', points: 2, answer_hint: 'Quản lý toàn diện dự án' }); const q4 = r.data.id;
  ok(q1 && q2 && q3 && q4, 'thêm 4 loại câu hỏi');
  // Hình dạng phản hồi (trường của đối tượng nằm ở cấp gốc), ngân hàng câu hỏi, sửa câu hỏi giữ đáp án
  r = await U.hr.get(`/api/training/courses/${k1}`); ok(r.data.id === k1 && r.data.title && r.data.lessons.length === 3 && r.data.can_manage === true, 'chi tiết khóa: trường ở cấp gốc', r.data);
  const bank = async () => (await U.hr.get(`/api/training/quizzes/${qz}/questions`)).data.items;
  let items = await bank(); const b1 = items.find((x) => x.id === q1);
  ok(Array.isArray(b1.correct) && b1.correct.length === 1 && Array.isArray(b1.options) && items.find((x) => x.id === q3).correct[0] === 'true', 'ngân hàng câu hỏi: options/correct là mảng', b1);
  ok(items.map((x) => x.sort_order).join() === '1,2,3,4', 'câu hỏi đánh thứ tự tăng dần', items.map((x) => x.sort_order));
  ok((await U.hr.put(`/api/training/questions/${q1}`, { type: 'single', points: 1 })).status === 200, 'sửa câu hỏi không gửi phương án');
  ok((await U.hr.put(`/api/training/questions/${q3}`, { text: 'Ban QLDA là đơn vị sự nghiệp công lập' })).status === 200, 'sửa nội dung câu đúng/sai');
  items = await bank(); ok(JSON.stringify(items.find((x) => x.id === q1).correct) === JSON.stringify(b1.correct) && items.find((x) => x.id === q1).options.length === 3 && items.find((x) => x.id === q3).correct[0] === 'true', 'sửa câu hỏi không làm hỏng đáp án', items);
  r = await U.hr.get(`/api/training/courses/${k1}`); const order = r.data.lessons.map((l) => l.id);
  ok((await U.hr.post(`/api/training/courses/${k1}/lessons/reorder`, { ids: [...order].reverse() })).status === 200, 'sắp xếp lại bài học');
  r = await U.hr.get(`/api/training/courses/${k1}`); ok(r.data.lessons.map((l) => l.id).join() === [...order].reverse().join(), 'thứ tự bài học đã đổi');
  ok(r.data.lessons.find((l) => l.id === l2).file?.id === pdfId, 'bài học có tệp đính kèm');
  ok((await U.staff.post(`/api/training/courses/${k1}/lessons/reorder`, { ids: order })).status === 403, 'staff không sắp xếp bài học');
  ok((await U.hr.post(`/api/training/courses/${k1}/lessons`, { title: 'Tệp đã dùng', kind: 'file', file_ids: [pdfId] })).status === 400, 'tệp đã gắn không dùng lại được');
  ok((await U.staff.get(`/api/training/quizzes/${qz}/questions`)).status === 403, 'học viên không xem ngân hàng câu hỏi (có đáp án)');
  ok((await U.hr.put(`/api/training/courses/${k1}/graders`, { user_ids: [uid.member] })).status === 200, 'chỉ định người chấm tự luận');
  ok((await U.hr.put(`/api/training/courses/${k1}`, { status: 'published' })).status === 200, 'mở khóa học');
  ok((await U.staff.post(`/api/training/courses/${k1}/enroll`, { mode: 'users', ids: [uid.staff] })).status === 403, 'staff không ghi danh người khác');
  ok((await U.hr.post(`/api/training/courses/${k1}/enroll`, { mode: 'department', ids: [P.depts.HCTH], due_date: '2020-01-01' })).status === 400, 'hạn trong quá khứ → 400');
  r = await U.hr.post(`/api/training/courses/${k1}/enroll`, { mode: 'department', ids: [P.depts.HCTH], due_date: '2027-12-31' }); ok(r.status === 200 && r.data.added >= 5, 'ghi danh theo phòng', r.data);
  ok((await U.dir.req('GET', `/api/files/${pdfId}`, undefined, { raw: true })).status === 403, 'người chưa ghi danh không tải tệp bài học');
  r = await U.hr.post(`/api/training/courses/${k1}/enroll`, { mode: 'users', ids: [uid.staff, uid.mgr2] }); ok(r.data.existing === 1 && r.data.added === 1, 'ghi danh danh sách (bỏ trùng)', r.data);
  r = await U.hr.post(`/api/training/courses/${k1}/enroll`, { mode: 'position', ids: [1] }); ok(r.status === 200, 'ghi danh theo chức danh', r.data);
  ok((await U.staff.post(`/api/training/courses/${k1}/self-enroll`)).status === 403, 'không tự ghi danh khóa không mở tự ghi danh');
  // Học viên
  r = await U.staff.get('/api/training/my'); ok(r.data.items.some((e) => e.course_id === k1), 'khóa học của tôi');
  r = await U.staff.get(`/api/training/learn/${k1}`); ok(r.status === 200 && r.data.lessons.length === 3 && r.data.enrolled, 'mở khóa học');
  ok(!JSON.stringify(r.data).includes('"correct"'), 'trang học không lộ đáp án');
  ok((await U.staff.req('GET', `/api/files/${pdfId}`, undefined, { raw: true })).status === 200, 'học viên tải tệp bài học');
  const ls = r.data.lessons;
  for (const l of ls.filter((x) => x.required)) ok((await U.staff.post(`/api/training/learn/${k1}/lessons/${l.id}/done`)).status === 200, 'đánh dấu đã học');
  r = await U.staff.post(`/api/training/quizzes/${qz}/start`); ok(r.status === 200, 'bắt đầu làm bài'); const att = r.data.id;
  r = await U.staff.post(`/api/training/quizzes/${qz}/start`); ok(r.data.resumed && r.data.id === att, 'tiếp tục lượt đang làm');
  r = await U.staff.get(`/api/training/attempts/${att}`); const aq = r.data;
  ok(aq.questions.length === 4 && !JSON.stringify(aq).includes('"correct"') && !JSON.stringify(aq).includes('explanation') && !JSON.stringify(aq).includes('answer_hint'), 'câu hỏi không lộ đáp án, giải thích, gợi ý chấm', aq.questions[0]);
  ok((await U.member.get(`/api/training/attempts/${att}`)).data.questions.length === 0, 'người chấm không xem bài đang làm');
  r = await U.member.get(`/api/training/attempts/${att}`); ok(r.data.id === att && r.data.status === 'in_progress' && r.data.user_name, 'người chấm thấy thông tin lượt, không thấy câu hỏi', r.data);
  ok((await U.out.get(`/api/training/attempts/${att}`)).status === 404, 'người khác không xem bài làm');
  const opt = (qid, text) => aq.questions.find((q) => q.id === qid).options.find((o) => o.text === text).id;
  const ans = { [q1]: opt(q1, 'HĐND phường'), [q2]: [opt(q2, 'Chuẩn bị dự án'), opt(q2, 'Thực hiện dự án')], [q3]: 'true', [q4]: 'Chủ đầu tư quản lý toàn diện dự án' };
  ok((await U.staff.put(`/api/training/attempts/${att}/answers`, { answers: { [q1]: ans[q1] } })).status === 200, 'tự lưu câu trả lời');
  r = await U.staff.post(`/api/training/attempts/${att}/submit`, { answers: ans }); ok(r.status === 200 && r.data.status === 'pending_grading', 'nộp bài, chờ chấm tự luận', r.data);
  ok((await U.staff.put(`/api/training/attempts/${att}/answers`, { answers: {} })).status === 400, 'không sửa sau khi nộp');
  r = await U.staff.get(`/api/training/attempts/${att}`); ok(r.data.points === 3 && r.data.percent === null, 'chấm tự động phần trắc nghiệm', r.data);
  ok((await U.out.post(`/api/training/attempts/${att}/grade`, { scores: { [q4]: 2 } })).status === 403, 'người không phải người chấm → 403');
  ok((await U.member.post(`/api/training/attempts/${att}/grade`, { scores: { [q4]: 5 } })).status === 400, 'điểm tự luận vượt → 400');
  r = await U.member.get('/api/training/grading'); ok(r.data.some((x) => x.id === att), 'danh sách chờ chấm');
  r = await U.member.post(`/api/training/attempts/${att}/grade`, { scores: { [q4]: 1.5 }, note: 'Khá' }); ok(r.status === 200 && r.data.status === 'graded' && r.data.passed === 1, 'chấm tự luận, đạt', r.data);
  r = await U.staff.get(`/api/training/learn/${k1}`); const en = r.data.enrollment;
  ok(en.status === 'completed' && en.progress_pct === 100 && /^CN-\d{4}-\d{4}$/.test(en.certificate_no), 'hoàn thành, cấp số chứng nhận', en);
  ok(!!en.hrm_record_id, 'ghi kết quả vào hồ sơ đào tạo (hrm_trainings)', en);
  r = await U.hr.get(`/api/hrm/people/${uid.staff}/trainings`); ok(r.status === 200 && JSON.stringify(r.data).includes('Nghiệp vụ quản lý dự án'), 'hồ sơ đào tạo có khóa học', r.status);
  r = await U.staff.get(`/api/training/attempts/${att}`); ok(r.data.questions.some((q) => Array.isArray(q.correct)), 'sau khi nộp mới hiện đáp án');
  r = await U.staff.get(`/api/training/enrollments/${en.id}/certificate`); ok(r.status === 200 && r.data.data.so_chung_nhan === en.certificate_no, 'xem chứng nhận');
  ok((await U.out.get(`/api/training/enrollments/${en.id}/certificate`)).status === 404, 'người khác không xem chứng nhận');
  // Kết xuất chứng nhận THÀNH TỆP PDF từ MÁY CHỦ: tải về, lưu vào hồ sơ nhân sự, gửi kèm thư.
  // Bản Node chưa có ba tuyến này (chỉ trả JSON mẫu + dữ liệu để trình duyệt tự in) ⇒ khi chạy vào
  // Node thì tự bỏ qua, không tính đạt cũng không tính lỗi — theo đúng kiểu của
  // tests/contract/automation/test-noi-app.js.
  {
    const pdfRes = await U.staff.req('GET', `/api/training/enrollments/${en.id}/certificate.pdf`, undefined, { raw: true });
    if (pdfRes.status === 404) {
      console.log('  [bỏ qua] bản này chưa kết xuất PDF chứng nhận từ máy chủ');
    } else {
      const ct = pdfRes.headers.get('content-type') || '';
      const buf = Buffer.from(await pdfRes.arrayBuffer());
      ok(pdfRes.status === 200 && ct.includes('pdf'), 'tải chứng nhận: đúng kiểu nội dung PDF', `${pdfRes.status} ${ct}`);
      // Chặn đúng cái lỗi tài liệu từng mô tả: tuyến có mà trả JSON thay vì tệp.
      ok(buf.length > 800 && buf.subarray(0, 5).toString('latin1') === '%PDF-', 'thân phản hồi là tệp PDF thật, không phải JSON', { so_byte: buf.length, dau_tep: buf.subarray(0, 8).toString('latin1') });
      ok((await U.out.req('GET', `/api/training/enrollments/${en.id}/certificate.pdf`, undefined, { raw: true })).status === 404, 'người khác không tải được PDF chứng nhận');
      // Hồ sơ nhân sự là dữ liệu nhạy cảm: chính học viên cũng KHÔNG tự lưu vào đó.
      ok((await U.staff.post(`/api/training/enrollments/${en.id}/certificate/file`)).status === 403, 'học viên không tự lưu chứng nhận vào hồ sơ nhân sự');
      ok((await U.hr.post(`/api/training/enrollments/${en.id}/certificate/file`)).status === 200, 'cán bộ quản lý hồ sơ lưu được chứng nhận vào hồ sơ nhân sự');
      ok((await U.out.post(`/api/training/enrollments/${en.id}/certificate/send`)).status === 404, 'người khác không gửi được chứng nhận qua thư');
    }
  }

  // 31/12: danh mục khoảng cách ghi "training còn phải xuất Excel bằng Rust, hiện mọi `format=xlsx`
  // đều chuyển tiếp sang Node" — SAI: `table_file` tự sinh xlsx bằng `rust_xlsxwriter`. Phép kiểm này
  // khóa điều đó lại: tệp trả về phải là bảng tính THẬT (zip `PK`), không phải CSV đổi tên, và phải
  // do chính máy chủ đang chạy sinh ra. Node cũng xuất được nên không cần bỏ qua ở đây.
  for (const [nhan, duong_dan] of [['học viên', `/api/training/courses/${k1}/enrollments?format=xlsx`], ['báo cáo', '/api/training/reports?by=course&format=xlsx']]) {
    const res = await U.hr.req('GET', duong_dan, undefined, { raw: true });
    const buf = Buffer.from(await res.arrayBuffer());
    const cd = res.headers.get('content-disposition') || '';
    ok(res.status === 200 && buf.subarray(0, 2).toString('latin1') === 'PK' && buf.length > 500,
      `xuất ${nhan} ra Excel: thân phản hồi là bảng tính thật`, { status: res.status, so_byte: buf.length, dau_tep: buf.subarray(0, 4).toString('latin1') });
    ok(cd.includes('.xlsx') && !cd.includes('.csv'), `xuất ${nhan} ra Excel: tên tệp đính kèm đúng đuôi .xlsx`, cd);
  }
  // số lần làm
  r = await U.staff.post(`/api/training/quizzes/${qz}/start`); ok(r.status === 200, 'làm lại lần 2');
  await U.staff.post(`/api/training/attempts/${r.data.id}/submit`, { answers: {} });
  ok((await U.staff.post(`/api/training/quizzes/${qz}/start`)).status === 400, 'hết lượt làm bài → 400');
  ok((await U.staff.post(`/api/training/attempts/${r.data.id}/grade`, {})).status === 403, 'không tự chấm bài');
  // Tài liệu, quy chế cần xác nhận đã đọc
  r = await U.hr.post('/api/training/courses', { title: 'Quy chế làm việc sửa đổi 2027', kind: 'policy', self_enroll: true, ack_text: 'Tôi đã đọc và cam kết thực hiện' }); const k2 = r.data.id;
  await U.hr.post(`/api/training/courses/${k2}/lessons`, { title: 'Toàn văn quy chế', kind: 'text', body: 'Điều 1...' });
  r = await U.hr.post(`/api/training/courses/${k2}/quizzes`, { title: 'Câu hỏi kiểm tra', pass_percent: 100 }); const qz2 = r.data.id;
  r = await U.hr.post(`/api/training/quizzes/${qz2}/questions`, { type: 'truefalse', text: 'Giờ làm việc buổi sáng bắt đầu lúc 7 giờ 30', correct_tf: 'true' }); const q21 = r.data.id;
  ok((await U.hr.put(`/api/training/courses/${k2}`, { status: 'published' })).status === 200, 'mở tài liệu cần xác nhận');
  ok((await U.out.post(`/api/training/courses/${k2}/self-enroll`)).status === 200, 'tự ghi danh');
  ok((await U.out.post(`/api/training/learn/${k2}/ack`)).status === 400, 'xác nhận trước khi đọc → 400');
  r = await U.out.get(`/api/training/learn/${k2}`); await U.out.post(`/api/training/learn/${k2}/lessons/${r.data.lessons[0].id}/done`);
  r = await U.out.post(`/api/training/quizzes/${qz2}/start`); const a2 = r.data.id;
  r = await U.out.post(`/api/training/attempts/${a2}/submit`, { answers: { [q21]: 'true' } }); ok(r.data.passed === 1, 'đạt câu hỏi kiểm tra ngắn');
  r = await U.out.get(`/api/training/learn/${k2}`); ok(r.data.can_ack && r.data.enrollment.status === 'active', 'đủ điều kiện xác nhận');
  r = await U.out.post(`/api/training/learn/${k2}/ack`); ok(r.status === 200 && r.data.status === 'completed', 'xác nhận đã đọc → hoàn thành', r.data);
  // Nhắc, đổi hạn, hủy ghi danh
  r = await U.hr.post(`/api/training/courses/${k1}/remind`); ok(r.status === 200 && r.data.sent >= 1, 'nhắc học viên chưa hoàn thành', r.data);
  r = await U.hr.get(`/api/training/courses/${k1}/enrollments`); const enMgr = r.data.find((e) => e.user_id === uid.mgr2);
  ok((await U.hr.put(`/api/training/enrollments/${enMgr.id}`, { due_date: '2027-06-30' })).status === 200, 'đổi hạn hoàn thành');
  ok((await U.hr.del(`/api/training/enrollments/${en.id}`)).status === 400, 'không hủy ghi danh người đã hoàn thành');
  ok((await U.hr.del(`/api/training/enrollments/${enMgr.id}`)).status === 200, 'hủy ghi danh');
  r = await U.hr.req('GET', `/api/training/courses/${k1}/enrollments?format=xlsx`, undefined, { raw: true }); ok(r.status === 200 && /spreadsheetml/.test(r.headers.get('content-type')), 'xuất Excel tiến độ học viên');
  ok((await U.staff.get(`/api/training/courses/${k1}/enrollments`)).status === 403, 'học viên không xem tiến độ người khác');
  // Kế hoạch đào tạo
  ok((await U.staff.get('/api/training/plans')).status === 403, 'staff không xem kế hoạch đào tạo');
  r = await U.hr.post('/api/training/plans', { year: 2027, title: 'Kế hoạch đào tạo, bồi dưỡng 2027' }); const tp = r.data.id;
  ok((await U.hr.post(`/api/training/plans/${tp}/items`, { name: 'Lớp x', kind: 'internal', start_date: '2027-05-10', end_date: '2027-05-01' })).status === 400, 'ngày ngược → 400');
  r = await U.hr.post(`/api/training/plans/${tp}/items`, { name: 'Bồi dưỡng nghiệp vụ đấu thầu', kind: 'internal', target: 'Viên chức Phòng QLCTXD', participants: 15, start_date: '2027-05-10', end_date: '2027-05-12', budget: 25000000 }); const ti = r.data.id; ok(!!ti, 'thêm khóa vào kế hoạch đào tạo');
  ok((await U.hr.post(`/api/training/plans/${tp}/submit`)).status === 200, 'trình kế hoạch đào tạo');
  r = await U.hr.get(`/api/training/plans/${tp}`); ok(r.data.id === tp && r.data.status === 'submitted' && r.data.items.length === 1, 'chi tiết kế hoạch: trường ở cấp gốc', r.data);
  ok((await U.hr.post(`/api/training/plans/${tp}/approve`)).status === 403, 'hr không duyệt kế hoạch đào tạo');
  ok((await U.dir.post(`/api/training/plans/${tp}/approve`)).status === 200, 'lãnh đạo duyệt kế hoạch đào tạo');
  ok((await U.hr.put(`/api/training/plans/${tp}/items/${ti}`, { status: 'ongoing', actual_cost: 20000000, budget: 1 })).status === 200, 'cập nhật tình hình thực hiện sau duyệt');
  r = await U.hr.get(`/api/training/plans/${tp}`); ok(r.data.items[0].status === 'ongoing' && r.data.items[0].budget === 25000000, 'sau duyệt chỉ đổi trạng thái, kinh phí thực hiện', r.data.items[0]);
  r = await U.hr.post(`/api/training/plans/${tp}/items/${ti}/course`); ok(r.status === 200 && r.data.course_id, 'tạo khóa học nội bộ từ kế hoạch');
  r = await U.hr.req('GET', `/api/training/plans/${tp}/export?format=xlsx`, undefined, { raw: true }); ok(r.status === 200, 'xuất Excel kế hoạch đào tạo');
  // Báo cáo
  for (const by of ['course', 'department', 'person', 'detail']) { r = await U.hr.get(`/api/training/reports?by=${by}`); ok(r.status === 200 && r.data.rows.length > 0 && r.data.scope === 'all', `báo cáo đào tạo theo ${by}`); }
  r = await U.hr.req('GET', '/api/training/reports?by=person&format=xlsx', undefined, { raw: true }); ok(r.status === 200 && /spreadsheetml/.test(r.headers.get('content-type')), 'xuất Excel báo cáo đào tạo');
  r = await U.staff.get('/api/training/reports?by=detail'); ok(r.data.scope === 'self' && r.data.rows.every((x) => x.full_name === r.data.rows[0].full_name), 'nhân viên chỉ xem báo cáo của mình');
  r = await U.mgr.get('/api/training/reports?by=person'); ok(r.data.scope === 'departments', 'trưởng phòng xem phòng mình');
  ok((await U.mgr.get('/api/training/reports?by=person&department_id=4')).status === 403, 'trưởng phòng không xem phòng khác');
  // Cấu hình
  ok((await U.hr.put('/api/training/settings', { cfg: { remind_days: 99 } })).status === 400, 'cấu hình đào tạo sai → 400');
  ok((await U.hr.put('/api/training/settings', { cfg: { remind_days: 5 }, certificate: { title: 'GIẤY CHỨNG NHẬN', body: 'Chứng nhận {{ho_ten}}' } })).status === 200, 'lưu cấu hình đào tạo, mẫu chứng nhận');
  ok((await U.staff.get('/api/training/settings')).status === 403, 'staff không xem cấu hình đào tạo');
  // Tổng quan, cổng nhân viên
  r = await U.mgr.get('/api/home/summary'); ok(r.status === 200 && JSON.stringify(r.data).includes('Khóa học tôi cần hoàn thành'), 'tổng quan: khóa học tôi cần hoàn thành');
  ok((await U.hr.put(`/api/training/courses/${k1}`, { status: 'archived' })).status === 200, 'lưu trữ khóa học');
  ok((await U.hr.del(`/api/training/courses/${k1}`)).status === 400, 'không xóa khóa đã có học viên');
  ok((await U.hr.get('/api/training/courses/abc')).status === 404, 'id không hợp lệ → 404');
}

main().then(() => {
  console.log(`ĐẠT: ${pass}  LỖI: ${fail}`);
  for (const f of fails) console.log(`  - ${f}`);
  process.exit(E.report(pass, fail));
}).catch((e) => { console.error('Kịch bản dừng:', e); console.log(`ĐẠT: ${pass}  LỖI: ${fail}`); for (const f of fails) console.log(`  - ${f}`); process.exit(2); });
