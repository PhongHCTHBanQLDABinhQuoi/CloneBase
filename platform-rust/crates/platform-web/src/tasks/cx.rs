//! Ngữ cảnh một request: một giao dịch SQLite + người dùng + sự kiện chờ phát sau COMMIT.
//! Truy vấn trả JSON theo đúng tên cột (như `db.all` bên Node) để port sát từng tuyến.

use crate::auth::{csrf_ok, err};
use crate::events::Events;
use crate::AppState;
use axum::http::{HeaderMap, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::Json;
use platform_core::{PgPool, User};
use serde_json::{json, Map, Value};
use sqlx::{Column, Row, Sqlite, Transaction, TypeInfo, ValueRef};

pub struct E(pub StatusCode, pub String);
pub type R<T = Response> = Result<T, E>;
impl IntoResponse for E {
    fn into_response(self) -> Response {
        err(self.0, &self.1)
    }
}
impl From<sqlx::Error> for E {
    fn from(e: sqlx::Error) -> Self {
        tracing::error!("tasks: lỗi CSDL: {e}");
        E(StatusCode::INTERNAL_SERVER_ERROR, "lỗi truy vấn".into())
    }
}
pub fn bad(m: impl Into<String>) -> E {
    E(StatusCode::BAD_REQUEST, m.into())
}
pub fn forbidden(m: impl Into<String>) -> E {
    E(StatusCode::FORBIDDEN, m.into())
}
pub fn no_perm() -> E {
    forbidden("Bạn không có quyền thực hiện thao tác này")
}
pub fn not_found(m: impl Into<String>) -> E {
    E(StatusCode::NOT_FOUND, m.into())
}

// ── đọc trường JSON ─────────────────────────────────────────────────────────
pub fn oi(v: &Value, k: &str) -> Option<i64> {
    let x = &v[k];
    x.as_i64().or_else(|| x.as_bool().map(i64::from)).or_else(|| x.as_f64().map(|f| f as i64))
}
pub fn int(v: &Value, k: &str) -> i64 {
    oi(v, k).unwrap_or(0)
}
pub fn os<'a>(v: &'a Value, k: &str) -> Option<&'a str> {
    v[k].as_str().filter(|s| !s.is_empty())
}
pub fn st<'a>(v: &'a Value, k: &str) -> &'a str {
    v[k].as_str().unwrap_or("")
}
pub fn truthy(x: &Value) -> bool {
    match x {
        Value::Bool(b) => *b,
        Value::Number(n) => n.as_f64().unwrap_or(0.0) != 0.0,
        Value::String(s) => !s.is_empty(),
        Value::Null => false,
        _ => true,
    }
}
pub fn flag(v: &Value, k: &str) -> bool {
    truthy(&v[k])
}
pub fn ids_of(v: &Value) -> Vec<i64> {
    v.as_array()
        .map(|a| a.iter().filter_map(|x| x.as_i64().or_else(|| x.as_str().and_then(|s| s.trim().parse().ok()))).collect())
        .unwrap_or_default()
}
/// `?,?,?` cho mệnh đề IN.
pub fn marks(n: usize) -> String {
    vec!["?"; n].join(",")
}

pub struct Cx {
    tx: Transaction<'static, Sqlite>,
    pg: PgPool,
    pub user: User,
    pub name: String,
    /// Giờ địa phương `YYYY-MM-DD HH:MM:SS` lúc mở request.
    pub now: String,
    pub prefix: String,
    events: Events,
    pending: Vec<(String, Value)>,
}

fn row_json(row: &sqlx::sqlite::SqliteRow) -> Result<Value, sqlx::Error> {
    let mut m = Map::new();
    for (i, c) in row.columns().iter().enumerate() {
        let raw = row.try_get_raw(i)?;
        let v = if raw.is_null() {
            Value::Null
        } else {
            match raw.type_info().name() {
                "INTEGER" | "BOOLEAN" => json!(row.try_get_unchecked::<i64, _>(i)?),
                "REAL" => {
                    let f: f64 = row.try_get_unchecked(i)?;
                    // Số thực nguyên (16.0) trả 16 như Node.
                    if f.fract() == 0.0 && f.abs() < 9e15 {
                        json!(f as i64)
                    } else {
                        json!(f)
                    }
                }
                _ => json!(row.try_get_unchecked::<String, _>(i)?),
            }
        };
        m.insert(c.name().to_string(), v);
    }
    Ok(Value::Object(m))
}

