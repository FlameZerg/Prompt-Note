use serde::{Deserialize, Serialize};
use sqlx::{Row, SqliteConnection};
use uuid::Uuid;

#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct Reference {
    pub id: String,
    pub start: usize,
    pub end: usize,
    pub revision: i64,
}

fn invalid(message: &str) -> sqlx::Error {
    sqlx::Error::Protocol(message.into())
}

// 编辑器使用 UTF-16 光标；必须拒绝落在代理对中间的偏移，不能按字节切割中文或表情。
fn byte_offset(content: &str, offset: usize) -> Result<usize, sqlx::Error> {
    let mut units = 0;
    for (byte, character) in content.char_indices() {
        if units == offset { return Ok(byte); }
        units += character.len_utf16();
        if units > offset { return Err(invalid("共享片段偏移切断了 Unicode 字符")); }
    }
    if units == offset { Ok(content.len()) } else { Err(invalid("共享片段范围超出正文")) }
}

fn bounds(content: &str, start: usize, end: usize) -> Result<(usize, usize), sqlx::Error> {
    if start > end { return Err(invalid("共享片段范围无效")); }
    Ok((byte_offset(content, start)?, byte_offset(content, end)?))
}

pub async fn validate(connection: &mut SqliteConnection, content: &str, reference: &Reference) -> Result<(), sqlx::Error> {
    bounds(content, reference.start, reference.end)?;
    let revision: i64 = sqlx::query_scalar("SELECT revision FROM shared_prompts WHERE id=?")
        .bind(&reference.id).fetch_one(&mut *connection).await?;
    if reference.revision != revision { return Err(invalid("共享库已更新，请重新打开提示词后保存")); }
    Ok(())
}

pub async fn attach(connection: &mut SqliteConnection, prompt_id: &str, reference: Option<&Reference>) -> Result<(), sqlx::Error> {
    sqlx::query("DELETE FROM prompt_shared WHERE prompt_id=?").bind(prompt_id).execute(&mut *connection).await?;
    if let Some(reference) = reference {
        sqlx::query("INSERT INTO prompt_shared(prompt_id,shared_id,start_offset,end_offset) VALUES(?,?,?,?)")
            .bind(prompt_id).bind(&reference.id).bind(reference.start as i64).bind(reference.end as i64)
            .execute(&mut *connection).await?;
    }
    Ok(())
}

pub async fn save(connection: &mut SqliteConnection, id: Option<String>, name: String,
    content: String, revision: Option<i64>) -> Result<(), sqlx::Error> {
    let name = name.trim();
    if name.is_empty() || name.chars().count() > 80 || content.trim().is_empty()
        || content.chars().count() > 100_000 || content.contains('\0') || name.contains('\0') {
        return Err(invalid("共享库名称或正文无效"));
    }
    if let Some(id) = id {
        let current: i64 = sqlx::query_scalar("SELECT revision FROM shared_prompts WHERE id=?")
            .bind(&id).fetch_one(&mut *connection).await?;
        if revision != Some(current) { return Err(invalid("共享库已更新，请重新打开后保存")); }
        let next = current.checked_add(1).ok_or_else(|| invalid("共享库版本已超出范围"))?;
        // 调用方持有同一事务；任一引用无效或更新后超长时，全部正文与版本一并回滚。
        let rows = sqlx::query("SELECT p.id,p.content,r.start_offset,r.end_offset FROM prompt_shared r JOIN prompts p ON p.id=r.prompt_id WHERE r.shared_id=?")
            .bind(&id).fetch_all(&mut *connection).await?;
        for row in rows {
            let prompt_id: String = row.try_get("id")?;
            let previous: String = row.try_get("content")?;
            let start = row.try_get::<i64, _>("start_offset")? as usize;
            let end = row.try_get::<i64, _>("end_offset")? as usize;
            let (first, last) = bounds(&previous, start, end)?;
            let updated = format!("{}{}{}", &previous[..first], content, &previous[last..]);
            if updated.chars().count() > 100_000 { return Err(invalid("更新后有提示词超过 100,000 字，未保存任何更改")); }
            sqlx::query("UPDATE prompts SET content=?,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=?")
                .bind(updated).bind(&prompt_id).execute(&mut *connection).await?;
            sqlx::query("UPDATE prompt_shared SET end_offset=? WHERE prompt_id=?")
                .bind((start + content.encode_utf16().count()) as i64).bind(prompt_id).execute(&mut *connection).await?;
        }
        let changed = sqlx::query("UPDATE shared_prompts SET name=?,content=?,revision=? WHERE id=? AND revision=?")
            .bind(name).bind(content).bind(next).bind(id).bind(current).execute(&mut *connection).await?;
        if changed.rows_affected() != 1 { return Err(invalid("共享库保存冲突")); }
    } else {
        if revision.is_some() { return Err(invalid("新共享库不能指定已有版本")); }
        sqlx::query("INSERT INTO shared_prompts(id,name,content) VALUES(?,?,?)")
            .bind(Uuid::now_v7().to_string()).bind(name).bind(content).execute(&mut *connection).await?;
    }
    Ok(())
}
