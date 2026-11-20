import { Link } from 'react-router-dom';
import { daysBetween, formatDate, localDate } from '../hooks.js';

export const VERSION_STATUS = { active: 'Active', upcoming: 'Upcoming', completed: 'Completed' };

export function VersionStatus({ status }) {
  return <span className={`version-status version-${status}`}>{VERSION_STATUS[status] || status}</span>;
}

// "5 days left", "starts in 3 days", "ended 2 days ago".
export function versionTiming(v, today = localDate()) {
  if (v.status === 'upcoming') {
    const n = daysBetween(today, v.start_date);
    return `starts in ${n} day${n === 1 ? '' : 's'}`;
  }
  if (v.status === 'active') {
    const n = daysBetween(today, v.end_date);
    return n === 0 ? 'last day' : `${n} day${n === 1 ? '' : 's'} left`;
  }
  const n = daysBetween(v.end_date, today);
  return `ended ${n} day${n === 1 ? '' : 's'} ago`;
}

// Version picker shown on the Board, Backlog and Epics pages.
export default function VersionBar({ project, version, onSelect }) {
  if (!project || !version) return null;
  return (
    <div className="version-bar">
      <label className="version-pick">
        <span className="muted small">Version</span>
        <select value={version.id} onChange={(e) => onSelect(Number(e.target.value))}>
          {project.versions.map((v) => (
            <option key={v.id} value={v.id}>
              {v.name} ({VERSION_STATUS[v.status]})
            </option>
          ))}
        </select>
      </label>
      <VersionStatus status={version.status} />
      <span className="muted small">
        {formatDate(version.start_date)} – {formatDate(version.end_date)} · {versionTiming(version)}
      </span>
      <span className="muted small">
        {version.done_count}/{version.task_count} done
      </span>
      {version.goal && <span className="version-goal small" title="Goal">🎯 {version.goal}</span>}
      <Link className="small version-manage" to={`/projects/${project.id}/versions/${version.id}`}>
        {project.can_manage_versions ? 'Manage versions' : 'Version details'}
      </Link>
    </div>
  );
}
