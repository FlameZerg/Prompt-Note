import { useEffect, useLayoutEffect, useRef, useState, type ChangeEvent } from 'react';
import { chooseShared, editSharedDocument, type SharedDocument, type TextSelection } from '../utils/shared';
import type { Prompt, SharedPrompt } from '../types';

export function useSharedEditor(prompt: Prompt | null) {
  const [document, setDocument] = useState<SharedDocument>({ content: prompt?.content ?? '', shared: prompt?.shared ?? null });
  const textarea = useRef<HTMLTextAreaElement>(null);
  const highlight = useRef<HTMLPreElement>(null);
  const selection = useRef<TextSelection>({ start: 0, end: 0 });
  const beforeInput = useRef<TextSelection | null>(null);
  const pendingCaret = useRef<number | null>(null);

  function rememberSelection() {
    const input = textarea.current;
    if (input) selection.current = { start: input.selectionStart, end: input.selectionEnd };
  }
  function syncHighlight() {
    const input = textarea.current;
    const backdrop = highlight.current;
    if (!input || !backdrop) return;
    // 排除原生滚动条宽度，使长文本的高亮换行与 textarea 完全一致。
    backdrop.style.width = `${input.clientWidth + 2}px`;
    backdrop.scrollTop = input.scrollTop;
    backdrop.scrollLeft = input.scrollLeft;
  }
  useEffect(() => {
    const input = textarea.current;
    if (!input) return;
    const capture = () => { beforeInput.current = { start: input.selectionStart, end: input.selectionEnd }; };
    input.addEventListener('beforeinput', capture);
    const observer = new ResizeObserver(syncHighlight);
    observer.observe(input);
    return () => { input.removeEventListener('beforeinput', capture); observer.disconnect(); };
  }, []);
  useLayoutEffect(() => {
    if (pendingCaret.current !== null && textarea.current) {
      textarea.current.focus();
      textarea.current.setSelectionRange(pendingCaret.current, pendingCaret.current);
      pendingCaret.current = null;
    }
    syncHighlight();
  }, [document]);

  function change(event: ChangeEvent<HTMLTextAreaElement>) {
    const input = event.currentTarget;
    const content = input.value;
    let range = beforeInput.current ?? selection.current;
    const type = (event.nativeEvent as InputEvent).inputType;
    // Backspace、Delete 和按词删除的真实范围来自操作后的光标及长度变化。
    if (range.start === range.end && type?.startsWith('delete')) {
      const start = Math.min(range.start, input.selectionStart);
      range = { start, end: start + document.content.length - content.length };
    }
    setDocument(editSharedDocument(document, content, range));
    beforeInput.current = null;
    rememberSelection();
  }
  function choose(library: SharedPrompt | null) {
    // 原生选区事件可能尚未派发；切换下拉框时直接读取最后的真实光标与选区。
    rememberSelection();
    const next = chooseShared(document, library, selection.current);
    pendingCaret.current = next.shared?.end ?? document.shared?.start ?? selection.current.start;
    setDocument(next);
  }
  return { document, textarea, highlight, rememberSelection, syncHighlight, change, choose };
}
