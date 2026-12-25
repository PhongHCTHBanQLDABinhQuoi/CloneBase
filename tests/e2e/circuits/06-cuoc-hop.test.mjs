// MẠCH 6 — CUỘC HỌP: tạo → mời → điểm danh → kết luận → SINH VIỆC TỪ KẾT LUẬN.
// Người tạo/thư ký khác người dự; điểm danh chỉ chủ trì/thư ký/người tạo; kết luận có người thực hiện ⇒ sinh việc.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../lib/e2e.mjs';

// datetime địa phương "YYYY-MM-DD HH:MM" lệch `min` phút so với bây giờ.
function localDt(min) {
  const t = new Date(Date.now() + min * 60000);
  const p = (n) => String(n).padStart(2, '0');
  return `${t.getFullYear()}-${p(t.getMonth() + 1)}-${p(t.getDate())} ${p(t.getHours())}:${p(t.getMinutes())}`;
}

test('MẠCH 6 — Cuộc họp', async (t) => {
  const secretary = await E.actor('cv1.hcth');    // thư ký (người tạo)
  const chair = await E.actor('gd.mau');           // chủ trì
  const member = await E.actor('tp.qlct');         // thành viên (mời)
  const outsider = await E.actor('cv1.bt');        // không trong thành phần (sai vai)

  let meetingId, conclId, taskId;

  await t.test('THUẬN: tạo (đang diễn ra) → mời → điểm danh → kết luận sinh việc → biên bản', async () => {
    const mt = E.must(await secretary.post('/meetings', {
      title: 'Hop kiem thu dau-cuoi (mau)', kind: 'topic',
      start_at: localDt(-20), end_at: localDt(90),
      chair_id: E.uid('gd.mau'), secretary_id: E.uid('cv1.hcth'),
      member_ids: [E.uid('tp.hcth'), E.uid('tp.qlct'), E.uid('kt.mau')],
      agenda: 'Noi dung chuong trinh mau:\n1. Bao cao\n2. Thao luan\n3. Ket luan',
      location: 'Phong hop mau',
    }), 'tạo cuộc họp');
    meetingId = mt.id; assert.ok(meetingId);

    // mời/phản hồi: một thành viên xác nhận dự
    E.must(await member.post(`/meetings/${meetingId}/respond`, { response: 'accept', note: '' }), 'thành viên nhận lời');

    // điểm danh (thư ký)
    E.must(await secretary.put(`/meetings/${meetingId}/attendance`, {
      items: [{ user_id: E.uid('tp.hcth'), status: 'present' }, { user_id: E.uid('tp.qlct'), status: 'present' }, { user_id: E.uid('kt.mau'), status: 'absent_excused' }],
    }), 'điểm danh');

    // kết luận có người thực hiện ⇒ SINH VIỆC
    const concl = E.must(await secretary.post(`/meetings/${meetingId}/conclusions`, {
      content: 'Giao Phong HCTH hoan thien ho so truoc han (ket luan mau).', assignee_id: E.uid('tp.hcth'), due_date: E.d(10), assign: true,
    }), 'ghi kết luận');
    conclId = concl.id; taskId = concl.task_id;
    assert.ok(taskId, `kết luận có người thực hiện phải SINH VIỆC (task_id), nhận: ${JSON.stringify(concl).slice(0, 160)}`);

    E.must(await secretary.put(`/meetings/${meetingId}/minutes`, { minutes: 'Bien ban mau cuoc hop. Du lieu gia.' }), 'ghi biên bản');
  });

  await t.test('CSDL: cuộc họp, kết luận và việc sinh ra tồn tại', () => {
    const m = E.dbGet('SELECT id, status FROM mt_meetings WHERE id = ?', meetingId);
    assert.ok(m, 'phải có bản ghi cuộc họp');
    const c = E.dbGet('SELECT task_id, assignee_id FROM mt_conclusions WHERE id = ?', conclId);
    assert.ok(c && c.task_id, `mt_conclusions.task_id = ${c && c.task_id}`);
    const tk = E.dbGet('SELECT id, assignee_id FROM tasks WHERE id = ?', c.task_id);
    assert.ok(tk, 'việc sinh từ kết luận phải tồn tại trong bảng tasks');
    assert.equal(Number(tk.assignee_id), E.uid('tp.hcth'), 'việc sinh ra phải giao đúng người trong kết luận');
  });

  await t.test('NGHỊCH (sai vai): người ngoài thành phần không ghi kết luận', async () => {
    const r = await outsider.post(`/meetings/${meetingId}/conclusions`, { content: 'Ket luan sai vai (phai bi chan).', assignee_id: E.uid('cv1.bt'), due_date: E.d(10) });
    const b = E.checkBlocked(r);
    assert.ok(b.blocked, `người ngoài GHI KẾT LUẬN ĐƯỢC (${r.status}) — LỖ QUYỀN: ${b.reason}`);
    assert.ok(b.humane, `chặn nhưng thông báo khó hiểu: ${JSON.stringify(b.message).slice(0, 200)}`);
  });

  await t.test('NGHỊCH (sai thứ tự): điểm danh cuộc họp CHƯA tới giờ thì bị chặn', async () => {
    const future = E.must(await secretary.post('/meetings', {
      title: 'Hop tuong lai (thu diem danh som)', kind: 'topic',
      start_at: localDt(3 * 24 * 60), end_at: localDt(3 * 24 * 60 + 90),
      chair_id: E.uid('gd.mau'), secretary_id: E.uid('cv1.hcth'),
      member_ids: [E.uid('tp.hcth')], agenda: 'Mau', location: 'Phong hop mau',
    }), 'tạo cuộc họp tương lai');
    const r = await secretary.put(`/meetings/${future.id}/attendance`, { items: [{ user_id: E.uid('tp.hcth'), status: 'present' }] });
    const b = E.checkBlocked(r);
    assert.ok(b.blocked, `điểm danh cuộc họp CHƯA TỚI GIỜ vẫn chạy (${r.status}) — LỖ QUYỀN thứ tự: ${b.reason}`);
  });
});
