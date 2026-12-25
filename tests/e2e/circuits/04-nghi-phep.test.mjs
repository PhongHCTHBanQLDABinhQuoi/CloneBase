// MẠCH 4 — NGHỈ PHÉP: nộp đơn (đúng luật trước ≥3 ngày làm việc) → trưởng phòng duyệt → trừ quỹ phép →
// hiện trên lịch. Người nộp khác người duyệt.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../lib/e2e.mjs';

// Duyệt bằng ĐÚNG người duyệt: thử approver_id trước, rồi trưởng phòng / giám đốc.
async function approveBy(reqId, approverId) {
  const cands = [E.usernameOf(approverId), 'tp.hcth', 'gd.mau', 'pgd.mau'].filter(Boolean);
  for (const un of [...new Set(cands)]) {
    const cl = await E.actor(un);
    const r = await cl.post(`/timeoff/requests/${reqId}/approve`, { note: 'Dong y (mau).' });
    if (r.status < 400) return { ok: true, by: un };
  }
  return { ok: false };
}

test('MẠCH 4 — Nghỉ phép', async (t) => {
  const applicant = await E.actor('cv1.hcth');
  const outsider = await E.actor('cv1.qlct');     // không phải người duyệt (sai vai)
  const types = E.must(await applicant.get('/timeoff/types'), 'đọc loại nghỉ');
  const list = Array.isArray(types) ? types : (types.rows || types.items || []);
  const pn = list.find((x) => x.code === 'PN') || list[0];
  assert.ok(pn, 'cần ít nhất một loại nghỉ');

  let reqId, approverId;

  await t.test('THUẬN: nộp đúng luật (trước ≥3 ngày làm việc) → duyệt', async () => {
    const req = E.must(await applicant.post('/timeoff/requests', {
      type_id: pn.id, reason: 'Nghi phep nam, giai quyet viec gia dinh (ly do mau).',
      from_date: E.dWork(8), to_date: E.dWork(8), unit: 'day', from_part: 'full', to_part: 'full',
      handover_user_id: E.uid('vanthu.mau'), handover_note: 'Ban giao cong viec (mau).',
    }), 'nộp đơn nghỉ');
    reqId = req.id; approverId = req.approver_id;
    assert.ok(reqId);
    const res = await approveBy(reqId, approverId);
    assert.ok(res.ok, 'không có người duyệt hợp lệ nào duyệt được đơn');
  });

  await t.test('CSDL: đơn đã duyệt', () => {
    const row = E.dbGet('SELECT status, user_id FROM to_requests WHERE id = ?', reqId);
    assert.ok(row && row.status === 'approved', `to_requests.status = ${row && row.status}`);
    assert.equal(Number(row.user_id), E.uid('cv1.hcth'));
  });

  await t.test('Hiện trên lịch nghỉ', async () => {
    const day = E.dWork(8);
    const cal = await applicant.get(`/timeoff/calendar?from=${day}&to=${day}`);
    assert.ok(cal.status === 200, `calendar trả ${cal.status}`);
    const txt = JSON.stringify(cal.data);
    assert.ok(txt.includes(`"request_id":${reqId}`) || txt.includes(String(E.uid('cv1.hcth'))),
      'đơn đã duyệt phải hiện trên lịch nghỉ');
  });

  await t.test('NGHỊCH (sai vai): người ngoài không duyệt được đơn của người khác', async () => {
    const req = E.must(await applicant.post('/timeoff/requests', {
      type_id: pn.id, reason: 'Nghi phep (don de thu sai vai).', from_date: E.dWork(20), to_date: E.dWork(20),
      unit: 'day', from_part: 'full', to_part: 'full',
    }), 'nộp đơn để thử sai vai');
    const r = await outsider.post(`/timeoff/requests/${req.id}/approve`, { note: 'Duyet ho (sai vai).' });
    const b = E.checkBlocked(r);
    assert.ok(b.blocked, `người ngoài DUYỆT ĐƯỢC đơn của người khác (${r.status}) — LỖ QUYỀN: ${b.reason}`);
    assert.ok(b.humane, `chặn nhưng thông báo khó hiểu: ${JSON.stringify(b.message).slice(0, 200)}`);
  });

  await t.test('NGHỊCH (sai vai — tự duyệt): người nộp không tự duyệt đơn của mình', async () => {
    const req = E.must(await applicant.post('/timeoff/requests', {
      type_id: pn.id, reason: 'Nghi phep (don de thu tu duyet).', from_date: E.dWork(29), to_date: E.dWork(29),
      unit: 'day', from_part: 'full', to_part: 'full',
    }), 'nộp đơn để thử tự duyệt');
    const r = await applicant.post(`/timeoff/requests/${req.id}/approve`, { note: 'Tu duyet (sai vai).' });
    const b = E.checkBlocked(r);
    assert.ok(b.blocked, `người nộp TỰ DUYỆT đơn của mình (${r.status}) — LỖ QUYỀN: ${b.reason}`);
  });

  await t.test('NGHỊCH (sai thứ tự): duyệt đơn đã bị TỪ CHỐI thì bị chặn', async () => {
    const req = E.must(await applicant.post('/timeoff/requests', {
      type_id: pn.id, reason: 'Nghi phep (don de thu da tu choi).', from_date: E.dWork(38), to_date: E.dWork(38),
      unit: 'day', from_part: 'full', to_part: 'full',
    }), 'nộp đơn để thử duyệt-sau-từ-chối');
    // người duyệt hợp lệ từ chối trước
    const cands = [E.usernameOf(req.approver_id), 'tp.hcth', 'gd.mau', 'pgd.mau'].filter(Boolean);
    let rejecter = null;
    for (const un of [...new Set(cands)]) {
      const cl = await E.actor(un);
      const rr = await cl.post(`/timeoff/requests/${req.id}/reject`, { reason: 'Chua bo tri duoc nguoi thay (mau).' });
      if (rr.status < 400) { rejecter = cl; break; }
    }
    assert.ok(rejecter, 'cần một người duyệt hợp lệ để từ chối trước');
    const r = await rejecter.post(`/timeoff/requests/${req.id}/approve`, { note: 'Duyet lai don da tu choi (sai thu tu).' });
    const b = E.checkBlocked(r);
    assert.ok(b.blocked, `đơn ĐÃ TỪ CHỐI mà DUYỆT LẠI ĐƯỢC (${r.status}) — LỖ QUYỀN thứ tự: ${b.reason}`);
  });
});