type Query = sqlx::query::Query<'static, Sqlite, sqlx::sqlite::SqliteArguments>;
/// Giá trị động LUÔN đi qua bind; chuỗi SQL chỉ ghép từ hằng số của mã nguồn.
fn bind(sql: &str, args: Value) -> Query {
    let mut q = sqlx::query(sqlx::AssertSqlSafe(sql.to_string()));
    let list = match args {
        Value::Array(a) => a,
        Value::Null => vec![],
        other => vec![other],
    };
    for a in list {
        q = match a {
            Value::Null => q.bind(None::<i64>),
            Value::Bool(b) => q.bind(i64::from(b)),
            Value::Number(n) => match n.as_i64() {
                Some(i) => q.bind(i),
                None => q.bind(n.as_f64().unwrap_or(0.0)),
            },
            Value::String(s) => q.bind(s),
            other => q.bind(other.to_string()),
        };
    }
    q
}

impl Cx {
    async fn open(pg: &PgPool, user: User, events: Events, write: bool) -> R<Cx> {
        let tx = if write { pg.begin_with("BEGIN IMMEDIATE").await? } else { pg.begin().await? };
        let mut cx = Cx { tx, pg: pg.clone(), user, name: String::new(), now: String::new(), prefix: "CV".into(), events, pending: vec![] };
        cx.now = cx.value("SELECT datetime('now','localtime')", json!([])).await?.as_str().unwrap_or("").to_string();
        let uid = cx.user.id;
        cx.name = cx.value("SELECT full_name FROM users WHERE id = ?", json!([uid])).await?.as_str().unwrap_or("").to_string();
        if let Some(p) = cx.setting("tasks.code_prefix").await?.as_str() {
            let p: String = p.chars().filter(char::is_ascii_alphanumeric).take(6).collect();
            if !p.is_empty() {
                cx.prefix = p;
            }
        }
        Ok(cx)
    }
    /// Giao dịch đọc.
    pub async fn read(st: &AppState, user: User) -> R<Cx> {
        Cx::open(&st.pg, user, st.events.clone(), false).await
    }
    /// Giao dịch ghi (đòi header CSRF).
    pub async fn write(st: &AppState, user: User, headers: &HeaderMap) -> R<Cx> {
        if !csrf_ok(headers) {
            return Err(forbidden("thiếu header X-Requested-With: qtdh"));
        }
        Cx::open(&st.pg, user, st.events.clone(), true).await
    }
    /// Dùng ngoài request (đăng ký thực thể, phân hệ khác gọi vào): không phát sự kiện.
    pub async fn detached(pg: &PgPool, user: User, write: bool) -> R<Cx> {
        let off = Events::new(Default::default(), "", "");
        Cx::open(pg, user, off, write).await
    }
    pub fn pool(&self) -> &PgPool {
        &self.pg
    }
    pub fn today(&self) -> String {
        self.now.get(..10).unwrap_or("").to_string()
    }
    pub fn require(&self, perm: &str) -> R<()> {
        if self.user.can(perm) {
            Ok(())
        } else {
            Err(no_perm())
        }
    }

    // ── truy vấn ────────────────────────────────────────────────────────────
    pub async fn all(&mut self, sql: &str, args: Value) -> R<Vec<Value>> {
        let rows = bind(sql, args).fetch_all(&mut *self.tx).await?;
        rows.iter().map(|r| row_json(r).map_err(E::from)).collect()
    }
    /// Một dòng, hoặc `Null`.
    pub async fn one(&mut self, sql: &str, args: Value) -> R<Value> {
        Ok(match bind(sql, args).fetch_optional(&mut *self.tx).await? {
            Some(r) => row_json(&r)?,
            None => Value::Null,
        })
    }
    /// Cột đầu của dòng đầu.
    pub async fn value(&mut self, sql: &str, args: Value) -> R<Value> {
        Ok(match self.one(sql, args).await? {
            Value::Object(m) => m.into_iter().next().map(|x| x.1).unwrap_or(Value::Null),
            _ => Value::Null,
        })
    }
    pub async fn count(&mut self, sql: &str, args: Value) -> R<i64> {
        Ok(self.value(sql, args).await?.as_i64().unwrap_or(0))
    }
    pub async fn exists(&mut self, sql: &str, args: Value) -> R<bool> {
        Ok(!self.one(sql, args).await?.is_null())
    }
    /// Cột số nguyên đầu tiên của mọi dòng.
    pub async fn int_col(&mut self, sql: &str, args: Value) -> R<Vec<i64>> {
        Ok(self.all(sql, args).await?.iter().filter_map(|r| r.as_object()?.values().next()?.as_i64()).collect())
    }
    /// Trả `(last_insert_rowid, rows_affected)`.
    pub async fn run(&mut self, sql: &str, args: Value) -> R<(i64, u64)> {
        let r = bind(sql, args).execute(&mut *self.tx).await?;
        Ok((r.last_insert_rowid(), r.rows_affected()))
    }
    /// Tên bảng và khóa do mã nguồn quyết định (không lấy từ người dùng).
    pub async fn insert(&mut self, table: &str, data: Value) -> R<i64> {
        let m = data.as_object().cloned().unwrap_or_default();
        let cols: Vec<&str> = m.keys().map(String::as_str).collect();
        let sql = format!("INSERT INTO {table} ({}) VALUES ({})", cols.join(","), marks(cols.len()));
        Ok(self.run(&sql, Value::Array(m.values().cloned().collect())).await?.0)
    }
    pub async fn update(&mut self, table: &str, id: i64, data: Value) -> R<()> {
        let m = data.as_object().cloned().unwrap_or_default();
        if m.is_empty() {
            return Ok(());
        }
        let sets: Vec<String> = m.keys().map(|k| format!("{k} = ?")).collect();
        let mut args: Vec<Value> = m.values().cloned().collect();
        args.push(json!(id));
        self.run(&format!("UPDATE {table} SET {} WHERE id = ?", sets.join(", ")), Value::Array(args)).await?;
        Ok(())
    }

