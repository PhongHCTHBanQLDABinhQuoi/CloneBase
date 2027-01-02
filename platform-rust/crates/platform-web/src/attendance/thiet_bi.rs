//! Dòng 480 — ĐƯỜNG NỐI SỐNG với máy chấm công: khai báo máy, cấp khóa, và nhận từng lần quẹt do máy
//! (hoặc phần mềm đi kèm máy) **tự đẩy lên**, thay cho việc xuất tệp rồi mang vào nhập tay.
//!
//! Tuyến nhận đẩy `POST /api/attendance/devices/{serial}/punches` **không dùng phiên đăng nhập** —
//! máy chấm công không đăng nhập được. Nó tự bảo vệ bằng:
//! * khóa thiết bị gửi ở `X-Device-Key` (máy chủ chỉ giữ SHA-256; khóa thật hiện đúng một lần);
//! * dải IP cho phép (cùng cú pháp với dải IP chấm công) — để trống thì khóa là thứ duy nhất chặn;
//! * đúng các luật như khi nhập tệp: bỏ trùng theo `punch_dedupe_seconds`, chặn thời điểm tương lai,
//!   chặn tháng đã chốt bảng công. Máy đẩy lại lần thứ hai vẫn an toàn (bỏ qua trùng).
//!
//! Ghi `source = 'device_push'` để phân biệt với `'device'` (nhập từ tệp) trong nhật ký.
use super::engine as E;
use super::svc::{bd, fb, Svc, PERM_MANAGE};
use crate::auth::AuthUser;
use crate::meetings::{guard_csrf, ok, Out};
use crate::tables_svc::{all, now_ts, one, run, vi, vs, P, R};
use axum::extract::Path;
use axum::http::HeaderMap;
use axum::{Extension, Json};
use platform_core::User;
use serde_json::{json, Value};
use std::collections::{HashMap, HashSet};

/// Một lần đẩy tối đa bấy nhiêu lần quẹt. Máy để dồn vài ngày vẫn đủ, mà không ai đẩy được tệp khổng lồ.
const TOI_DA_MOT_LAN: usize = 2000;

fn txt(b: &Value, k: &str, max: usize) -> Option<String> {
    b.get(k).and_then(Value::as_str).map(|s| s.trim().chars().take(max).collect::<String>()).filter(|s| !s.is_empty())
}

/// Sinh khóa thiết bị: 64 ký tự hex.
fn sinh_khoa() -> R<String> {
    let mut b = [0u8; 32];
    if getrandom::fill(&mut b).is_err() {
        return bd("Không sinh được khóa thiết bị");
    }
    Ok(b.iter().map(|x| format!("{x:02x}")).collect())
}

fn che(mut d: Value) -> Value {
    // key_hash KHÔNG bao giờ ra khỏi máy chủ: lộ băm là lộ thứ để dò khóa ngoại tuyến.
    if let Value::Object(m) = &mut d {
        m.remove("key_hash");
    }
    d
}

// ───────────────────────── quản lý thiết bị (cần quyền) ─────────────────────────

pub(super) async fn list(Extension(s): Extension<Svc>, AuthUser(u): AuthUser) -> Out {
    Svc::need_manage(&u)?;
    let rows = all(
        &s.db,
        "SELECT d.*, u.full_name AS created_by_name FROM att_devices d LEFT JOIN users u ON u.id = d.created_by \
         WHERE d.deleted_at IS NULL ORDER BY d.id",
        &[],
    )
    .await;
    ok(Value::Array(rows.into_iter().map(che).collect()))
}

