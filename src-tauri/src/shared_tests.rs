use super::{apply, tests::database, Action};
use crate::shared::Reference;
use sqlx::SqlitePool;

async fn create(pool: &SqlitePool, name: &str, content: &str) -> String {
    apply(pool, Action::SaveSharedPrompt { id: None, name: name.into(), content: content.into(), revision: None }).await.unwrap();
    sqlx::query_scalar("SELECT id FROM shared_prompts WHERE name=?").bind(name).fetch_one(pool).await.unwrap()
}

fn prompt(id: Option<String>, shared_id: &str, revision: i64, content: &str, start: usize, end: usize) -> Action {
    Action::SavePrompt { id, content: content.into(), tags: vec!["测试".into()], category_ids: vec!["general".into(), "design".into()],
        shared: Some(Reference { id: shared_id.into(), start, end, revision }) }
}

#[test]
fn shared_updates_replace_local_edits_in_all_independent_copies_and_delete_preserves_text() {
    tauri::async_runtime::block_on(async {
        let pool = database().await;
        let id = create(&pool, "共享规范", "原文").await;
        apply(&pool, prompt(None, &id, 1, "前😀局部修改后", 3, 7)).await.unwrap();
        apply(&pool, Action::SaveSharedPrompt { id: Some(id.clone()), name: "新版规范".into(), content: "新😀规范".into(), revision: Some(1) }).await.unwrap();
        let texts: Vec<String> = sqlx::query_scalar("SELECT content FROM prompts ORDER BY category_id").fetch_all(&pool).await.unwrap();
        assert_eq!(texts, vec!["前😀新😀规范后", "前😀新😀规范后"]);
        let offsets: Vec<i64> = sqlx::query_scalar("SELECT end_offset FROM prompt_shared").fetch_all(&pool).await.unwrap();
        assert_eq!(offsets, vec![8, 8]);
        apply(&pool, Action::DeleteSharedPrompt { id }).await.unwrap();
        assert_eq!(sqlx::query_scalar::<_, i64>("SELECT COUNT(*) FROM prompt_shared").fetch_one(&pool).await.unwrap(), 0);
        assert_eq!(sqlx::query_scalar::<_, String>("SELECT content FROM prompts LIMIT 1").fetch_one(&pool).await.unwrap(), texts[0]);
        pool.close().await;
    });
}

#[test]
fn invalid_unicode_offsets_missing_libraries_and_stale_revisions_are_rejected() {
    tauri::async_runtime::block_on(async {
        let pool = database().await;
        let id = create(&pool, "规范", "规范").await;
        for (start, end, revision) in [(1, 2, 1), (0, 99, 1), (3, 2, 1), (0, 2, 0)] {
            assert!(apply(&pool, prompt(None, &id, revision, "😀规范", start, end)).await.is_err());
        }
        assert!(apply(&pool, prompt(None, "missing", 1, "规范", 0, 2)).await.is_err());
        assert_eq!(sqlx::query_scalar::<_, i64>("SELECT COUNT(*) FROM prompts").fetch_one(&pool).await.unwrap(), 0);
        apply(&pool, prompt(None, &id, 1, "前规范后", 1, 3)).await.unwrap();
        apply(&pool, Action::SaveSharedPrompt { id: Some(id.clone()), name: "规范".into(), content: "新规范".into(), revision: Some(1) }).await.unwrap();
        let prompt_id: String = sqlx::query_scalar("SELECT id FROM prompts LIMIT 1").fetch_one(&pool).await.unwrap();
        assert!(apply(&pool, prompt(Some(prompt_id), &id, 1, "过期正文", 0, 2)).await.is_err());
        assert!(apply(&pool, Action::SaveSharedPrompt { id: Some(id), name: "规范".into(), content: "过期规范".into(), revision: Some(1) }).await.is_err());
        assert_eq!(sqlx::query_scalar::<_, String>("SELECT content FROM prompts LIMIT 1").fetch_one(&pool).await.unwrap(), "前新规范后");
        pool.close().await;
    });
}

#[test]
fn shared_name_conflicts_and_oversized_updates_roll_back_every_reference() {
    tauri::async_runtime::block_on(async {
        let pool = database().await;
        let id = create(&pool, "第一库", "原").await;
        create(&pool, "第二库", "其他").await;
        apply(&pool, prompt(None, &id, 1, "前原后", 1, 2)).await.unwrap();
        for (name, content) in [("第二库", "不应保存".to_string()), ("第一库", "长".repeat(100_000))] {
            assert!(apply(&pool, Action::SaveSharedPrompt { id: Some(id.clone()), name: name.into(), content, revision: Some(1) }).await.is_err());
            assert_eq!(sqlx::query_scalar::<_, String>("SELECT content FROM prompts LIMIT 1").fetch_one(&pool).await.unwrap(), "前原后");
            assert_eq!(sqlx::query_scalar::<_, i64>("SELECT revision FROM shared_prompts WHERE id=?").bind(&id).fetch_one(&pool).await.unwrap(), 1);
        }
        pool.close().await;
    });
}

#[test]
fn zero_width_references_restore_on_update_and_category_deletion_keeps_other_links() {
    tauri::async_runtime::block_on(async {
        let pool = database().await;
        let id = create(&pool, "规范", "原").await;
        apply(&pool, prompt(None, &id, 1, "前后", 1, 1)).await.unwrap();
        apply(&pool, Action::DeleteCategory { id: "design".into() }).await.unwrap();
        apply(&pool, Action::SaveSharedPrompt { id: Some(id), name: "规范".into(), content: "恢复".into(), revision: Some(1) }).await.unwrap();
        assert_eq!(sqlx::query_scalar::<_, i64>("SELECT COUNT(*) FROM prompt_shared").fetch_one(&pool).await.unwrap(), 1);
        assert_eq!(sqlx::query_scalar::<_, String>("SELECT content FROM prompts").fetch_one(&pool).await.unwrap(), "前恢复后");
        pool.close().await;
    });
}
