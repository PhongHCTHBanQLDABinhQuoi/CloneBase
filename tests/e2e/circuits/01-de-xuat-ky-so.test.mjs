// MẠCH 1 — ĐỀ XUẤT → đính tệp PDF → KHÓA TỆP → TRÌNH KÝ ĐIỆN TỬ → ký → trưởng phòng/giám đốc duyệt.
// Mạch này là trọng tâm (đợt trước có 3 lỗi chồng nhau ở "khóa tệp → trình ký"). Người tạo KHÁC người duyệt.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../lib/e2e.mjs';

// Duyệt một đề xuất qua hết các bước bằng ĐÚNG người có quyền duyệt từng bước.
async function approveChain(reqId, candidates) {
  for (let step = 0; step < 6; step++) {
    let acted = false;
    for (const cl of candidates) {
      const r = await cl.get(`/requests/${reqId}`);
      if (r.status >= 400 || !r.data || !r.data.perm || !r.data.perm.approve) continue;
      const a = await cl.post(`/requests/${reqId}/approve`, { note: 'Dong y (kiem thu dau-cuoi).' });
      if (a.status >= 400) return { status: 'error', detail: E.msgOf(a) };
      acted = true;
      if (a.data && a.data.final) return { status: 'approved' };
      break;
    }
    if (!acted) return { status: 'pending' };
  }
  return { status: 'pending' };
}

