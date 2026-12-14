//! Lớp truy vấn mỏng cho phân hệ docs: dòng SQLite → JSON, tham số động.

use serde_json::{Map, Value};
use sqlx::sqlite::{SqliteArguments, SqliteRow};
use sqlx::{Column, Row, Sqlite, SqliteConnection, TypeInfo, ValueRef};

/// Một tham số bind.
#[derive(Clone, Debug)]
pub enum P {
    I(i64),
    S(String),
    N,
}
impl From<i64> for P {
    fn from(v: i64) -> Self {
        P::I(v)
    }
}
impl From<bool> for P {
    fn from(v: bool) -> Self {
        P::I(v as i64)
    }
}
impl From<&str> for P {
    fn from(v: &str) -> Self {
        P::S(v.to_string())
    }
}
impl From<String> for P {
    fn from(v: String) -> Self {
        P::S(v)
    }
}
impl From<&String> for P {
    fn from(v: &String) -> Self {
        P::S(v.clone())
    }
}
impl<T: Into<P>> From<Option<T>> for P {
    fn from(v: Option<T>) -> Self {
        v.map_or(P::N, Into::into)
    }
}
/// Giá trị JSON → tham số (mảng/đối tượng lưu dạng chuỗi JSON).
impl From<&Value> for P {
    fn from(v: &Value) -> Self {
        match v {
            Value::Null => P::N,
            Value::Bool(b) => P::I(*b as i64),
            Value::Number(n) => n.as_i64().map_or_else(|| P::S(n.to_string()), P::I),
            Value::String(s) => P::S(s.clone()),
            other => P::S(other.to_string()),
        }
    }
}

/// `p![a, b, c]` → `Vec<P>`.
macro_rules! p {
    ($($x:expr),* $(,)?) => { vec![$($crate::docs::db::P::from($x)),*] };
}
pub(crate) use p;

fn query<'q>(sql: &str, ps: &[P]) -> sqlx::query::Query<'q, Sqlite, SqliteArguments> {
    let mut q = sqlx::query(sqlx::AssertSqlSafe(sql.to_string()));
    for x in ps {
        q = match x {
            P::I(i) => q.bind(*i),
            P::S(s) => q.bind(s.clone()),
            P::N => q.bind(Option::<String>::None),
        };
    }
    q
}

fn row_json(row: &SqliteRow) -> Value {
    let mut m = Map::new();
    for col in row.columns() {
        let i = col.ordinal();
        // Kiểu theo GIÁ TRỊ (cột biểu thức như COUNT/MAX không có kiểu khai báo).
        let kind = match row.try_get_raw(i) {
            Ok(raw) if !raw.is_null() => raw.type_info().name().to_string(),
            _ => "NULL".to_string(),
        };
        let v = match kind.as_str() {
            "NULL" => Value::Null,
            "INTEGER" | "BOOLEAN" => row.try_get_unchecked::<i64, _>(i).map(Value::from).unwrap_or(Value::Null),
            "REAL" => row.try_get_unchecked::<f64, _>(i).map(Value::from).unwrap_or(Value::Null),
            _ => row.try_get_unchecked::<String, _>(i).map(Value::from).unwrap_or(Value::Null),
        };
        m.insert(col.name().to_string(), v);
    }
    Value::Object(m)
}

pub async fn all(c: &mut SqliteConnection, sql: &str, ps: &[P]) -> Result<Vec<Value>, sqlx::Error> {
    Ok(query(sql, ps).fetch_all(c).await?.iter().map(row_json).collect())
}
pub async fn one(c: &mut SqliteConnection, sql: &str, ps: &[P]) -> Result<Option<Value>, sqlx::Error> {
    Ok(query(sql, ps).fetch_optional(c).await?.as_ref().map(row_json))
}
/// Giá trị số ở cột đầu tiên (không có dòng / NULL → 0).
pub async fn num(c: &mut SqliteConnection, sql: &str, ps: &[P]) -> Result<i64, sqlx::Error> {
    Ok(query(sql, ps)
        .fetch_optional(c)
        .await?
        .and_then(|r| r.try_get_unchecked::<Option<i64>, _>(0).ok().flatten())
        .unwrap_or(0))
}
/// Chạy lệnh ghi → (rowid vừa chèn, số dòng ảnh hưởng).
pub async fn exec(c: &mut SqliteConnection, sql: &str, ps: &[P]) -> Result<(i64, u64), sqlx::Error> {
    let r = query(sql, ps).execute(c).await?;
    Ok((r.last_insert_rowid(), r.rows_affected()))
}
/// INSERT từ danh sách (cột, giá trị). Tên bảng/cột PHẢI là hằng trong mã.
pub async fn insert(c: &mut SqliteConnection, table: &str, cols: Vec<(&str, P)>) -> Result<i64, sqlx::Error> {
    let names: Vec<&str> = cols.iter().map(|(n, _)| *n).collect();
    let sql = format!(
        "INSERT INTO {table} ({}) VALUES ({})",
        names.join(", "),
        vec!["?"; cols.len()].join(", ")
    );
    let ps: Vec<P> = cols.into_iter().map(|(_, v)| v).collect();
    Ok(exec(c, &sql, &ps).await?.0)
}
/// UPDATE theo id từ danh sách (cột, giá trị). Tên bảng/cột PHẢI là hằng trong mã.
pub async fn update(c: &mut SqliteConnection, table: &str, id: i64, cols: Vec<(&str, P)>) -> Result<(), sqlx::Error> {
    if cols.is_empty() {
        return Ok(());
    }
    let set: Vec<String> = cols.iter().map(|(n, _)| format!("{n} = ?")).collect();
    let sql = format!("UPDATE {table} SET {} WHERE id = ?", set.join(", "));
    let mut ps: Vec<P> = cols.into_iter().map(|(_, v)| v).collect();
    ps.push(P::I(id));
    exec(c, &sql, &ps).await?;
    Ok(())
}

pub fn s(v: &Value, k: &str) -> String {
    match v.get(k) {
        Some(Value::String(x)) => x.clone(),
        Some(Value::Number(n)) => n.to_string(),
        _ => String::new(),
    }
}
pub fn i(v: &Value, k: &str) -> i64 {
    v.get(k).and_then(Value::as_i64).unwrap_or(0)
}
/// Số nguyên dương (0 / thiếu → None).
pub fn id_of(v: &Value, k: &str) -> Option<i64> {
    v.get(k)
        .and_then(|x| x.as_i64().or_else(|| x.as_str().and_then(|t| t.parse().ok())))
        .filter(|x| *x > 0)
}
