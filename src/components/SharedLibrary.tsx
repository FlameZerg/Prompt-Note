import { useRef, useState, type FormEvent } from 'react';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import Dialog from './Dialog';
import type { Library, LibraryAction, SharedPrompt } from '../types';
import type { Messages } from '../locales/zh';

interface Props {
  library: Library; t: Messages; busy: boolean; onClose: () => void;
  onCommit: (action: LibraryAction, message: string) => Promise<boolean>;
}

export default function SharedLibrary({ library, t, busy, onClose, onCommit }: Props) {
  const [editing, setEditing] = useState<SharedPrompt | null | undefined>(undefined);
  const [deleting, setDeleting] = useState<SharedPrompt | null>(null);
  const [error, setError] = useState('');
  const list = useRef<HTMLButtonElement>(null);
  const uses = (id: string) => library.prompts.filter(prompt => prompt.shared?.id === id).length;
  const returnToList = () => {
    setEditing(undefined); setDeleting(null); setError('');
    requestAnimationFrame(() => list.current?.focus());
  };
  async function remove() {
    if (!deleting || busy) return;
    if (await onCommit({ kind: 'deleteSharedPrompt', id: deleting.id }, t.sharedDeleted)) returnToList();
    else setError(t.error);
  }
  const heading = deleting ? t.sharedDelete : editing !== undefined ? editing ? t.sharedEdit : t.sharedNew : t.sharedLibraries;
  return <Dialog heading={heading} closeLabel={t.close} onClose={onClose} busy={busy}>
    {deleting ? <div className="editor-form">
      <p className="dialog-description">{deleting.name} · {t.sharedUsage}: {uses(deleting.id)}</p>
      <p className="dialog-description">{t.sharedDeleteHint}</p>
      {error && <p className="form-error" role="alert">{error}</p>}
      <footer className="dialog-footer"><button className="button secondary" disabled={busy} onClick={returnToList}>{t.cancel}</button>
        <button className="button destructive" disabled={busy} onClick={() => { void remove(); }}>{t.confirmDelete}</button></footer>
    </div> : editing !== undefined ? <SharedLibraryForm key={editing?.id ?? 'new'} item={editing} items={library.sharedPrompts} t={t} busy={busy}
      onCancel={returnToList} onSave={async (name, content) => {
        const saved = await onCommit({ kind: 'saveSharedPrompt', id: editing?.id ?? null, name, content, revision: editing?.revision ?? null }, t.sharedSaved);
        if (saved) returnToList();
        return saved;
      }} /> : <div className="editor-form">
      <p className="dialog-description">{t.sharedManageHint}</p>
      <button ref={list} className="button primary" disabled={busy} onClick={() => setEditing(null)}><Plus size={17} aria-hidden="true" />{t.sharedNew}</button>
      {!library.sharedPrompts.length ? <p className="dialog-description">{t.sharedEmpty}</p> : <ul className="shared-library-list">
        {library.sharedPrompts.map(item => <li key={item.id}>
          <div><strong>{item.name}</strong><small>{t.sharedUsage}: {uses(item.id)}</small><p>{item.content}</p></div>
          <button className="icon-button" aria-label={`${t.edit} ${item.name}`} title={`${t.edit} ${item.name}`} disabled={busy} onClick={() => setEditing(item)}><Pencil size={17} aria-hidden="true" /></button>
          <button className="icon-button danger" aria-label={`${t.delete} ${item.name}`} title={`${t.delete} ${item.name}`} disabled={busy} onClick={() => setDeleting(item)}><Trash2 size={17} aria-hidden="true" /></button>
        </li>)}
      </ul>}
    </div>}
  </Dialog>;
}

function SharedLibraryForm({ item, items, t, busy, onCancel, onSave }: {
  item: SharedPrompt | null; items: SharedPrompt[]; t: Messages; busy: boolean;
  onCancel: () => void; onSave: (name: string, content: string) => Promise<boolean>;
}) {
  const [name, setName] = useState(item?.name ?? '');
  const [content, setContent] = useState(item?.content ?? '');
  const [error, setError] = useState('');
  const errorRef = useRef<HTMLParagraphElement>(null);
  const saving = useRef(false);
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy || saving.current) return;
    const value = name.trim();
    let issue = '';
    if (!value || Array.from(value).length > 80 || value.includes('\0')) issue = t.sharedNameRequired;
    else if (items.some(other => other.id !== item?.id && other.name.toLowerCase() === value.toLowerCase())) issue = t.sharedDuplicate;
    else if (!content.trim() || Array.from(content).length > 100_000 || content.includes('\0')) issue = t.contentRequired;
    if (!issue) {
      saving.current = true;
      try { if (!await onSave(value, content)) issue = t.sharedSaveFailed; }
      finally { saving.current = false; }
    }
    if (issue) { setError(issue); requestAnimationFrame(() => errorRef.current?.focus()); }
  }
  return <form className="editor-form" onSubmit={event => { void submit(event); }}>
    <div className="field"><label htmlFor="shared-name">{t.sharedName}</label>
      <input id="shared-name" name="name" autoFocus required disabled={busy} value={name} aria-invalid={Boolean(error)} aria-describedby={error ? 'shared-error' : undefined}
        onChange={event => { setName(event.target.value); setError(''); }} />
    </div>
    <div className="field"><label htmlFor="shared-content">{t.content}</label>
      <textarea id="shared-content" name="content" rows={8} required disabled={busy} value={content} aria-invalid={Boolean(error)} aria-describedby={`shared-update-help${error ? ' shared-error' : ''}`}
        onChange={event => { setContent(event.target.value); setError(''); }} />
      <small id="shared-update-help">{t.sharedUpdateHint}</small>
    </div>
    {error && <p ref={errorRef} id="shared-error" className="form-error" role="alert" tabIndex={-1}>{error}</p>}
    <footer className="dialog-footer"><button type="button" className="button secondary" disabled={busy} onClick={onCancel}>{t.cancel}</button>
      <button type="submit" className="button primary" disabled={busy}>{busy ? t.saving : t.sharedSave}</button></footer>
  </form>;
}