test('MẠCH 1 — Đề xuất + khóa tệp + trình ký điện tử', async (t) => {
  const creator = await E.actor('cv1.hcth');     // chuyên viên tạo
  const mgr = await E.actor('tp.hcth');           // trưởng phòng duyệt
  const director = await E.actor('gd.mau');       // giám đốc duyệt + người ký
  const outsider = await E.actor('cv1.qlct');     // không liên quan (sai vai)
  const adminCl = await E.actor('admin');         // admin — kiểm "khóa kể cả admin"

  // Chuẩn bị: loại đề xuất + chữ ký của người ký.
  const types = E.must(await creator.get('/requests/types'), 'đọc loại đề xuất');
  const typeList = Array.isArray(types) ? types : (types.rows || types.items || []);
  const type = typeList.find((x) => /trình|phiếu/i.test(x.name)) || typeList[0];
  assert.ok(type, 'cần ít nhất một loại đề xuất');
  const full = E.must(await creator.get(`/requests/types/${type.id}`), 'đọc chi tiết loại');
  E.must(await director.post('/esign/signatures', { kind: 'signature', name: 'Chu ky mau', data_url: E.signaturePng(), is_default: true }), 'tạo chữ ký cho người ký');

  let reqId, fid, esignId;

  await t.test('THUẬN: tạo đề xuất, đính PDF, khóa tệp qua trình ký, ký, hai cấp duyệt', async () => {
    // 1) chuyên viên tạo đề xuất và trình
    const req = E.must(await creator.post('/requests', {
      type_id: type.id, title: `De xuat kiem thu dau-cuoi — ${E.fullName('cv1.hcth')}`, submit: true,
      data: E.fillFields(full.fields, { creatorId: creator.id, seq: 1 }),
    }), 'tạo đề xuất');
    reqId = req.id;
    assert.ok(reqId, 'đề xuất phải có id');

    // 2) đính tệp PDF
    fid = await creator.upload('trinh-ky-mau-01.pdf', await E.tinyPdf('De xuat kiem thu'), 'application/pdf');
    assert.ok(fid, 'tệp PDF phải có id');

    // 3) TRÌNH KÝ ĐIỆN TỬ (tạo hồ sơ ký ⇒ tệp bị KHÓA)
    const es = E.must(await creator.post('/esign', {
      file_id: fid, title: 'Trinh ky dien tu — de xuat kiem thu', description: 'Du lieu gia.',
      signers: [{ user_id: E.uid('gd.mau'), role: 'sign' }], sign_order: 'sequential',
      watchers: [E.uid('tp.hcth')], provider: 'internal',
    }), 'tạo hồ sơ trình ký');
    esignId = es.id;
    assert.ok(esignId, 'hồ sơ ký phải có id');

    // 4) KHÓA TỆP: tệp đang trình ký — KHÔNG được xóa, kể cả admin.
    const delSelf = await creator.del(`/files/${fid}`);
    const bSelf = E.checkBlocked(delSelf);
    assert.ok(bSelf.blocked, `tệp đang trình ký mà chuyên viên XÓA ĐƯỢC (${delSelf.status}) — LỖ QUYỀN: ${bSelf.reason}`);
    const delAdmin = await adminCl.del(`/files/${fid}`);
    const bAdmin = E.checkBlocked(delAdmin);
    assert.ok(bAdmin.blocked, `tệp đang trình ký mà ADMIN XÓA ĐƯỢC (${delAdmin.status}) — LỖ QUYỀN (admin vượt quyền): ${bAdmin.reason}`);
    assert.ok(bAdmin.humane, `chặn admin xóa tệp nhưng thông báo khó hiểu: ${JSON.stringify(bAdmin.message).slice(0, 200)}`);

    // 5) người ký (giám đốc) ký bằng mật khẩu của chính mình
    const signed = E.must(await director.post(`/esign/${esignId}/sign`, { password: process.env.E2E_PW, note: 'Da ky (kiem thu).' }), 'giám đốc ký');
    assert.ok(/complet|done|signed/i.test(String(signed.status || signed.state || '')), `trạng thái sau ký không như kỳ vọng: ${JSON.stringify(signed).slice(0, 160)}`);

    // 6) hai cấp duyệt đề xuất (trưởng phòng → giám đốc)
    const res = await approveChain(reqId, [mgr, director]);
    assert.equal(res.status, 'approved', `đề xuất chưa duyệt xong: ${JSON.stringify(res)}`);
  });

  await t.test('CSDL: trạng thái cuối đúng', () => {
    const req = E.dbGet('SELECT status FROM req_requests WHERE id = ?', reqId);
    assert.ok(req && /approv|done|complete|closed/i.test(req.status), `req_requests.status = ${req && req.status}`);
    const es = E.dbGet('SELECT status FROM esign_docs WHERE id = ?', esignId);
    assert.ok(es && /complet|signed|done/i.test(es.status), `esign_docs.status = ${es && es.status}`);
    const signer = E.dbGet('SELECT status, acted_at FROM esign_signers WHERE doc_id = ? AND user_id = ?', esignId, E.uid('gd.mau'));
    assert.ok(signer && signer.status === 'signed' && signer.acted_at, `esign_signers của người ký phải status=signed + acted_at (nhận: ${JSON.stringify(signer)})`);
  });

  await t.test('NGHỊCH (sai vai — ký): người KHÔNG phải người ký thì không ký được', async () => {
    const fid2 = await creator.upload('trinh-ky-mau-02.pdf', await E.tinyPdf('De xuat 2'), 'application/pdf');
    const es2 = E.must(await creator.post('/esign', {
      file_id: fid2, title: 'Trinh ky 2', signers: [{ user_id: E.uid('gd.mau'), role: 'sign' }],
      sign_order: 'sequential', provider: 'internal',
    }), 'tạo hồ sơ ký 2');
    const r = await outsider.post(`/esign/${es2.id}/sign`, { password: process.env.E2E_PW, note: 'Ky ho (sai vai).' });
    const b = E.checkBlocked(r);
    assert.ok(b.blocked, `người ngoài KÝ ĐƯỢC hồ sơ không phải của mình (${r.status}) — LỖ QUYỀN: ${b.reason}`);
    assert.ok(b.humane, `chặn nhưng thông báo khó hiểu: ${JSON.stringify(b.message).slice(0, 200)}`);
  });

  await t.test('NGHỊCH (sai thứ tự — ký tuần tự): người ký thứ 2 không ký trước người thứ 1', async () => {
    const fid3 = await creator.upload('trinh-ky-mau-03.pdf', await E.tinyPdf('De xuat 3'), 'application/pdf');
    const es3 = E.must(await creator.post('/esign', {
      file_id: fid3, title: 'Trinh ky tuan tu', sign_order: 'sequential', provider: 'internal',
      signers: [{ user_id: E.uid('gd.mau'), role: 'sign' }, { user_id: E.uid('pgd.mau'), role: 'sign' }],
    }), 'tạo hồ sơ ký tuần tự');
    // pgd.mau là người ký THỨ HAI — ký trước khi gd.mau ký phải bị chặn.
    const pgd = await E.actor('pgd.mau');
    await pgd.post('/esign/signatures', { kind: 'signature', name: 'Chu ky mau', data_url: E.signaturePng(), is_default: true });
    const r = await pgd.post(`/esign/${es3.id}/sign`, { password: process.env.E2E_PW, note: 'Ky vuot thu tu.' });
    const b = E.checkBlocked(r);
    assert.ok(b.blocked, `người ký thứ 2 KÝ TRƯỚC được (${r.status}) — LỖ QUYỀN thứ tự ký: ${b.reason}`);
  });

  await t.test('NGHỊCH (sai vai — duyệt): người tạo không tự duyệt đề xuất của mình', async () => {
    const req2 = E.must(await creator.post('/requests', {
      type_id: type.id, title: 'De xuat tu duyet (phai bi chan)', submit: true,
      data: E.fillFields(full.fields, { creatorId: creator.id, seq: 9 }),
    }), 'tạo đề xuất để thử tự duyệt');
    const r = await creator.post(`/requests/${req2.id}/approve`, { note: 'Tu duyet (sai vai).' });
    const b = E.checkBlocked(r);
    assert.ok(b.blocked, `người tạo TỰ DUYỆT được đề xuất của mình (${r.status}) — LỖ QUYỀN: ${b.reason}`);
    assert.ok(b.humane, `chặn tự duyệt nhưng thông báo khó hiểu: ${JSON.stringify(b.message).slice(0, 200)}`);
  });
});
