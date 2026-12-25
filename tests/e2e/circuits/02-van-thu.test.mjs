// MẠCH 2 — VĂN THƯ: vào sổ VB đến → trình lãnh đạo → lãnh đạo chỉ đạo → chuyên viên xử lý → soạn VB đi →
// ký nháy → ký → phát hành (vào sổ). Mỗi bước ĐÚNG người theo vai; người soạn khác người ký.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../lib/e2e.mjs';

test('MẠCH 2 — Văn thư đến/đi', async (t) => {
  const clerk = await E.actor('vanthu.mau');     // văn thư (clerk)
  const leader = await E.actor('gd.mau');         // lãnh đạo chỉ đạo + ký
  const handler = await E.actor('cv1.hcth');      // chuyên viên xử lý + soạn
  const reviewer = await E.actor('tp.hcth');      // ký nháy
  const outsider = await E.actor('cv1.bt');       // không phải văn thư (sai vai)

  const meta = E.must(await clerk.get('/docs/meta'), 'đọc docs/meta');
  const leaderIds = (meta.leaderIds || []).length ? meta.leaderIds : [E.uid('gd.mau')];
  const leaderId = leaderIds.includes(E.uid('gd.mau')) ? E.uid('gd.mau') : leaderIds[0];
  const hcth = E.did('HCTH');

  let inId, outId;

  await t.test('THUẬN (đến): vào sổ → trình → chỉ đạo → xử lý xong', async () => {
    const fid = await clerk.upload('vb-den-mau.txt', 'Noi dung van ban den mau — du lieu gia.');
    const inc = E.must(await clerk.post('/docs/incoming', {
      received_date: E.d(-1), symbol: '777/UBND-VP', doc_date: E.d(-2), issuer: 'Uy ban nhan dan phuong Mau',
      type_code: 'CV', summary: 'V/v kiem thu dau-cuoi van thu (van ban mau)', urgency: 'normal', secrecy: 'normal',
      pages: 2, channel: 'qlvb', file_ids: [fid],
    }), 'vào sổ VB đến');
    inId = inc.id; assert.ok(inId);

    E.must(await clerk.post(`/docs/incoming/${inId}/submit`, { leader_id: leaderId, note: 'Kinh trinh lanh dao.' }), 'trình lãnh đạo');
    E.must(await leader.post(`/docs/incoming/${inId}/direct`, {
      direction: 'Giao Phong HCTH chu tri xu ly, bao cao ket qua (y kien mau).', mode: 'assign',
      main_user_id: E.uid('cv1.hcth'), main_dept_id: hcth, due_date: E.d(10),
    }), 'lãnh đạo chỉ đạo');
    E.must(await handler.post(`/docs/incoming/${inId}/complete`, { result: 'Da xu ly xong, co van ban tra loi (ket qua mau).' }), 'chuyên viên xử lý xong');
  });

  await t.test('THUẬN (đi): soạn → ký nháy → ký → phát hành', async () => {
    const draftId = await handler.upload('du-thao-mau.txt', 'Du thao van ban di mau — du lieu gia.');
    const out = E.must(await handler.post('/docs/outgoing', {
      type_code: 'CV', dept_id: hcth, summary: 'V/v tra loi kiem thu dau-cuoi van thu', sign_mode: 'gd',
      signer_id: E.uid('gd.mau'), reviewer_id: E.uid('tp.hcth'),
      recipients: 'Uy ban nhan dan phuong Mau; cac phong, to thuoc Ban', copies: 3,
      urgency: 'normal', secrecy: 'normal', file_ids: [draftId],
    }), 'soạn VB đi');
    outId = out.id; assert.ok(outId);

    E.must(await handler.post(`/docs/outgoing/${outId}/submit`, {}), 'trình ký nháy');
    E.must(await reviewer.post(`/docs/outgoing/${outId}/review`, { note: 'Da ky nhay (mau).' }), 'ký nháy');
    E.must(await leader.post(`/docs/outgoing/${outId}/sign`, { note: 'Da ky (mau).' }), 'ký');
    await clerk.upload('ban-da-ky-mau.txt', 'Ban da ky mau — du lieu gia.', 'text/plain', 'doc_outgoing_signed', outId);
    E.must(await clerk.post(`/docs/outgoing/${outId}/issue`, { issued_date: E.d(0), copies: 3, recipients: 'Nhu tren' }), 'phát hành');
  });

  await t.test('CSDL: VB đến đã xử lý xong, VB đi đã phát hành', () => {
    const inc = E.dbGet('SELECT status FROM doc_incoming WHERE id = ?', inId);
    assert.ok(inc && /done|complet|xong|processed/i.test(inc.status), `doc_incoming.status = ${inc && inc.status}`);
    const out = E.dbGet('SELECT status FROM doc_outgoing WHERE id = ?', outId);
    assert.ok(out && /issued|phat_hanh|published/i.test(out.status), `doc_outgoing.status = ${out && out.status}`);
  });

  await t.test('NGHỊCH (sai vai): người không phải văn thư không vào sổ VB đến', async () => {
    const fid = await outsider.upload('vb-den-saivai.txt', 'Du lieu gia.').catch(() => null);
    const r = await outsider.post('/docs/incoming', {
      received_date: E.d(-1), symbol: '778/SAI-VAI', doc_date: E.d(-2), issuer: 'Co quan Mau',
      type_code: 'CV', summary: 'Vao so sai vai (phai bi chan)', urgency: 'normal', secrecy: 'normal',
      pages: 1, channel: 'qlvb', file_ids: fid ? [fid] : [],
    });
    const b = E.checkBlocked(r);
    assert.ok(b.blocked, `người ngoài VÀO SỔ ĐƯỢC VB đến (${r.status}) — LỖ QUYỀN: ${b.reason}`);
    assert.ok(b.humane, `chặn nhưng thông báo khó hiểu: ${JSON.stringify(b.message).slice(0, 200)}`);
  });

  await t.test('NGHỊCH (sai thứ tự): phát hành VB đi khi CHƯA ký thì bị chặn', async () => {
    const draftId = await handler.upload('du-thao-chua-ky.txt', 'Du thao chua ky — du lieu gia.');
    const out = E.must(await handler.post('/docs/outgoing', {
      type_code: 'CV', dept_id: hcth, summary: 'VB di chua ky (phai bi chan phat hanh)', sign_mode: 'gd',
      signer_id: E.uid('gd.mau'), reviewer_id: E.uid('tp.hcth'), recipients: 'Noi nhan mau', copies: 1,
      urgency: 'normal', secrecy: 'normal', file_ids: [draftId],
    }), 'soạn VB đi (để thử phát hành sớm)');
    const r = await clerk.post(`/docs/outgoing/${out.id}/issue`, { issued_date: E.d(0), copies: 1, recipients: 'Nhu tren' });
    const b = E.checkBlocked(r);
    assert.ok(b.blocked, `VB đi CHƯA KÝ mà PHÁT HÀNH ĐƯỢC (${r.status}) — LỖ QUYỀN thứ tự: ${b.reason}`);
  });
});
