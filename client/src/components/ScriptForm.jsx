import { useRef, useState } from 'react';
import { api, apiUpload } from '../api.js';
import { ACCEPT, MAX_MB, download, fileSize, iconFor, isImage, namePasted, Preview, Thumb } from './Attachments.jsx';
import { Modal } from './Bits.jsx';
import { DataList, Lines, plural } from './TestBits.jsx';

// Test script form pieces, used by the Test Scripts menu, inside a Test Set and from a task:
//   ScriptFiles       - images, screenshots and documents of the description (shown next to the text)
//   StepBuilder       - "Create Step" form (Action, Test Data, Expected Result) and the list of created steps
//   ScriptForm        - name + description (+ files) + steps
//   CreateScriptModal - ScriptForm in a pop-up; creates the script (and uploads its files)

const FILE_BASE = '/test-plan-files';
const EMPTY_STEP = { action: '', test_data: '', expected: '' };
let uid = 1;
export const withUid = (steps) => steps.map((s) => ({ ...EMPTY_STEP, ...s, test_data: s.test_data || '', uid: uid++ }));
const NL = '\n';
const rowsFor = (text, min) => Math.max(min, String(text || '').split(NL).length + 1);

// Files of a description. `files` are saved files ({ id, name, mime_type, size }), `pending` are File objects not yet
// uploaded (new script). With onAdd the user can add files (button, drop, paste); onRemove deletes one.
export function ScriptFiles({ files = [], pending = [], onAdd, onRemove, onRemovePending, setError, busy }) {
  const input = useRef(null);
  const [preview, setPreview] = useState(null);
  const [dragging, setDragging] = useState(false);
  const add = (list) => {
    const all = [...list].map(namePasted);
    if (!all.length || !onAdd) return;
    const big = all.find((f) => f.size > MAX_MB * 1024 * 1024);
    if (big) return setError?.(`"${big.name}" is larger than ${MAX_MB} MB`);
    onAdd(all);
  };
  const images = files.filter(isImage);
  const docs = files.filter((f) => !isImage(f));
  const pendingUrl = (f) => (f.type.startsWith('image/') ? URL.createObjectURL(f) : null);

  return (
    <div
      className={`script-files ${dragging ? 'dragging' : ''} ${onAdd ? 'editable' : ''}`}
      onDragOver={(e) => {
        if (onAdd && [...e.dataTransfer.types].includes('Files')) {
          e.preventDefault();
          setDragging(true);
        }
      }}
      onDragLeave={(e) => e.currentTarget.contains(e.relatedTarget) || setDragging(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragging(false);
        add(e.dataTransfer.files);
      }}
      onPaste={(e) => {
        if (onAdd && e.clipboardData?.files?.length) {
          e.preventDefault();
          add(e.clipboardData.files);
        }
      }}
    >
      {(images.length > 0 || pending.some((f) => f.type.startsWith('image/'))) && (
        <div className="script-images">
          {images.map((f) => (
            <figure key={f.id} className="script-image">
              <Thumb a={f} base={FILE_BASE} onOpen={setPreview} />
              <figcaption>
                <span className="att-name" title={f.name}>
                  {f.name}
                </span>
                {onRemove && (
                  <button type="button" className="link-btn small danger" disabled={busy} onClick={() => onRemove(f)}>
                    Remove
                  </button>
                )}
              </figcaption>
            </figure>
          ))}
          {pending
            .filter((f) => f.type.startsWith('image/'))
            .map((f, i) => (
              <figure key={`p${i}`} className="script-image">
                <span className="att-thumb">
                  <img src={pendingUrl(f)} alt={f.name} />
                </span>
                <figcaption>
                  <span className="att-name">{f.name}</span>
                  <button type="button" className="link-btn small danger" onClick={() => onRemovePending(f)}>
                    Remove
                  </button>
                </figcaption>
              </figure>
            ))}
        </div>
      )}
      {(docs.length > 0 || pending.some((f) => !f.type.startsWith('image/'))) && (
        <ul className="att-files">
          {docs.map((f) => (
            <li key={f.id}>
              <span className="att-icon">{iconFor(f.name)}</span>
              <div className="grow">
                <button type="button" className="link-btn att-name" onClick={() => download(f, FILE_BASE).catch((e) => setError?.(e.message))}>
                  {f.name}
                </button>
                <div className="muted small">{fileSize(f.size)}</div>
              </div>
              {onRemove && (
                <button type="button" className="link-btn small danger" disabled={busy} onClick={() => onRemove(f)}>
                  Remove
                </button>
              )}
            </li>
          ))}
          {pending
            .filter((f) => !f.type.startsWith('image/'))
            .map((f, i) => (
              <li key={`pd${i}`}>
                <span className="att-icon">{iconFor(f.name)}</span>
                <div className="grow">
                  <span className="att-name">{f.name}</span>
                  <div className="muted small">{fileSize(f.size)} · added when you create the script</div>
                </div>
                <button type="button" className="link-btn small danger" onClick={() => onRemovePending(f)}>
                  Remove
                </button>
              </li>
            ))}
        </ul>
      )}
      {onAdd && (
        <div className="script-files-add">
          <input ref={input} type="file" multiple accept={ACCEPT} hidden onChange={(e) => { add(e.target.files); e.target.value = ''; }} />
          <button type="button" className="btn btn-subtle small" disabled={busy} onClick={() => input.current.click()}>
            📎 Add images or documents
          </button>
          <span className="muted small">{dragging ? 'Drop the files to add them' : 'or drag files here, or paste a screenshot (Ctrl+V)'}</span>
        </div>
      )}
      {preview && <Preview a={preview} base={FILE_BASE} onClose={() => setPreview(null)} />}
    </div>
  );
}