pub(super) async fn create(Extension(s): Extension<Svc>, AuthUser(u): AuthUser, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    Svc::need_manage(&u)?;
    let Some(serial) = txt(&b, "serial", 100) else { return bd("Thiếu số máy (serial) của thiết bị") };
    let name = txt(&b, "name", 200);
    let ip_allow = kiem_dai_ip(&b)?;
    if one(&s.db, "SELECT id FROM att_devices WHERE serial = ? AND deleted_at IS NULL", &[P::S(serial.clone())]).await.is_some() {
        return bd("Đã khai báo một thiết bị trùng số máy này");
    }
    let khoa = sinh_khoa()?;
    let t = now_ts();
    run(
        &s.db,
        "INSERT INTO att_devices (serial, name, key_hash, key_prefix, ip_allow, is_active, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?)",
        &[
            P::S(serial.clone()),
            name.clone().map_or(P::N, P::S),
            P::S(platform_core::auth::hash_token(&khoa)),
            P::S(khoa[..6].to_string()),
            ip_allow.clone().map_or(P::N, P::S),
            P::I(u.id),
            P::S(t.clone()),
            P::S(t),
        ],
    )
    .await?;
    let id = one(&s.db, "SELECT id FROM att_devices WHERE serial = ? AND deleted_at IS NULL", &[P::S(serial.clone())]).await.map(|r| vi(&r, "id")).unwrap_or(0);
    s.audit(u.id, "attendance.device.create", "att_device", Some(id), &format!("Khai báo máy chấm công “{serial}”")).await;
    // Khóa thật hiện ĐÚNG MỘT LẦN ở đây. Không tuyến nào đọc lại được.
    ok(json!({ "ok": true, "id": id, "serial": serial, "key": khoa, "ghi_chu": "Khóa chỉ hiện một lần — chép ngay vào phần mềm của máy chấm công. Mất thì cấp lại." }))
}

fn kiem_dai_ip(b: &Value) -> R<Option<String>> {
    match b.get("ip_allow").and_then(Value::as_str).map(str::trim) {
        None | Some("") => Ok(None),
        Some(t) => {
            // Dải sai cú pháp mà vẫn lưu thì đến lúc máy đẩy mới vỡ, lúc đó không ai biết vì sao.
            let (rules, errs) = E::parse_ip_rules(t);
            if rules.is_empty() || !errs.is_empty() {
                return bd("Dải IP không hợp lệ (ví dụ: 192.168.1.0/24, 10.0.0.5)");
            }
            Ok(Some(t.chars().take(1000).collect()))
        }
    }
}

pub(super) async fn update(Extension(s): Extension<Svc>, AuthUser(u): AuthUser, h: HeaderMap, Path(id): Path<i64>, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    Svc::need_manage(&u)?;
    let cu = one(&s.db, "SELECT * FROM att_devices WHERE id = ? AND deleted_at IS NULL", &[P::I(id)]).await;
    let Some(cu) = cu else { return fb("Không tìm thấy thiết bị") };
    let name = txt(&b, "name", 200).or_else(|| Some(vs(&cu, "name")).filter(|x| !x.is_empty()));
    let ip_allow = match b.get("ip_allow") {
        Some(_) => kiem_dai_ip(&b)?,
        None => Some(vs(&cu, "ip_allow")).filter(|x| !x.is_empty()),
    };
    let act = b.get("is_active").and_then(Value::as_bool).unwrap_or(vi(&cu, "is_active") != 0) as i64;
    run(
        &s.db,
        "UPDATE att_devices SET name = ?, ip_allow = ?, is_active = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL",
        &[name.map_or(P::N, P::S), ip_allow.map_or(P::N, P::S), P::I(act), P::S(now_ts()), P::I(id)],
    )
    .await?;
    s.audit(u.id, "attendance.device.update", "att_device", Some(id), &format!("Sửa thiết bị chấm công “{}”", vs(&cu, "serial"))).await;
    ok(json!({"ok": true}))
}

/// Cấp lại khóa: khóa cũ mất hiệu lực NGAY. Dùng khi nghi lộ khóa hoặc đổi máy.
pub(super) async fn rotate(Extension(s): Extension<Svc>, AuthUser(u): AuthUser, h: HeaderMap, Path(id): Path<i64>) -> Out {
    guard_csrf(&h)?;
    Svc::need_manage(&u)?;
    let Some(cu) = one(&s.db, "SELECT * FROM att_devices WHERE id = ? AND deleted_at IS NULL", &[P::I(id)]).await else {
        return fb("Không tìm thấy thiết bị");
    };
    let khoa = sinh_khoa()?;
    run(
        &s.db,
        "UPDATE att_devices SET key_hash = ?, key_prefix = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL",
        &[P::S(platform_core::auth::hash_token(&khoa)), P::S(khoa[..6].to_string()), P::S(now_ts()), P::I(id)],
    )
    .await?;
    s.audit(u.id, "attendance.device.rotate", "att_device", Some(id), &format!("Cấp lại khóa thiết bị “{}” (khóa cũ hết hiệu lực)", vs(&cu, "serial"))).await;
    ok(json!({ "ok": true, "key": khoa, "ghi_chu": "Khóa cũ đã hết hiệu lực ngay. Chép khóa mới vào phần mềm của máy." }))
}

