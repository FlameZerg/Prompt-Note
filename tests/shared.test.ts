import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chooseShared, editSharedDocument, locateEdit, type SharedDocument } from '../src/utils/shared.ts';

const library = Object.freeze({ id: 'rules', name: '共享规范', content: '共享😀', revision: 1 });
const original = (): SharedDocument => ({ content: '前文共享😀后文', shared: { id: 'rules', start: 2, end: 6, revision: 1 } });

test('首次按光标插入及替换所选旧前缀，保存完整正文与独立范围', () => {
  assert.deepEqual(chooseShared({ content: '前后', shared: null }, library, { start: 1, end: 1 }),
    { content: '前共享😀后', shared: { id: 'rules', start: 1, end: 5, revision: 1 } });
  assert.equal(chooseShared({ content: '旧前缀正文', shared: null }, library, { start: 0, end: 3 }).content, '共享😀正文');
});

test('局部改写共享片段后，取消引用删除当前范围，保留前后正文', () => {
  const edited = editSharedDocument(original(), '前文完全改写后文', { start: 2, end: 6 });
  assert.deepEqual(chooseShared(edited, null, { start: 0, end: 0 }), { content: '前文后文', shared: null });
});

test('切换库在原共享位置替换，不受新光标影响或重复插入', () => {
  const replacement = { ...library, id: 'other', content: '另一库' };
  const next = chooseShared(original(), replacement, { start: 0, end: 0 });
  assert.equal(next.content, '前文另一库后文');
  assert.deepEqual(next.shared, { id: 'other', start: 2, end: 5, revision: 1 });
});

test('共享段前输入和删除会移动范围，段后编辑保持范围', () => {
  const document = original();
  const before = editSharedDocument(document, `😀${document.content}`, { start: 0, end: 0 });
  assert.deepEqual(before.shared, { ...document.shared, start: 4, end: 8 });
  const removed = editSharedDocument(document, '文共享😀后文', { start: 0, end: 1 });
  assert.deepEqual(removed.shared, { ...document.shared, start: 1, end: 5 });
  const after = editSharedDocument(document, `${document.content}追加`, { start: document.content.length, end: document.content.length });
  assert.deepEqual(after.shared, document.shared);
});

test('重复文字依照实际选区归属，共享段两侧插入均可完整移除', () => {
  const document = { content: 'aaa', shared: { id: 'rules', start: 1, end: 2, revision: 1 } };
  assert.deepEqual(locateEdit('aaa', 'aaaa', { start: 1, end: 1 }), { start: 1, end: 1, inserted: 1 });
  for (const position of [1, 2]) {
    const next = editSharedDocument(document, 'aaaa', { start: position, end: position });
    assert.deepEqual(next.shared, { ...document.shared, end: 3 });
    assert.equal(chooseShared(next, null, { start: 0, end: 0 }).content, 'aa');
  }
});

test('选区跨越共享边界时保留剩余范围，不误删普通正文', () => {
  const document = { content: 'aaSHAREDzz', shared: { id: 'rules', start: 2, end: 8, revision: 1 } };
  const next = editSharedDocument(document, 'aXREDzz', { start: 1, end: 5 });
  assert.equal(chooseShared(next, null, { start: 0, end: 0 }).content, 'azz');
});

test('手动删空共享段保留零宽引用；取消后普通正文保持完整', () => {
  const next = editSharedDocument(original(), '前文后文', { start: 2, end: 6 });
  assert.deepEqual(next.shared, { id: 'rules', start: 2, end: 2, revision: 1 });
  assert.equal(chooseShared(next, library, { start: 0, end: 0 }).content, original().content);
  assert.deepEqual(chooseShared(next, null, { start: 0, end: 0 }), { content: '前文后文', shared: null });
});

test('全选替换即使与原文部分相同也解除引用', () => {
  const document = original();
  assert.deepEqual(editSharedDocument(document, '前文全新正文', { start: 0, end: document.content.length }),
    { content: '前文全新正文', shared: null });
});

test('没有引用时选择不使用不会删除普通选区，操作不修改原对象', () => {
  const document = Object.freeze({ content: '普通正文', shared: null });
  assert.deepEqual(chooseShared(document, null, { start: 0, end: 2 }), document);
  const linked = Object.freeze({ ...original(), shared: Object.freeze(original().shared!) });
  chooseShared(linked, null, { start: 0, end: 0 });
  editSharedDocument(linked, `新${linked.content}`, { start: 0, end: 0 });
  assert.deepEqual(linked, original());
});
