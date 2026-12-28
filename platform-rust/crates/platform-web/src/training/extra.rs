//! Phần chỉ có ở bản Rust: lộ trình học bắt buộc theo vị trí việc làm, đánh giá khóa học,
//! nhập câu hỏi từ Excel.
use super::*;

pub(super) fn routes() -> Router<crate::AppState> {
    Router::new()
        .route("/api/training/paths", get(paths_get).put(paths_put))
        .route("/api/training/learn/{id}/reviews", get(reviews_get).post(review_post))
        .route("/api/training/questions-template", get(question_template))
        .route("/api/training/quizzes/{qzid}/import", post(question_import))
}

// ── Lộ trình ─────────────────────────────────────────────────────────────────────────────────
async fn paths_get(Extension(svc): Svc, AuthUser(u): AuthUser) -> Out {
    need_manage(&u)?;
    let positions = if svc.table_exists("hrm_job_positions").await {
        all(&svc.db, "SELECT id, name FROM hrm_job_positions WHERE deleted_at IS NULL ORDER BY name", &[]).await
    } else {
        vec![]
    };
    ok(json!({
        "rows": all(&svc.db, "SELECT p.job_position_id, p.course_id, c.title, c.status FROM tr_paths p JOIN tr_courses c ON c.id = p.course_id AND c.deleted_at IS NULL ORDER BY c.title", &[]).await,
        "positions": positions,
        "courses": all(&svc.db, "SELECT id, title FROM tr_courses WHERE deleted_at IS NULL AND status = 'published' ORDER BY title", &[]).await,
    }))
}
/// Thay toàn bộ bộ khóa của một vị trí (`job_position_id` rỗng = mọi người mới).
async fn paths_put(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    need_manage(&u)?;
    let pos = b.get("job_position_id").and_then(Value::as_i64).filter(|p| *p > 0);
    let ids: Vec<i64> = b.get("course_ids").and_then(Value::as_array).ok_or_else(|| into_resp(bad("Danh sách khóa học không hợp lệ")))?.iter().filter_map(Value::as_i64).collect();
    for id in &ids {
        if count(&svc.db, "SELECT COUNT(*) FROM tr_courses WHERE id = ? AND deleted_at IS NULL AND status = 'published'", &[P::I(*id)]).await == 0 {
            return Err(into_resp(bad("Chỉ đưa được khóa đang mở vào lộ trình")));
        }
    }
    exec(&svc.db, "DELETE FROM tr_paths WHERE COALESCE(job_position_id, 0) = ?", &[P::I(pos.unwrap_or(0))]).await.map_err(into_resp)?;
    for id in &ids {
        exec(&svc.db, "INSERT OR IGNORE INTO tr_paths (job_position_id, course_id, created_by, created_at) VALUES (?, ?, ?, ?)", &[pos.map_or(P::N, P::I), P::I(*id), P::I(u.id), P::S(now_str())]).await.map_err(into_resp)?;
    }
    svc.audit(u.id, "training.path.update", "tr_path", pos, &format!("Đặt lộ trình học bắt buộc: {} khóa", ids.len())).await;
    ok(json!({ "ok": true }))
}

// ── Đánh giá khóa học ────────────────────────────────────────────────────────────────────────
async fn reviews_get(Extension(svc): Svc, AuthUser(u): AuthUser, Path(id): Path<String>) -> Out {
    let c = load_course(&svc, pid(&id)?).await?;
    let cid = vi(&c, "id");
    let a = svc.learner_access(&u, cid).await;
    if !a.content {
        return Err(into_resp(forbidden("Bạn chưa được ghi danh khóa học này")));
    }
    let rows = all(&svc.db, "SELECT r.rating, r.comment, r.updated_at, x.full_name, (r.user_id = ?) AS mine FROM tr_reviews r JOIN users x ON x.id = r.user_id WHERE r.course_id = ? ORDER BY r.updated_at DESC LIMIT 200", &[P::I(u.id), P::I(cid)]).await;
    let n = rows.len();
    let avg = (n > 0).then(|| (rows.iter().map(|r| vi(r, "rating")).sum::<i64>() as f64 / n as f64 * 10.0).round() / 10.0);
    let done = a.enrollment.as_ref().is_some_and(|e| vs(e, "status") == "completed");
    ok(json!({ "rows": rows, "average": avg, "count": n, "can_review": done }))
}
async fn review_post(Extension(svc): Svc, AuthUser(u): AuthUser, Path(id): Path<String>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    let c = load_course(&svc, pid(&id)?).await?;
    let cid = vi(&c, "id");
    if !svc.enrollment_of(cid, u.id).await.is_some_and(|e| vs(&e, "status") == "completed") {
        return Err(into_resp(forbidden("Chỉ người đã hoàn thành khóa được đánh giá")));
    }
    let rating = b.get("rating").and_then(Value::as_i64).filter(|r| (1..=5).contains(r)).ok_or_else(|| into_resp(bad("Chấm từ 1 đến 5")))?;
    let comment: String = b.get("comment").and_then(Value::as_str).unwrap_or("").trim().chars().take(2000).collect();
    let t = now_str();
    exec(&svc.db, "INSERT INTO tr_reviews (course_id, user_id, rating, comment, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(course_id, user_id) DO UPDATE SET rating = excluded.rating, comment = excluded.comment, updated_at = excluded.updated_at",
        &[P::I(cid), P::I(u.id), P::I(rating), P::S(comment), P::S(t.clone()), P::S(t)]).await.map_err(into_resp)?;
    ok(json!({ "ok": true }))
}

