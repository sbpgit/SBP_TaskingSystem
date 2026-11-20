import { useCallback, useEffect, useRef, useState } from 'react';
import { api, apiBlob, apiUpload } from '../api.js';
import { useAuth } from '../AuthContext.jsx';
import { formatDateTime } from '../hooks.js';
import { Modal } from './Bits.jsx';

export const ACCEPT =
  '.png,.jpg,.jpeg,.gif,.webp,.bmp,.pdf,.txt,.log,.md,.csv,.json,.xml,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.odt,.ods,.zip,.7z,.rar,.mp4,.mov,.webm';
export const MAX_MB = 10;

export const fileSize = (n) => (n < 1024 ? `${n} B` : n < 1048576 ? `${Math.round(n / 1024)} KB` : `${(n / 1048576).toFixed(1)} MB`);
const ICONS = { pdf: '📕', doc: '📘', docx: '📘', odt: '📘', xls: '📗', xlsx: '📗', ods: '📗', csv: '📗', ppt: '📙', pptx: '📙', zip: '🗜', '7z': '🗜', rar: '🗜', mp4: '🎬', mov: '🎬', webm: '🎬' };
export const iconFor = (name) => ICONS[name.split('.').pop().toLowerCase()] || '📄';
export const isImage = (a) => a.mime_type.startsWith('image/');

