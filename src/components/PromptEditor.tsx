import { useState, type FormEvent } from 'react';
import { ArrowUpRight } from 'lucide-react';
import Dialog from './Dialog';
import { parseTags, validatePrompt } from '../utils/library';
import { useSharedEditor } from '../hooks/useSharedEditor';
import type { Category, Prompt, PromptInput, SharedPrompt } from '../types';
import type { Messages } from '../locales/zh';
interface Props {
  prompt: Prompt | null; categoryId: string; categories: Category[]; sharedPrompts: SharedPrompt[]; t: Messages;
  onClose: () => void; onSave: (input: PromptInput) => Promise<boolean>;
}
export default function PromptEditor({ prompt, categoryId, categories, sharedPrompts, t, onClose, onSave }: Props) {
  const { document: { content, shared }, textarea, highlight, rememberSelection, syncHighlight, change, choose } = useSharedEditor(prompt);
  const [tags, setTags] = useState(prompt?.tags.map(tag => tag.name).join(', ') ?? '');
  const [selected, setSelected] = useState([prompt?.categoryId ?? categoryId]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    const input: PromptInput = { id: prompt?.id ?? null, content, shared, tags: parseTags(tags), categoryIds: selected };
    const issue = validatePrompt(input);
    if (issue) { setError(t[issue]); return; }
    setBusy(true);
    setError('');
    try { if (!await onSave(input)) setError(t.error); }
    finally { setBusy(false); }
  }
  return <Dialog heading={prompt ? t.edit : t.newPrompt} closeLabel={t.close} busy={busy} onClose={onClose}>
    <form onSubmit={event => { void submit(event); }} className="editor-form">
      <div className="field"><label htmlFor="prompt-shared">{t.sharedLibraries}</label>
        <select id="prompt-shared" name="sharedLibrary" value={shared?.id ?? ''} disabled={busy} aria-describedby="shared-help"
          onChange={event => {
            if (!event.target.value) { choose(null); return; }
            const item = sharedPrompts.find(item => item.id === event.target.value);
            if (!item) { setError(t.error); return; }
            choose(item);
          }}>
          <option value="">{t.sharedNone}</option>
          {sharedPrompts.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select>
        <small id="shared-help">{shared ? t.sharedLinkedHint : t.sharedInsertHint}</small>
      </div>
      <div className="field"><label htmlFor="prompt-content">{t.content}<span className="field-count">{content.length.toLocaleString()}</span></label>
        <div className="shared-content-input">
          <pre ref={highlight} className="shared-highlight" aria-hidden="true">{shared ? <>{content.slice(0, shared.start)}<mark>{content.slice(shared.start, shared.end)}</mark>{content.slice(shared.end)}</> : content}{'\n'}</pre>
          <textarea ref={textarea} id="prompt-content" name="content" autoFocus value={content} onChange={change}
            onSelect={rememberSelection} onBlur={rememberSelection} onScroll={syncHighlight} disabled={busy}
            placeholder={t.contentPlaceholder} rows={8} required aria-describedby={`shared-help${error ? ' editor-error' : ''}`} />
        </div>
        {shared && <small className="shared-range-label">{shared.start === shared.end ? t.sharedEmptySegment : `${t.sharedRange}: ${shared.start + 1}–${shared.end}`}</small>}
      </div>
      <div className="field"><label htmlFor="prompt-tags">{t.tags}</label>
        <input id="prompt-tags" value={tags} onChange={event => setTags(event.target.value)} placeholder={t.tagsPlaceholder} aria-describedby="tags-help" />
        <small id="tags-help">{t.tagsHint}</small>
      </div>
      <fieldset className="field"><legend>{t.categories}</legend>
        <div className="category-choices">{categories.map(category => <label key={category.id} className={`category-choice ${selected.includes(category.id) ? 'selected' : ''}`}>
          <input type="checkbox" checked={selected.includes(category.id)}
            onChange={event => setSelected(ids => event.target.checked ? [...ids, category.id] : ids.filter(id => id !== category.id))} />
          <span>{category.id === 'general' ? t.general : category.name}</span>
        </label>)}</div>
      </fieldset>
      {error && <p id="editor-error" className="form-error" role="alert">{error}</p>}
      <footer className="dialog-footer"><button type="button" className="button secondary" onClick={onClose} disabled={busy}>{t.cancel}</button>
        <button className="button primary" disabled={busy}>{busy ? t.saving : t.save}<ArrowUpRight size={17} aria-hidden="true" /></button>
      </footer>
    </form>
  </Dialog>;
}
