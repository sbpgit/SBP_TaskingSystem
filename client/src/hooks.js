import { useCallback, useEffect, useState } from 'react';
import { api } from './api.js';

export function useProject(projectId) {
  const [project, setProject] = useState(null);
  const [error, setError] = useState('');
  const reload = useCallback(() => {
    if (!projectId) return;
    api(`/projects/${projectId}`)
      .then((p) => {
        setProject(p);
        setError('');
      })
      .catch((e) => setError(e.message));
  }, [projectId]);
  useEffect(reload, [reload]);
  return { project, error, reload, setProject };
}

// Epics of a project (for pickers and filters). `reloadKey` lets callers force a reload.
// With `versionId`, only the epics of that version (a task's epic must be in the task's version).
export function useEpics(projectId, reloadKey = 0, versionId = null) {
  const [epics, setEpics] = useState([]);
  useEffect(() => {
    if (!projectId) return;
    api(`/projects/${projectId}/issues?type=epic${versionId ? `&version=${versionId}` : ''}`)
      .then(setEpics)
      .catch(() => setEpics([]));
  }, [projectId, reloadKey, versionId]);
  return epics;
}

// The version (sprint) the Board, Backlog and Epics pages show. The choice is remembered per project, so
// switching pages keeps it; without a choice it is the project's current version (the active one).
export function useVersion(project) {
  const key = project ? `version:${project.id}` : '';
  const [memory, setMemory] = useState({}); // fallback when localStorage is unavailable
  let picked = memory[key] || null;
  try {
    picked = Number(localStorage.getItem(key)) || picked;
  } catch {
    /* private mode etc. */
  }
  const versions = project?.versions || [];
  const version =
    versions.find((v) => v.id === picked) || versions.find((v) => v.id === project?.current_version_id) || versions[0] || null;
  const select = useCallback(
    (id) => {
      try {
        localStorage.setItem(key, String(id));
      } catch {
        /* ignore */
      }
      setMemory((m) => ({ ...m, [key]: Number(id) }));
    },
    [key]
  );
  return [version, select];
}

const pad = (n) => String(n).padStart(2, '0');
// 'YYYY-MM-DD' in local time.
export const localDate = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const addDays = (dateStr, days) => {
  const d = new Date(`${dateStr}T00:00:00`);
  d.setDate(d.getDate() + days);
  return localDate(d);
};
export const daysBetween = (from, to) => Math.round((new Date(`${to}T00:00:00`) - new Date(`${from}T00:00:00`)) / 86400000);

// Active people of one client (assignee / lead pickers). Returns [] until a client id is known.
export function useUsers(teamId) {
  const [users, setUsers] = useState([]);
  useEffect(() => {
    if (!teamId) {
      setUsers([]);
      return;
    }
    api(`/users?team_id=${teamId}`).then(setUsers).catch(() => setUsers([]));
  }, [teamId]);
  return users;
}

export function useTeams() {
  const [teams, setTeams] = useState([]);
  useEffect(() => {
    api('/teams').then(setTeams).catch(() => setTeams([]));
  }, []);
  return teams;
}

export function formatDate(value) {
  if (!value) return '';
  const d = new Date(value.replace(' ', 'T'));
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
}

export function formatDateTime(value) {
  if (!value) return '';
  const d = new Date(value.replace(' ', 'T'));
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}