// A pasted screenshot has no useful name: give it one with the time.
export function namePasted(file) {
  if (file.name && file.name !== 'image.png') return file;
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  const stamp = `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
  return new File([file], `screenshot-${stamp}.${(file.type.split('/')[1] || 'png').replace('jpeg', 'jpg')}`, { type: file.type });
}

export async function download(a, base = "/attachments") {
  const blob = await apiBlob(`${base}/${a.id}/file?download`);
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = a.name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// Image preview loaded with the login token.
function useBlobUrl(path) {
  const [url, setUrl] = useState(null);
  useEffect(() => {
    let alive = true;
    let made = null;
    apiBlob(path)
      .then((b) => {
        made = URL.createObjectURL(b);
        if (alive) setUrl(made);
      })
      .catch(() => alive && setUrl(''));
    return () => {
      alive = false;
      if (made) URL.revokeObjectURL(made);
    };
  }, [path]);
  return url;
}

export function Thumb({ a, onOpen, base = "/attachments" }) {
  const url = useBlobUrl(`${base}/${a.id}/file`);
  return (
    <button type="button" className="att-thumb" onClick={() => onOpen(a)} title={a.name}>
      {url ? <img src={url} alt={a.name} /> : <span className="muted small">{url === '' ? 'Not available' : 'Loading…'}</span>}
    </button>
  );
}

export function Preview({ a, onClose, base = "/attachments" }) {
  const url = useBlobUrl(`${base}/${a.id}/file`);
  return (
    <Modal wide title={a.name} onClose={onClose}>
      <div className="att-preview">{url ? <img src={url} alt={a.name} /> : <p className="muted">Loading…</p>}</div>
      <div className="form-actions">
        <span className="muted small grow">
          {fileSize(a.size)} · {a.user_name || 'Deleted user'} · {formatDateTime(a.created_at)}
        </span>
        <button type="button" className="btn btn-primary" onClick={() => download(a, base)}>
          Download
        </button>
      </div>
    </Modal>
  );
}

// Attachments section of the task panel: attach with the button, by dragging files in, or by pasting a screenshot.
export default function Attachments({ issue, canModerate, onCountChange, setError }) {
  const { user } = useAuth();
  const [items, setItems] = useState(null);
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [preview, setPreview] = useState(null);
  const input = useRef(null);

  useEffect(() => {
    api(`/issues/${issue.id}/attachments`)
      .then(setItems)
      .catch(() => setItems([]));
  }, [issue.id]);

  const changed = (list) => {
    setItems(list);
    onCountChange?.(list.length);
  };

  const uploadFiles = useCallback(
    async (files) => {
      const list = [...files];
      if (!list.length) return;
      const tooBig = list.find((f) => f.size > MAX_MB * 1024 * 1024);
      if (tooBig) return setError(`"${tooBig.name}" is larger than ${MAX_MB} MB`);
      setBusy(true);
      setError('');
      try {
        changed(await apiUpload(`/issues/${issue.id}/attachments`, list));
      } catch (e) {
        setError(e.message);
      } finally {
        setBusy(false);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [issue.id]
  );

  // Ctrl+V with a screenshot (or copied files) anywhere in the task panel attaches it.
  useEffect(() => {
    const onPaste = (e) => {
      if (e.defaultPrevented) return; // handled already (e.g. evidence of a test step)
      const files = [...(e.clipboardData?.files || [])];
      if (!files.length) return;
      e.preventDefault();
      uploadFiles(files.map(namePasted));
    };
    document.addEventListener('paste', onPaste);
    return () => document.removeEventListener('paste', onPaste);
  }, [uploadFiles]);

  const remove = async (a) => {
    if (!window.confirm(`Delete "${a.name}"?`)) return;
    setError('');
    try {
      changed(await api(`/attachments/${a.id}`, { method: 'DELETE' }));
    } catch (e) {
      setError(e.message);
    }
  };

  const images = (items || []).filter(isImage);
  const files = (items || []).filter((a) => !isImage(a));

  return (
    <section
      className={`attachments ${dragging ? 'dragging' : ''}`}
      onDragOver={(e) => {
        if ([...e.dataTransfer.types].includes('Files')) {
          e.preventDefault();
          setDragging(true);
        }
      }}
      onDragLeave={(e) => e.currentTarget.contains(e.relatedTarget) || setDragging(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragging(false);
        uploadFiles(e.dataTransfer.files);
      }}
    >
      <div className="child-head">
        <h4>Attachments {items?.length ? <span className="muted small">({items.length})</span> : null}</h4>
        <div className="child-actions">
          <input ref={input} type="file" multiple accept={ACCEPT} hidden onChange={(e) => uploadFiles(e.target.files).then(() => (e.target.value = ''))} />
          <button type="button" className="btn btn-subtle small" disabled={busy} onClick={() => input.current.click()}>
            {busy ? 'Uploading…' : '📎 Attach files'}
          </button>
        </div>
      </div>

      {dragging ? (
        <div className="att-drop">Drop files to attach them</div>
      ) : items === null ? (
        <p className="muted small">Loading…</p>
      ) : items.length === 0 ? (
        <p className="muted small">
          No attachments. Click <b>Attach files</b>, drag files here, or paste a screenshot (Ctrl+V). Up to {MAX_MB} MB per file.
        </p>
      ) : (
        <>
          {images.length > 0 && (
            <div className="att-grid">
              {images.map((a) => (
                <div key={a.id} className="att-card">
                  <Thumb a={a} onOpen={setPreview} />
                  <div className="att-card-meta">
                    <span className="att-name" title={a.name}>
                      {a.name}
                    </span>
                    <span className="muted small">{fileSize(a.size)}</span>
                  </div>
                  <div className="att-card-actions">
                    <button type="button" className="link-btn small" onClick={() => download(a).catch((e) => setError(e.message))}>
                      Download
                    </button>
                    {(a.user_id === user.id || canModerate) && (
                      <button type="button" className="link-btn small danger" onClick={() => remove(a)}>
                        Delete
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
          {files.length > 0 && (
            <ul className="att-files">
              {files.map((a) => (
                <li key={a.id}>
                  <span className="att-icon">{iconFor(a.name)}</span>
                  <div className="grow">
                    <button type="button" className="link-btn att-name" title="Download" onClick={() => download(a).catch((e) => setError(e.message))}>
                      {a.name}
                    </button>
                    <div className="muted small">
                      {fileSize(a.size)} · {a.user_name || 'Deleted user'} · {formatDateTime(a.created_at)}
                    </div>
                  </div>
                  <button type="button" className="link-btn small" onClick={() => download(a).catch((e) => setError(e.message))}>
                    Download
                  </button>
                  {(a.user_id === user.id || canModerate) && (
                    <button type="button" className="link-btn small danger" onClick={() => remove(a)}>
                      Delete
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </>
      )}
      {preview && <Preview a={preview} onClose={() => setPreview(null)} />}
    </section>
  );
}