    // ── cấu hình, thông báo, nhật ký, sự kiện ───────────────────────────────
    pub async fn setting(&mut self, key: &str) -> R<Value> {
        let raw = self.value("SELECT value FROM settings WHERE key = ?", json!([key])).await?;
        Ok(match raw {
            Value::String(s) => serde_json::from_str(&s).unwrap_or(Value::String(s)),
            other => other,
        })
    }
    pub async fn set_setting(&mut self, key: &str, v: &Value) -> R<()> {
        self.run(
            "INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            json!([key, v.to_string()]),
        )
        .await?;
        Ok(())
    }
    /// Thông báo trong ứng dụng: bỏ trùng, không gửi cho chính người thao tác, chỉ tài khoản đang hoạt động.
    pub async fn notify(&mut self, to: &[i64], kind: &str, title: &str, body: Option<&str>, link: &str, entity: Option<(&str, i64)>) -> R<()> {
        let me = self.user.id;
        let set: std::collections::BTreeSet<i64> = to.iter().copied().filter(|x| *x > 0 && *x != me).collect();
        let title: String = title.chars().take(300).collect();
        let body: Option<String> = body.map(|b| b.chars().take(1000).collect());
        let now = self.now.clone();
        for uid in set {
            self.run(
                "INSERT INTO notifications (user_id, type, title, body, link, entity, entity_id, actor_id, is_read, created_at, action) \
                 SELECT id, ?, ?, ?, ?, ?, ?, ?, 0, ?, 0 FROM users WHERE id = ? AND status = 'active' AND deleted_at IS NULL",
                json!([kind, title, body, link, entity.map(|e| e.0), entity.map(|e| e.1), me, now, uid]),
            )
            .await?;
        }
        Ok(())
    }
    pub async fn audit(&mut self, action: &str, entity: &str, id: Option<i64>, summary: &str, data: Option<Value>) -> R<()> {
        let a = json!([self.user.id, action, entity, id, summary, data.map(|d| d.to_string()), self.now]);
        self.run("INSERT INTO audit_logs (user_id, action, entity, entity_id, summary, data, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)", a)
            .await?;
        Ok(())
    }
    pub fn emit(&mut self, name: &str, payload: Value) {
        self.pending.push((name.to_string(), payload));
    }
    /// Mốc để bỏ sự kiện của phần việc đã hoàn tác (savepoint).
    pub fn pending_len(&self) -> usize {
        self.pending.len()
    }
    pub fn truncate_pending(&mut self, n: usize) {
        self.pending.truncate(n);
    }
    pub async fn commit(self) -> R<()> {
        self.tx.commit().await?;
        // Dòng 522 — MÓC NỘI BỘ: công việc đổi trạng thái thì đồng bộ ngay đầu mục hội nhập gắn với nó,
        // không chờ vòng quét mỗi phút. Chạy SAU commit (đọc trạng thái đã ghi) và ở tác vụ nền (người
        // bấm nút không phải đợi), nhưng TRƯỚC khi trả lời thì cũng không cần: đây là hệ quả bên lề.
        for (name, payload) in &self.pending {
            // Gồm cả `task.updated`: đổi trạng thái qua `PUT /api/tasks/{id}` là đường hợp lệ và nó
            // CHỈ phát `task.updated` — bỏ sót là đầu mục hội nhập đứng yên tới vòng quét sau.
            if matches!(name.as_str(), "task.status" | "task.done" | "task.updated" | "task.deleted") {
                let id = payload["task"]["id"].as_i64().or_else(|| payload["id"].as_i64()).unwrap_or(0);
                if id > 0 {
                    let db = self.pg.clone();
                    tokio::spawn(async move { crate::onboarding::on_task_changed(&db, id).await });
                }
            }
        }
        for (name, payload) in self.pending {
            self.events.emit(&name, payload);
        }
        Ok(())
    }
    /// COMMIT, phát sự kiện, trả JSON.
    pub async fn done(self, body: Value) -> R {
        self.commit().await?;
        Ok(Json(body).into_response())
    }
}
