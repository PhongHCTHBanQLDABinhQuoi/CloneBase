//! scope — per-object data-scope theo phòng ban (tầng kiểm quyền thứ hai).
//!
//! Port từ `server/core/rbac.js` của bản Node: "người quản lý (trưởng/phó phòng, lãnh đạo Ban
//! phụ trách) thấy dữ liệu của phòng mình và mọi phòng con". Dùng cho query-scoping khi port
//! từng module nghiệp vụ (lọc danh sách theo phạm vi quản lý, không rò chéo phòng ban).

use crate::PgPool;
use std::collections::HashSet;

/// Nút cây phòng ban (rút gọn để tính phạm vi quản lý).
#[derive(Debug, Clone)]
pub struct DeptNode {
    pub id: i64,
    pub parent_id: Option<i64>,
    pub head_user_id: Option<i64>,
    pub deputy_user_id: Option<i64>,
    pub leader_user_id: Option<i64>,
}

/// Nạp cây phòng ban (chưa bị xoá).
pub async fn dept_tree(pool: &PgPool) -> Result<Vec<DeptNode>, sqlx::Error> {
    let rows: Vec<(i64, Option<i64>, Option<i64>, Option<i64>, Option<i64>)> = sqlx::query_as(
        "SELECT id, parent_id, head_user_id, deputy_user_id, leader_user_id \
         FROM departments WHERE deleted_at IS NULL",
    )
    .fetch_all(pool)
    .await?;
    Ok(rows
        .into_iter()
        .map(|(id, parent_id, head, dep, lead)| DeptNode {
            id,
            parent_id,
            head_user_id: head,
            deputy_user_id: dep,
            leader_user_id: lead,
        })
        .collect())
}

/// Tập id phòng gồm các phòng gốc + mọi phòng con (lặp tới khi ổn định). Hàm thuần — dễ test.
pub fn with_descendants(roots: &[i64], tree: &[DeptNode]) -> HashSet<i64> {
    let mut out: HashSet<i64> = roots.iter().copied().collect();
    loop {
        let mut added = false;
        for d in tree {
            if let Some(p) = d.parent_id {
                if out.contains(&p) && out.insert(d.id) {
                    added = true;
                }
            }
        }
        if !added {
            break;
        }
    }
    out
}

/// Id các phòng `user_id` quản lý (trưởng/phó/lãnh đạo phụ trách) + phòng của chính mình nếu
/// `is_manager`, mở rộng xuống mọi phòng con. Khớp `rbac.js`.
pub async fn managed_dept_ids(
    pool: &PgPool,
    user_id: i64,
    is_manager: bool,
    department_id: Option<i64>,
) -> Result<Vec<i64>, sqlx::Error> {
    let tree = dept_tree(pool).await?;
    let mut roots: Vec<i64> = tree
        .iter()
        .filter(|d| {
            d.head_user_id == Some(user_id)
                || d.deputy_user_id == Some(user_id)
                || d.leader_user_id == Some(user_id)
        })
        .map(|d| d.id)
        .collect();
    if is_manager {
        if let Some(d) = department_id {
            roots.push(d);
        }
    }
    Ok(with_descendants(&roots, &tree).into_iter().collect())
}

/// Id nhân sự do `user_id` là quản lý trực tiếp (`users.manager_id`), bỏ tài khoản đã xoá.
pub async fn direct_report_ids(pool: &PgPool, user_id: i64) -> Result<Vec<i64>, sqlx::Error> {
    let rows: Vec<(i64,)> =
        sqlx::query_as("SELECT id FROM users WHERE manager_id = $1 AND deleted_at IS NULL")
            .bind(user_id)
            .fetch_all(pool)
            .await?;
    Ok(rows.into_iter().map(|r| r.0).collect())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn n(id: i64, parent: Option<i64>) -> DeptNode {
        DeptNode { id, parent_id: parent, head_user_id: None, deputy_user_id: None, leader_user_id: None }
    }

    #[test]
    fn descendants_climb_down_the_tree() {
        // 1 (Ban) → 2 (phòng) → 3 (tổ); 4 là phòng độc lập.
        let tree = vec![n(1, None), n(2, Some(1)), n(3, Some(2)), n(4, None)];
        // Gốc = phòng 2 ⇒ gồm 2 và 3, KHÔNG gồm 1 (cha) hay 4.
        let got = with_descendants(&[2], &tree);
        assert!(got.contains(&2) && got.contains(&3));
        assert!(!got.contains(&1) && !got.contains(&4));
        // Gốc = Ban 1 ⇒ gồm toàn nhánh 1,2,3.
        let all = with_descendants(&[1], &tree);
        assert_eq!(all, HashSet::from([1, 2, 3]));
        // Rỗng ⇒ rỗng.
        assert!(with_descendants(&[], &tree).is_empty());
    }
}
