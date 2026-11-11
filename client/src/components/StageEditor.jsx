import { STAGE_CATEGORIES } from '../constants.js';

const MAX_STAGES = 15;
let nextUid = 1;
// Rows carry a local uid so React keeps inputs stable while stages are added, removed and reordered.
export const withUids = (stages) => stages.map((s) => ({ ...s, uid: nextUid++ }));

// Edits a project's stages in board order: name, what it counts as, order, add, remove.
// `stages`: [{ uid, key?, name, category, task_count? }]. `onRemove(row)` lets the caller handle stages that hold tasks.
export default function StageEditor({ stages, onChange, onRemove, disabled }) {
  const update = (uid, changes) => onChange(stages.map((s) => (s.uid === uid ? { ...s, ...changes } : s)));
  const move = (index, delta) => {
    const next = [...stages];
    const [row] = next.splice(index, 1);
    next.splice(index + delta, 0, row);
    onChange(next);
  };
  const remove = (row) => {
    onChange(stages.filter((s) => s.uid !== row.uid));
    onRemove?.(row);
  };
  const add = () => onChange([...stages, ...withUids([{ name: '', category: 'in_progress' }])]);

  return (
    <div className="stage-editor">
      <div className="stage-row stage-head muted small">
        <span />
        <span>Stage name</span>
        <span>Counts as</span>
        <span />
      </div>
      {stages.map((s, i) => (
        <div className="stage-row" key={s.uid}>
          <span className="stage-order">
            <button type="button" className="icon-btn" title="Move up" disabled={disabled || i === 0} onClick={() => move(i, -1)}>
              ▲
            </button>
            <button
              type="button"
              className="icon-btn"
              title="Move down"
              disabled={disabled || i === stages.length - 1}
              onClick={() => move(i, 1)}
            >
              ▼
            </button>
          </span>
          <input
            value={s.name}
            maxLength={40}
            required
            disabled={disabled}
            placeholder={`Stage ${i + 1}`}
            onChange={(e) => update(s.uid, { name: e.target.value })}
            aria-label={`Stage ${i + 1} name`}
          />
          <select
            value={s.category}
            disabled={disabled}
            onChange={(e) => update(s.uid, { category: e.target.value })}
            aria-label={`Stage ${i + 1} counts as`}
          >
            {STAGE_CATEGORIES.map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
          </select>
          <span className="stage-actions">
            {s.task_count > 0 && <span className="muted small">{s.task_count}</span>}
            <button
              type="button"
              className="icon-btn"
              title="Remove stage"
              disabled={disabled || stages.length <= 2}
              onClick={() => remove(s)}
            >
              ✕
            </button>
          </span>
        </div>
      ))}
      {!disabled && (
        <button type="button" className="link-btn small" onClick={add} disabled={stages.length >= MAX_STAGES}>
          + Add stage
        </button>
      )}
      <p className="muted small hint">
        Stages are the Board's columns, left to right. New tasks start in the first stage. "Counts as" decides open and done
        counts and epic progress (In progress and In review both count as being worked on); at least one stage must count as Done. 2 to {MAX_STAGES} stages.
      </p>
    </div>
  );
}