// ── Nhập câu hỏi từ Excel ────────────────────────────────────────────────────────────────────
const LETTERS: [&str; 6] = ["A", "B", "C", "D", "E", "F"];
const HEADERS: [&str; 11] = ["Loại", "Nội dung", "Phương án A", "Phương án B", "Phương án C", "Phương án D", "Phương án E", "Phương án F", "Đáp án đúng", "Điểm", "Giải thích"];

/// Một dòng bảng → thân yêu cầu giống khi nhập tay (để dùng chung luật kiểm tra).
fn row_body(r: &[String]) -> Result<Value, String> {
    let cell = |i: usize| r.get(i).map(|s| s.trim()).unwrap_or("");
    let ty = cell(0).to_lowercase();
    let ty = Q_TYPES.iter().find(|(k, l)| *k == ty || l.to_lowercase() == ty).map(|(k, _)| *k).or(match ty.as_str() {
        "tự luận" => Some("short"),
        "đúng/sai" | "đúng sai" => Some("truefalse"),
        _ => None,
    }).ok_or("Loại câu hỏi không hợp lệ (Một đáp án, Nhiều đáp án, Đúng hoặc sai, Tự luận ngắn)")?;
    let mut b = json!({ "type": ty, "text": cell(1) });
    let right = cell(8).to_uppercase();
    match ty {
        "truefalse" => b["correct_tf"] = json!(match right.as_str() { "ĐÚNG" | "TRUE" => "true", "SAI" | "FALSE" => "false", _ => return Err("Đáp án đúng phải là Đúng hoặc Sai".into()) }),
        "short" => {}
        _ => {
            let picked: Vec<&str> = right.split([',', ';', ' ']).filter(|s| !s.is_empty()).collect();
            if let Some(x) = picked.iter().find(|p| !LETTERS.iter().enumerate().any(|(i, l)| l == *p && !cell(2 + i).is_empty())) {
                return Err(format!("Đáp án đúng “{x}” không trùng phương án nào"));
            }
            b["options"] = Value::Array(LETTERS.iter().enumerate().filter(|(i, _)| !cell(2 + i).is_empty()).map(|(i, l)| json!({ "text": cell(2 + i), "correct": picked.contains(l) })).collect());
        }
    }
    if !cell(9).is_empty() {
        b["points"] = json!(cell(9).replace(',', ".").parse::<f64>().map_err(|_| "Điểm không phải là số")?);
    }
    if !cell(10).is_empty() {
        b["explanation"] = json!(cell(10));
    }
    Ok(b)
}
async fn question_template(AuthUser(u): AuthUser) -> Out {
    need_manage(&u)?;
    let sample = vec![["Một đáp án", "Câu hỏi ví dụ", "Phương án thứ nhất", "Phương án thứ hai", "", "", "", "", "A", "1", ""].map(String::from).to_vec()];
    let bytes = crate::docgen::xlsx_bytes("Câu hỏi", &HEADERS, &sample).map_err(|_| into_resp(bad("Không tạo được tệp mẫu")))?;
    Ok((
        [(axum::http::header::CONTENT_TYPE, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"), (axum::http::header::CONTENT_DISPOSITION, "attachment; filename=\"mau-cau-hoi.xlsx\"")],
        bytes,
    )
        .into_response())
}
/// `{ data_base64, commit }`: luôn kiểm tra cả tệp; chỉ ghi khi `commit` và không dòng nào lỗi.
async fn question_import(State(st): St, Extension(svc): Svc, AuthUser(u): AuthUser, Path(qzid): Path<String>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    use base64::Engine;
    guard_csrf(&h)?;
    need_manage(&u)?;
    let q = load_quiz(&svc, pid(&qzid)?).await?;
    let bytes = b.get("data_base64").and_then(Value::as_str).and_then(|s| base64::engine::general_purpose::STANDARD.decode(s).ok()).ok_or_else(|| into_resp(bad("Chọn tệp Excel")))?;
    let rows = crate::docgen::read_xlsx(&bytes).map_err(|_| into_resp(bad("Tệp không phải Excel .xlsx hợp lệ")))?;
    if rows.len() < 2 || rows.len() > 501 {
        return Err(into_resp(bad("Tệp cần dòng tiêu đề và từ 1 đến 500 câu hỏi")));
    }
    let (mut ready, mut errors) = (vec![], vec![]);
    for (i, r) in rows.iter().enumerate().skip(1) {
        if r.iter().all(|c| c.trim().is_empty()) {
            continue;
        }
        let checked = match row_body(r) {
            Err(e) => Err(e),
            Ok(body) => match validate(&body, QUESTION_RULES, false).and_then(|d| build_question(&d, None).map(|x| (d, x))) {
                Ok(v) => Ok(v),
                Err(resp) => Err(error_text(resp).await),
            },
        };
        match checked {
            Ok(v) => ready.push(v),
            Err(e) => errors.push(json!({ "row": i + 1, "error": e })),
        }
    }
    let commit = b.get("commit") == Some(&json!(true));
    if commit && !errors.is_empty() {
        return Err(into_resp(bad("Tệp còn dòng lỗi, chưa nhập câu nào")));
    }
    let valid = ready.len();
    if commit {
        let qz = vi(&q, "id");
        let mut sort = one(&svc.db, "SELECT COALESCE(MAX(sort_order),0) AS m FROM tr_questions WHERE quiz_id = ?", &[P::I(qz)]).await.map_or(0, |r| vi(&r, "m"));
        for (d, (opts, corr)) in ready {
            sort += 1;
            let t = now_str();
            let mut cols = d.cols(&["options", "correct_tf", "points", "sort_order", "active"]);
            cols.extend([
                ("options", crate::tables_svc::ps_(opts.as_deref())), ("correct", crate::tables_svc::ps_(corr.as_deref())),
                ("points", P::R(d.get("points").and_then(Value::as_f64).unwrap_or(1.0))), ("sort_order", P::I(sort)), ("active", P::I(1)),
                ("quiz_id", P::I(qz)), ("created_at", P::S(t.clone())), ("updated_at", P::S(t)),
            ]);
            insert(&svc.db, "tr_questions", &cols).await.map_err(into_resp)?;
        }
        svc.audit(u.id, "training.question.import", "tr_course", Some(vi(&q, "course_id")), &format!("Nhập {valid} câu hỏi vào bài kiểm tra {}", vs(&q, "title"))).await;
        emit(&st, "training.question.created", u.id, "tr_question", json!({ "course_id": vi(&q, "course_id") }));
    }
    ok(json!({ "valid": valid, "errors": errors, "imported": if commit { valid } else { 0 } }))
}
async fn error_text(resp: axum::response::Response) -> String {
    let b = axum::body::to_bytes(resp.into_body(), 16 * 1024).await.unwrap_or_default();
    serde_json::from_slice::<Value>(&b).ok().and_then(|v| v["error"].as_str().map(String::from)).unwrap_or_else(|| "Dòng không hợp lệ".into())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn row(cells: [&str; 11]) -> Vec<String> {
        cells.map(String::from).to_vec()
    }

    #[test]
    fn dong_excel_thanh_cau_hoi() {
        let b = row_body(&row(["Nhiều đáp án", "H?", "x", "y", "z", "", "", "", "a, c", "0,5", ""])).unwrap();
        assert_eq!(b["type"], "multi");
        assert_eq!(b["points"], json!(0.5));
        assert_eq!(b["options"].as_array().unwrap().iter().filter(|o| o["correct"] == json!(true)).count(), 2);
        assert_eq!(row_body(&row(["đúng/sai", "H?", "", "", "", "", "", "", "Sai", "", ""])).unwrap()["correct_tf"], "false");
        assert!(row_body(&row(["Một đáp án", "H?", "x", "y", "", "", "", "", "D", "", ""])).is_err(), "đáp án trỏ vào phương án trống");
        assert!(row_body(&row(["khác", "H?", "", "", "", "", "", "", "", "", ""])).is_err());
    }
}
