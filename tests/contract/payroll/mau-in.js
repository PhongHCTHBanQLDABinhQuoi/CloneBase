// Dòng 617 — MẪU IN PHIẾU LƯƠNG bằng tệp Word tự thiết kế.
// Chỉ cổng Rust: bản Node chưa có tuyến này ⇒ tệp tự bỏ qua khi tuyến trả 404/501.
const { ok, call, login, summary, BASE, E } = require('./lib');
const { createZip, readZip } = require(E.repoPath('server/lib/zip.js'));
const { docxText } = require(E.repoPath('server/lib/docx-template.js'));

// Mẫu Word tối giản, có chỗ điền cho cột lương và một biến KHÔNG CÓ để kiểm báo thiếu.
function makeDocx(extra = '') {
  const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
  const p = (t) => `<w:p><w:r><w:t xml:space="preserve">${t}</w:t></w:r></w:p>`;
  const doc = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document ${W}><w:body>
    ${p('PHIẾU LƯƠNG THÁNG {{thang}}/{{nam}}')}
    ${p('Họ tên: {{ho_ten}} — Phòng: {{phong}} — Chức vụ: {{chuc_vu}}')}
    ${p('Kỳ lương: {{ky_luong}}')}
    ${extra}
  </w:body></w:document>`;
  return createZip([
    { name: '[Content_Types].xml', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>' },
    { name: '_rels/.rels', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>' },
    { name: 'word/document.xml', data: doc },
  ]);
}

async function upload(c, name, buf) {
  const fd = new FormData();
  fd.append('files', new Blob([buf]), name);
  const r = await fetch(`${E.BASE}/api/files`, { method: 'POST', headers: { 'X-Requested-With': 'qtdh', Cookie: c.cookie }, body: fd });
  const j = await r.json().catch(() => ({}));
  if (r.status !== 200) { console.log(`  [tải tệp] ${r.status} ${JSON.stringify(j).slice(0, 200)}`); return 0; }
  const ds = Array.isArray(j) ? j : (j.files || j.rows || []);
  if (!ds[0]) console.log(`  [tải tệp] hình dạng lạ: ${JSON.stringify(j).slice(0, 200)}`);
  return ds[0] ? ds[0].id : 0;
}

(async () => {
  const U = await E.personas();
  const hr = await login(U.hr.username); // người lập bảng lương; 'admin' KHÔNG có quyền lương
  const staff = await login(U.staff.username);
  // Cổng Rust PHẢI có tuyến này. Chỉ bản Node mới được bỏ qua — nếu không, cổng kiểm lặng lẽ ĐẠT
  // trong khi chẳng kiểm gì (bẫy đã gặp nhiều lần).
  const laRust = await fetch(`${E.BASE}/health`).then((x) => x.json()).then((x) => JSON.stringify(x).includes('sqlite')).catch(() => false);
  const thu = await hr.get('/payroll/print-templates');
  if (thu.status === 404 || thu.status === 501) {
    ok(!laRust, 'cổng Rust phải có tuyến mẫu in phiếu lương', thu.status);
    if (!laRust) console.log('  [bỏ qua] bản Node chưa có mẫu in phiếu lương');
    return summary('MẪU IN PHIẾU LƯƠNG');
  }
  ok(thu.status === 200 && Array.isArray(thu.data.rows), 'đọc được danh mục mẫu in', thu.status);

  // ── Quyền: người thường KHÔNG được đụng tới mẫu in lẫn việc in phiếu (đây là dữ liệu lương) ──
  ok((await staff.get('/payroll/print-templates')).status === 403, 'nhân viên không xem được danh mục mẫu in');
  ok((await staff.post('/payroll/print-templates', { name: 'Lén' })).status === 403, 'nhân viên không đặt được mẫu in');

  // ── Đặt mẫu ──
  const fid = await upload(hr, 'phieu-luong.docx', makeDocx('<w:p><w:r><w:t>Thực lãnh: {{khong_co_cot_nay}}</w:t></w:r></w:p>'));
  ok(fid > 0, 'tải được tệp mẫu .docx lên', fid);
  let r = await hr.post('/payroll/print-templates', { name: 'Phiếu lương thử', file_id: fid, description: 'Mẫu kiểm thử' });
  ok(r.status === 200 && r.data.id > 0 && Array.isArray(r.data.placeholders), 'đặt được mẫu in từ tệp Word', r.data);
  const tid = r.data.id;
  ok((r.data.placeholders || []).includes('ho_ten'), 'mẫu đọc đúng chỗ điền trong tệp', r.data.placeholders);

  ok((await hr.post('/payroll/print-templates', { name: 'Phiếu lương thử', file_id: fid })).status === 400, 'không đặt hai mẫu trùng tên');
  ok((await hr.post('/payroll/print-templates', { name: 'Thiếu tệp' })).status === 400, 'đặt mẫu phải có tệp');
  // Tệp ĐÃ gắn vào mẫu khác thì không nhận lại: nếu không, đặt mẫu thành cách đọc trộm tệp của người khác.
  ok((await hr.post('/payroll/print-templates', { name: 'Mẫu hai', file_id: fid })).status === 400, 'không nhận lại tệp đã gắn vào mẫu khác');
  const bad = await upload(hr, 'khong-phai-word.docx', Buffer.from('day khong phai docx'));
  ok((await hr.post('/payroll/print-templates', { name: 'Mẫu hỏng', file_id: bad })).status === 400, 'từ chối tệp không phải Word');

  // ── In phiếu ──
  const per = await hr.get('/payroll/periods');
  const dsKy = Array.isArray(per.data) ? per.data : (per.data && Array.isArray(per.data.rows) ? per.data.rows : []);
  const pid = dsKy.map((x) => x.id).filter(Boolean)[0];
  if (!pid) {
    ok(false, 'phép dò hỏng: không có kỳ lương nào để in phiếu');
    return summary('MẪU IN PHIẾU LƯƠNG');
  }
  ok((await staff.post(`/payroll/periods/${pid}/payslips`, { template_id: tid })).status === 403, 'nhân viên không in được phiếu lương cả kỳ');
  ok((await hr.post(`/payroll/periods/${pid}/payslips`, {})).status === 400, 'phải chọn mẫu mới in được');
  ok((await hr.post(`/payroll/periods/${pid}/payslips`, { template_id: 999999 })).status === 404, 'mẫu không có thật thì báo 404');
  ok((await hr.post(`/payroll/periods/999999/payslips`, { template_id: tid })).status === 404, 'kỳ lương không có thật thì báo 404');

  const chiTiet = (await hr.get(`/payroll/periods/${pid}`)).data;
  const dsDong = (chiTiet && (chiTiet.rows || chiTiet.data)) || [];
  const uids = (Array.isArray(dsDong) ? dsDong : []).map((x) => x.user_id).filter(Boolean);
  ok(uids.length > 0, 'kỳ lương có người để in phiếu', uids.length);
  if (uids.length) {
    r = await call(hr.cookie, 'POST', `/payroll/periods/${pid}/payslips`, { template_id: tid, user_ids: [uids[0]] }, true);
    ok(r.status === 200 && r.data.slice(0, 2).toString() === 'PK', 'in được một phiếu .docx', r.status);
    if (r.status === 200) {
      const txt = docxText(r.data); // docxText tự mở gói .docx
      ok(!txt.includes('{{'), 'phiếu in ra không còn chỗ điền nào sót', txt.slice(0, 160));
      ok(txt.includes('PHIẾU LƯƠNG THÁNG'), 'phiếu giữ đúng lời văn của mẫu tự thiết kế');
      // Chỗ điền mẫu có mà kỳ lương không có số liệu: để TRỐNG và NÓI RA, không điền đại.
      ok((r.headers.get('x-thieu-cho-dien') || '').includes('khong_co_cot_nay'), 'máy chủ báo rõ chỗ điền chưa có số liệu', r.headers.get('x-thieu-cho-dien'));
    }
    // Người KHÔNG nằm trong kỳ thì từ chối, chứ không in phiếu rỗng mang tên họ.
    ok((await hr.post(`/payroll/periods/${pid}/payslips`, { template_id: tid, user_ids: [987654] })).status === 400, 'người ngoài kỳ lương thì từ chối in');
  }
  if (uids.length > 1) {
    r = await call(hr.cookie, 'POST', `/payroll/periods/${pid}/payslips`, { template_id: tid, user_ids: uids.slice(0, 2) }, true);
    ok(r.status === 200 && readZip(r.data).size === 2, 'in nhiều người thì gói thành .zip đủ số phiếu', r.status);
  }

  // ── Tắt mẫu thì thôi in ──
  ok((await hr.put(`/payroll/print-templates/${tid}`, { active: false })).status === 200, 'tắt được mẫu in');
  ok((await hr.post(`/payroll/periods/${pid}/payslips`, { template_id: tid })).status === 404, 'mẫu đã tắt thì không in được nữa');
  ok((await hr.put(`/payroll/print-templates/${tid}`, { name: 'Phiếu lương thử (đổi tên)' })).status === 200, 'sửa tên mẫu không cần gửi lại mọi trường');
  ok((await hr.del(`/payroll/print-templates/${tid}`)).status === 200, 'xóa được mẫu in');
  ok((await hr.del(`/payroll/print-templates/${tid}`)).status === 404, 'xóa lần nữa thì báo không còn');

  return summary('MẪU IN PHIẾU LƯƠNG');
})().catch((e) => { console.error(e); process.exit(2); });
