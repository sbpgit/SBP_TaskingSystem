import { Navigate, Route, Routes } from 'react-router-dom';
import { useAuth } from './AuthContext.jsx';
import Layout from './components/Layout.jsx';
import Login from './pages/Login.jsx';
import Register from './pages/Register.jsx';
import ForgotPassword from './pages/ForgotPassword.jsx';
import Projects from './pages/Projects.jsx';
import Board from './pages/Board.jsx';
import Backlog from './pages/Backlog.jsx';
import Epics from './pages/Epics.jsx';
import MyTasks from './pages/MyIssues.jsx';
import ProjectSettings from './pages/ProjectSettings.jsx';
import Employees from './pages/Employees.jsx';
import EmployeeDetail from './pages/EmployeeDetail.jsx';
import Teams from './pages/Teams.jsx';
import TeamDetail from './pages/TeamDetail.jsx';
import Reports from './pages/Reports.jsx';
import ProjectReport from './pages/ProjectReport.jsx';
import EmployeeReport from './pages/EmployeeReport.jsx';
import { TestScripts, TestSets, TestScriptPage, TestSetPage } from './pages/Tests.jsx';
import { TestRunPage, TaskSetPage } from './pages/TestRun.jsx';
import Versions from './pages/Versions.jsx';
import { SHOW_CLIENTS } from './constants.js';

function Protected({ children }) {
  const { user, loading } = useAuth();
  if (loading) return <div className="center-screen">Loading…</div>;
  if (!user) return <Navigate to="/login" replace />;
  return children;
}

export default function App() {
  const { user } = useAuth();
  return (
    <Routes>
      <Route path="/login" element={user ? <Navigate to="/" replace /> : <Login />} />
      <Route path="/register" element={user ? <Navigate to="/" replace /> : <Register />} />
      <Route path="/forgot-password" element={user ? <Navigate to="/" replace /> : <ForgotPassword />} />
      <Route
        element={
          <Protected>
            <Layout />
          </Protected>
        }
      >
        {/* Everyone lands on Clients after login (Projects while clients are hidden): Super Admins see all
            clients, Managers of several clients see theirs, everyone else goes straight to their own client. */}
        <Route path="/" element={<Navigate to={SHOW_CLIENTS ? '/clients' : '/projects'} replace />} />
        <Route path="/projects" element={<Projects />} />
        <Route path="/my-tasks" element={<MyTasks />} />
        <Route path="/my-issues" element={<Navigate to="/my-tasks" replace />} />
        <Route path="/employees" element={<Employees />} />
        <Route path="/employees/:employeeId" element={<EmployeeDetail />} />
        <Route path="/clients" element={SHOW_CLIENTS ? <Teams /> : <Navigate to="/projects" replace />} />
        <Route path="/clients/:teamId" element={SHOW_CLIENTS ? <TeamDetail /> : <Navigate to="/projects" replace />} />
        <Route path="/teams" element={<Navigate to="/clients" replace />} />
        <Route path="/projects/:projectId/board" element={<Board />} />
        <Route path="/projects/:projectId/backlog" element={<Backlog />} />
        <Route path="/projects/:projectId/epics" element={<Epics />} />
        <Route path="/projects/:projectId/settings" element={<ProjectSettings />} />
        <Route path="/projects/:projectId/reports" element={<ProjectReport />} />
        <Route path="/projects/:projectId/test-plans" element={<Navigate to="../tests/scripts" relative="path" replace />} />
        <Route path="/projects/:projectId/tests" element={<Navigate to="scripts" replace />} />
        <Route path="/projects/:projectId/tests/scripts" element={<TestScripts />} />
        <Route path="/projects/:projectId/tests/scripts/:planId" element={<TestScriptPage />} />
        <Route path="/projects/:projectId/tests/sets" element={<TestSets />} />
        <Route path="/projects/:projectId/tests/sets/:setId" element={<TestSetPage />} />
        <Route path="/projects/:projectId/tests/runs/:runId" element={<TestRunPage />} />
        <Route path="/projects/:projectId/tests/task-sets/:taskSetId" element={<TaskSetPage />} />
        <Route path="/projects/:projectId/versions" element={<Versions />} />
        <Route path="/projects/:projectId/versions/:versionId" element={<Versions />} />
        <Route path="/reports" element={<Reports />} />
        <Route path="/reports/people/me" element={<EmployeeReport />} />
        <Route path="/reports/people/:userId" element={<EmployeeReport />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
