import type { ReactNode } from 'react'
import { Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { CenterLayout } from './layouts/CenterLayout'
import { StationLayout } from './layouts/StationLayout'
import { LoginPage, RegisterPage } from './pages/AuthPages'
import { ExperimentsPage, OverviewPage, ProjectsPage, StationDetailPage, StationsPage, UsersPage, WorkflowsPage } from './pages/CenterPages'
import { ExperimentDetailPage, ExperimentWizardPage } from './pages/ExperimentPages'
import { MaterialsPage } from './pages/station/MaterialsPage'
import { ReagentsPage } from './pages/station/ReagentsPage'
import { StationOverviewPage, StationSettingsPage } from './pages/station/StationHome'
import { StationTaskPage, StationTasksPage } from './pages/station/TasksPage'
import { StationWorkflowPage, StationWorkflowsPage } from './pages/station/StationWorkflows'
import { WorkflowEditorPage } from './pages/WorkflowEditor'
import { useStore } from './store'

function Guard({ children }: { children: ReactNode }) {
  const { state } = useStore()
  const loc = useLocation()
  if (!state.session) return <Navigate to="/login" replace state={{ from: loc.pathname }} />
  return children
}

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route path="/register" element={<RegisterPage />} />
      <Route element={<Guard><CenterLayout /></Guard>}>
        <Route path="/" element={<OverviewPage />} />
        <Route path="/experiments" element={<ExperimentsPage />} />
        <Route path="/experiments/:id/wizard" element={<ExperimentWizardPage />} />
        <Route path="/experiments/:id" element={<ExperimentDetailPage />} />
        <Route path="/stations" element={<StationsPage />} />
        <Route path="/stations/:id" element={<StationDetailPage />} />
        <Route path="/workflows" element={<WorkflowsPage />} />
        <Route path="/workflows/:id" element={<WorkflowEditorPage />} />
        <Route path="/projects" element={<ProjectsPage />} />
        <Route path="/users" element={<UsersPage />} />
      </Route>
      <Route path="/console/:stationId" element={<Guard><StationLayout /></Guard>}>
        <Route index element={<Navigate to="overview" replace />} />
        <Route path="overview" element={<StationOverviewPage />} />
        <Route path="workflows" element={<StationWorkflowsPage />} />
        <Route path="workflows/:id" element={<StationWorkflowPage />} />
        <Route path="tasks" element={<StationTasksPage />} />
        <Route path="tasks/:id" element={<StationTaskPage />} />
        <Route path="materials" element={<MaterialsPage />} />
        <Route path="reagents" element={<ReagentsPage />} />
        <Route path="settings" element={<StationSettingsPage />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  )
}
