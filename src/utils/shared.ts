import type { SharedPrompt, SharedReference } from '../types/index';

export interface SharedDocument { content: string; shared: SharedReference | null }
export interface TextSelection { start: number; end: number }
export interface TextEdit extends TextSelection { inserted: number }

// 优先使用真实选区，避免重复文字使最长公共前缀把输入误判到共享片段之外。
export function locateEdit(previous: string, next: string, selection?: TextSelection): TextEdit {
  if (selection) {
    const { start, end } = selection;
    const inserted = next.length - previous.length + end - start;
    if (inserted >= 0 && previous.slice(0, start) === next.slice(0, start)
      && previous.slice(end) === next.slice(start + inserted)) return { start, end, inserted };
  }
  let start = 0;
  while (start < Math.min(previous.length, next.length) && previous[start] === next[start]) start++;
  let end = previous.length;
  let nextEnd = next.length;
  while (end > start && nextEnd > start && previous[end - 1] === next[nextEnd - 1]) { end--; nextEnd--; }
  return { start, end, inserted: nextEnd - start };
}

export function editSharedDocument(document: SharedDocument, content: string, selection?: TextSelection): SharedDocument {
  const shared = document.shared;
  if (!shared || content === document.content) return { ...document, content };
  const edit = locateEdit(document.content, content, selection);
  // 整段正文被替换时自动解除关联；局部删空仍保留零宽锚点，供下次库更新恢复。
  if (edit.start === 0 && edit.end === document.content.length) return { content, shared: null };
  const delta = edit.inserted - (edit.end - edit.start);
  if (edit.end <= shared.start && edit.start < shared.start) {
    return { content, shared: { ...shared, start: shared.start + delta, end: shared.end + delta } };
  }
  if (edit.start > shared.end || (edit.start === shared.end && edit.end > edit.start)) return { ...document, content };
  return { content, shared: { ...shared, start: Math.min(shared.start, edit.start),
    end: edit.end >= shared.end ? edit.start + edit.inserted : shared.end + delta } };
}

export function chooseShared(document: SharedDocument, library: SharedPrompt | null, selection: TextSelection): SharedDocument {
  if (!library && !document.shared) return { ...document };
  // 切换或取消始终针对原共享范围，绝不搜索正文字符串来猜测位置。
  const range = document.shared ?? selection;
  const content = document.content.slice(0, range.start) + (library?.content ?? '') + document.content.slice(range.end);
  return { content, shared: library ? { id: library.id, start: range.start,
    end: range.start + library.content.length, revision: library.revision } : null };
}