pub(super) async fn delete_one(Extension(s): Extension<Svc>, AuthUser(u): AuthUser, h: HeaderMap, Path(id): Path<i64>) -> Out {
    guard_csrf(&h)?;
    Svc::need_manage(&u)?;
    let Some(cu) = one(&s.db, "SELECT * FROM att_devices WHERE id = ? AND deleted_at IS NULL", &[P::I(id)]).await else {
        return fb("Không tìm thấy thiết bị");
    };
    run(&s.db, "UPDATE att_devices SET deleted_at = ? WHERE id = ?", &[P::S(now_ts()), P::I(id)]).await?;
    // Các lần chấm đã nhận thì GIỮ NGUYÊN: gỡ máy không có nghĩa là xóa công của người ta.
    s.audit(u.id, "attendance.device.delete", "att_device", Some(id), &format!("Gỡ thiết bị chấm công “{}”", vs(&cu, "serial"))).await;
    ok(json!({"ok": true}))
}

// ───────────────────────── máy tự đẩy (không phiên đăng nhập) ─────────────────────────

pub(super) async fn push(
    Extension(s): Extension<Svc>,
    // Tham số đường dẫn tên là `id` vì axum đòi các tuyến cùng vị trí phải cùng tên tham số; ở tuyến này
    // nó là SỐ MÁY (serial), không phải khóa chính.
    Path(serial): Path<String>,
    h: HeaderMap,
    Json(b): Json<Value>,
) -> Out {
    // KHÔNG guard_csrf: đây không phải trình duyệt và không có cookie phiên — khóa thiết bị là thứ xác thực.
    let serial: String = serial.trim().chars().take(100).collect();
    let khoa = h.get("x-device-key").and_then(|v| v.to_str().ok()).unwrap_or("").trim().to_string();
    let dev = one(&s.db, "SELECT * FROM att_devices WHERE serial = ? AND deleted_at IS NULL", &[P::S(serial.clone())]).await;
    // Sai số máy và sai khóa trả CÙNG một lỗi: đừng để kẻ lạ dò ra máy nào có thật.
    let Some(dev) = dev.filter(|d| !khoa.is_empty() && platform_core::auth::hash_token(&khoa) == vs(d, "key_hash")) else {
        return fb("Số máy hoặc khóa thiết bị không đúng");
    };
    if vi(&dev, "is_active") == 0 {
        return fb("Thiết bị đang tắt");
    }
    let ip = crate::auth::client_ip(&h);
    let dai = vs(&dev, "ip_allow");
    if !dai.trim().is_empty() && !E::ip_allowed(&ip, &dai) {
        s.audit(0, "attendance.device.push_denied", "att_device", vi(&dev, "id").into(), &format!("Máy “{serial}” đẩy từ IP ngoài dải: {ip}")).await;
        return fb("IP này không nằm trong dải cho phép của thiết bị");
    }

    let list = b.get("punches").and_then(Value::as_array).cloned().unwrap_or_default();
    if list.is_empty() {
        return bd("Không có lần chấm nào trong gói gửi lên");
    }
    if list.len() > TOI_DA_MOT_LAN {
        return bd(format!("Mỗi lần chỉ nhận tối đa {TOI_DA_MOT_LAN} lần chấm"));
    }

    // Bảng tra nhân sự: theo tên đăng nhập HOẶC mã nhân viên, như khi nhập tệp.
    let mut map: HashMap<String, i64> = HashMap::new();
    for r in all(&s.db, "SELECT id, username, employee_code FROM users WHERE deleted_at IS NULL", &[]).await {
        map.insert(vs(&r, "username").to_lowercase(), vi(&r, "id"));
        let ec = vs(&r, "employee_code");
        if !ec.trim().is_empty() {
            map.insert(ec.trim().to_lowercase(), vi(&r, "id"));
        }
    }
    let dedupe = s.num("punch_dedupe_seconds").await as i64;
    let now_abs = E::ts_to_abs(&now_ts());
    let mut bo_qua: Vec<Value> = vec![];
    let mut locked_cache: HashMap<String, bool> = HashMap::new();
    struct Ung {
        uid: i64,
        ts: String,
        kind: Option<String>,
        abs: i64,
    }
    let mut ung: Vec<Ung> = vec![];
    for (i, p) in list.iter().enumerate() {
        let nguoi = txt(p, "user", 100).or_else(|| txt(p, "employee_code", 100)).unwrap_or_default();
        let Some(uid) = map.get(&nguoi.to_lowercase()).copied() else {
            bo_qua.push(json!({"index": i, "reason": format!("Không tìm thấy nhân sự “{}”", nguoi.chars().take(40).collect::<String>())}));
            continue;
        };
        // Giờ máy gửi lên: chấp nhận "yyyy-mm-dd hh:mm[:ss]" và "yyyy-mm-ddThh:mm[:ss]".
        let ts_raw = txt(p, "ts", 40).unwrap_or_default().replace('T', " ");
        let ts = match E::parse_date_time(&ts_raw, None) {
            Some(x) => x,
            None => {
                bo_qua.push(json!({"index": i, "reason": format!("Thời điểm “{}” không đọc được", ts_raw.chars().take(40).collect::<String>())}));
                continue;
            }
        };
        let abs = E::ts_to_abs(&ts);
        if abs > now_abs + 300 {
            bo_qua.push(json!({"index": i, "reason": format!("Thời điểm {ts} ở tương lai")}));
            continue;
        }
        let m = ts[..7].to_string();
        let locked = match locked_cache.get(&m) {
            Some(v) => *v,
            None => {
                let v = s.is_locked(&m).await;
                locked_cache.insert(m.clone(), v);
                v
            }
        };
        if locked {
            bo_qua.push(json!({"index": i, "reason": format!("Bảng công tháng {} đã chốt", &m)}));
            continue;
        }
        let kind = txt(p, "kind", 20);
        ung.push(Ung { uid, ts, kind, abs });
    }
    ung.sort_by(|a, b| a.uid.cmp(&b.uid).then(a.abs.cmp(&b.abs)));

    // Bỏ trùng: vừa với những lần đã có trong sổ, vừa trong chính gói này.
    let mut da_co: HashMap<i64, Vec<i64>> = HashMap::new();
    if !ung.is_empty() {
        let uids: Vec<i64> = ung.iter().map(|x| x.uid).collect::<HashSet<_>>().into_iter().collect();
        let lo = E::abs_to_ts(ung.iter().map(|x| x.abs).min().unwrap_or(0) - dedupe);
        let hi = E::abs_to_ts(ung.iter().map(|x| x.abs).max().unwrap_or(0) + dedupe);
        let mut p = vec![P::S(lo), P::S(hi)];
        p.extend(uids.iter().map(|i| P::I(*i)));
        let sql = format!(
            "SELECT user_id, ts FROM att_punches WHERE deleted_at IS NULL AND ts BETWEEN ? AND ? AND user_id IN ({})",
            vec!["?"; uids.len()].join(",")
        );
        for r in all(&s.db, &sql, &p).await {
            da_co.entry(vi(&r, "user_id")).or_default().push(E::ts_to_abs(&vs(&r, "ts")));
        }
    }
    let mut nhan: Vec<&Ung> = vec![];
    let mut trung = 0usize;
    let mut cuoi: HashMap<i64, i64> = HashMap::new();
    for x in &ung {
        let ex = da_co.get(&x.uid);
        let last = cuoi.get(&x.uid);
        if ex.is_some_and(|v| v.iter().any(|a| (a - x.abs).abs() <= dedupe)) || last.is_some_and(|l| x.abs - l <= dedupe) {
            trung += 1;
            continue;
        }
        nhan.push(x);
        cuoi.insert(x.uid, x.abs);
    }

    let t = now_ts();
    for x in &nhan {
        run(
            &s.db,
            "INSERT INTO att_punches (user_id, ts, kind, source, device, ip, created_at) VALUES (?, ?, ?, 'device_push', ?, ?, ?)",
            &[P::I(x.uid), P::S(x.ts.clone()), x.kind.clone().map_or(P::N, P::S), P::S(serial.clone()), P::S(ip.clone()), P::S(t.clone())],
        )
        .await?;
    }
    run(
        &s.db,
        "UPDATE att_devices SET last_seen_at = ?, last_ip = ?, push_count = push_count + 1 WHERE id = ?",
        &[P::S(t), P::S(ip), P::I(vi(&dev, "id"))],
    )
    .await?;
    ok(json!({
        "ok": true, "received": list.len(), "saved": nhan.len(), "duplicates": trung,
        "skipped": bo_qua.len(), "skipped_detail": bo_qua.into_iter().take(100).collect::<Vec<_>>(),
    }))
}

/// Ai có quyền quản lý chấm công mới thấy được tuyến này (dùng trong kiểm thử và màn hình khai báo).
pub(super) fn can(u: &User) -> bool {
    u.can(PERM_MANAGE)
}
