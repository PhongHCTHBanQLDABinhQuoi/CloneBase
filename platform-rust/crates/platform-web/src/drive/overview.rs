//! Phần của phân hệ cho `/api/search` và `/api/home/summary` (đợt 3, w6). Bản gốc: server/modules/drive/index.js.

use super::DriveService;
use crate::tables_svc::{vi, vs};
use platform_core::User;
use serde_json::{json, Value};
use sqlx::SqlitePool;

fn service(db: &SqlitePool) -> DriveService {
    let up = std::env::var("UPLOAD_DIR").unwrap_or_else(|_| "../data/uploads".to_string());
    DriveService::new(db.clone(), up.into())
}
fn folder_or_file(it: &Value) -> &'static str {
    if vs(it, "type") == "folder" { "Thư mục" } else { "Tệp" }
}

pub(crate) async fn search(db: &SqlitePool, u: &User, q: &str) -> anyhow::Result<Vec<Value>> {
    let svc = service(db);
    let cx = svc.cx(u).await;
    let mut out = vec![];
    for it in svc.search(&cx, q, 10).await {
        let link = svc.link_of(&cx, &vs(&it, "type"), &it).await;
        out.push(json!({ "type": "Tài liệu", "title": it["name"], "subtitle": format!("{}, {}", folder_or_file(&it), vs(&it, "location")), "link": link }));
    }
    Ok(out)
}

pub(crate) async fn summary(db: &SqlitePool, u: &User) -> anyhow::Result<Option<Value>> {
    let svc = service(db);
    let cx = svc.cx(u).await;
    let (mut items, files) = svc.shared_items(&cx).await;
    items.extend(files);
    items.sort_by(|a, b| vs(b, "shared_at").cmp(&vs(a, "shared_at")));
    let items: Vec<Value> = items
        .iter()
        .take(6)
        .map(|it| {
            let s = vs(it, "shared_at");
            let day = if s.is_empty() { String::new() } else { format!("{}/{}/{}", s.get(8..10).unwrap_or(""), s.get(5..7).unwrap_or(""), s.get(0..4).unwrap_or("")) };
            let id = vi(it, "id");
            let edit = vs(it, "share_permission") == "edit";
            json!({
                "title": it["name"],
                "link": if vs(it, "type") == "folder" { format!("/drive?folder={id}") } else { format!("/drive?space=shared&file={id}") },
                "subtitle": format!("{}, {} chia sẻ {day}", folder_or_file(it), vs(it, "shared_by_name")),
                "badge": if edit { "Chỉnh sửa" } else { "Xem" },
                "badgeColor": if edit { "orange" } else { "blue" },
            })
        })
        .collect();
    Ok(Some(json!({
        "lists": [{ "title": "Tài liệu mới được chia sẻ với tôi", "link": "/drive?space=shared", "icon": "folder", "emptyText": "Chưa có tài liệu nào được chia sẻ", "items": items }],
    })))
}