// The fields of one step.
function StepFields({ value, onChange, autoFocus }) {
  const set = (k) => (e) => onChange({ ...value, [k]: e.target.value });
  return (
    <div className="step-fields">
      <label>
        Action *
        <textarea autoFocus={autoFocus} rows={rowsFor(value.action, 3)} value={value.action} onChange={set('action')} placeholder={'What to do, one line each, e.g.\nGo to Tcode - /SBPC/IBP_VC_COCKPIT\nClick on Create'} />
      </label>
      <label>
        Test Data
        <textarea rows={rowsFor(value.test_data, 3)} value={value.test_data} onChange={set('test_data')} placeholder={'Optional, one per line, e.g.\nLocation: 1000\nMRP Group: G1'} />
      </label>
      <label>
        Expected Result *
        <textarea rows={rowsFor(value.expected, 2)} value={value.expected} onChange={set('expected')} placeholder="What should happen" />
      </label>
    </div>
  );
}

// Created steps (in order) and the "Create Step" form below them.
export function StepBuilder({ steps, onChange }) {
  const [draft, setDraft] = useState(EMPTY_STEP);
  const [editing, setEditing] = useState(null); // uid of the step being changed
  const [editDraft, setEditDraft] = useState(EMPTY_STEP);
  const [error, setError] = useState('');
  const complete = (s) => s.action.trim() && s.expected.trim();

  const create = () => {
    if (!complete(draft)) return setError('Fill in the Action and the Expected Result of the step');
    setError('');
    onChange([...steps, ...withUid([draft])]);
    setDraft(EMPTY_STEP);
  };
  const move = (i, d) => {
    const next = [...steps];
    const [row] = next.splice(i, 1);
    next.splice(i + d, 0, row);
    onChange(next);
  };

  return (
    <div className="step-builder">
      {steps.length === 0 ? (
        <p className="muted small">No steps yet. Create the first step below.</p>
      ) : (
        steps.map((s, i) =>
          editing === s.uid ? (
            <div key={s.uid} className="tstep tstep-edit">
              <div className="tstep-num">{i + 1}</div>
              <div className="tstep-body">
                <StepFields value={editDraft} onChange={setEditDraft} autoFocus />
                <div className="step-builder-actions">
                  <button
                    type="button"
                    className="btn btn-primary small"
                    disabled={!complete(editDraft)}
                    onClick={() => {
                      onChange(steps.map((x) => (x.uid === s.uid ? { ...x, ...editDraft } : x)));
                      setEditing(null);
                    }}
                  >
                    Update step
                  </button>
                  <button type="button" className="btn btn-subtle small" onClick={() => setEditing(null)}>
                    Cancel
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <div key={s.uid} className="tstep tstep-created">
              <div className="tstep-num">{i + 1}</div>
              <div className="tstep-body">
                <div className="tstep-created-tools">
                  <button type="button" className="icon-btn" title="Move up" disabled={i === 0} onClick={() => move(i, -1)}>
                    ▲
                  </button>
                  <button type="button" className="icon-btn" title="Move down" disabled={i === steps.length - 1} onClick={() => move(i, 1)}>
                    ▼
                  </button>
                  <button type="button" className="link-btn small" onClick={() => { setEditing(s.uid); setEditDraft(s); }}>
                    Edit
                  </button>
                  <button type="button" className="link-btn small danger" onClick={() => onChange(steps.filter((x) => x.uid !== s.uid))}>
                    Delete
                  </button>
                </div>
                <section>
                  <h4>Action</h4>
                  <Lines text={s.action} />
                </section>
                {s.test_data && (
                  <section>
                    <h4>Test Data</h4>
                    <DataList text={s.test_data} />
                  </section>
                )}
                <section>
                  <h4>Expected Result</h4>
                  <Lines text={s.expected} />
                </section>
              </div>
            </div>
          )
        )
      )}

      <div className="step-create">
        <div className="step-create-title">
          Step {steps.length + 1} <span className="muted small">— new step</span>
        </div>
        {error && <div className="alert">{error}</div>}
        <StepFields value={draft} onChange={setDraft} />
        <div className="step-builder-actions">
          <button type="button" className="btn btn-primary" onClick={create}>
            + Create Step
          </button>
          {(draft.action || draft.test_data || draft.expected) && (
            <button type="button" className="btn btn-subtle" onClick={() => { setDraft(EMPTY_STEP); setError(''); }}>
              Clear
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

// Name, description (with files) and steps.
//   files/onAddFiles/onRemoveFile: an existing script's files (changed right away)
//   without them, files are kept as pending and handed to onSubmit(body, pendingFiles)
export function ScriptForm({ initial, submitLabel, onSubmit, onCancel, files, onAddFiles, onRemoveFile, filesBusy }) {
  const [form, setForm] = useState(() => ({ name: '', description: '', ...initial, steps: withUid(initial?.steps || []) }));
  const [pending, setPending] = useState([]);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const isNew = !files;

  const submit = async (e) => {
    e.preventDefault();
    if (!form.name.trim()) return setError('Give the test script a name');
    if (!form.steps.length) return setError('Create at least one step (fill in the step and click Create Step)');
    setError('');
    setSaving(true);
    try {
      await onSubmit(
        { name: form.name, description: form.description, steps: form.steps.map(({ action, test_data, expected }) => ({ action, test_data, expected })) },
        pending
      );
    } catch (err) {
      setError(err.message);
      setSaving(false);
    }
  };

  return (
    <form className="form script-form" onSubmit={submit} noValidate>
      {error && <div className="alert">{error}</div>}
      <label>
        Name *
        <input value={form.name} maxLength={120} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="e.g. Create MRP group" />
      </label>
      <div className="form-section">
        <div className="form-section-title">Description</div>
        <textarea
          rows={rowsFor(form.description, 3)}
          value={form.description}
          onChange={(e) => setForm({ ...form, description: e.target.value })}
          placeholder="What this script checks, preconditions, notes…"
        />
        <ScriptFiles
          files={files || []}
          pending={pending}
          busy={filesBusy}
          setError={setError}
          onAdd={isNew ? (list) => setPending([...pending, ...list]) : onAddFiles}
          onRemove={isNew ? undefined : onRemoveFile}
          onRemovePending={(f) => setPending(pending.filter((x) => x !== f))}
        />
      </div>
      <div className="form-section">
        <div className="form-section-title">
          Steps <span className="count-badge">{form.steps.length}</span>
        </div>
        <p className="muted small hint">Testers run the steps in this order and mark each one Passed, Failed or Blocked.</p>
        <StepBuilder steps={form.steps} onChange={(steps) => setForm({ ...form, steps })} />
      </div>
      <div className="form-actions">
        {onCancel && (
          <button type="button" className="btn btn-subtle" onClick={onCancel}>
            Cancel
          </button>
        )}
        <button className="btn btn-primary" disabled={saving}>
          {saving ? 'Saving…' : submitLabel}
        </button>
      </div>
    </form>
  );
}

// Creates a test script (origin: 'library' | 'task' | 'set'), uploads its files, then onCreated(script).
export async function createScript(projectId, origin, body, pending) {
  const plan = await api(`/projects/${projectId}/test-plans`, { method: 'POST', body: { ...body, origin } });
  if (pending.length) plan.files = await apiUpload(`/test-plans/${plan.id}/files`, pending);
  return plan;
}

export function CreateScriptModal({ projectId, origin, title = 'Create Test Script', submitLabel = 'Create Test Script', onClose, onCreated }) {
  return (
    <Modal wide title={title} onClose={onClose}>
      <ScriptForm
        initial={{}}
        submitLabel={submitLabel}
        onCancel={onClose}
        onSubmit={async (body, pending) => onCreated(await createScript(projectId, origin, body, pending))}
      />
    </Modal>
  );
}

export { plural };
