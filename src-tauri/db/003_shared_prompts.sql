-- 完整正文仍是读取与复制入口；引用单独记录，删除库时仅解除关联。
CREATE TABLE shared_prompts (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL COLLATE NOCASE UNIQUE CHECK(length(trim(name)) BETWEEN 1 AND 80),
  content TEXT NOT NULL CHECK(length(trim(content)) > 0 AND length(content) <= 100000),
  revision INTEGER NOT NULL DEFAULT 1 CHECK(revision > 0)
);

CREATE TABLE prompt_shared (
  prompt_id TEXT PRIMARY KEY REFERENCES prompts(id) ON DELETE CASCADE,
  shared_id TEXT NOT NULL REFERENCES shared_prompts(id) ON DELETE CASCADE,
  start_offset INTEGER NOT NULL CHECK(start_offset BETWEEN 0 AND 200000),
  end_offset INTEGER NOT NULL CHECK(end_offset BETWEEN start_offset AND 200000)
);
CREATE INDEX prompt_shared_library ON prompt_shared(shared_id);
