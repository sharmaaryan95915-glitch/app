import { Lock } from 'lucide-react'
import { lazy, Suspense, type ReactNode } from 'react'
import { Navigate, Route, Routes, useLocation } from 'react-router'

import { Layout } from './components/Layout'
import { EmptyState, Loading } from './components/ui'
import { useAuth } from './lib/auth'
import Login from './pages/Login'

const Overview = lazy(() => import('./pages/Overview'))
const Analytics = lazy(() => import('./pages/Analytics'))
const Applications = lazy(() => import('./pages/Applications'))
const ApplicationDetail = lazy(() => import('./pages/ApplicationDetail'))
const Dropoffs = lazy(() => import('./pages/Dropoffs'))
const Customers = lazy(() => import('./pages/Customers'))
const CustomerDetail = lazy(() => import('./pages/CustomerDetail'))
const Conversations = lazy(() => import('./pages/Conversations'))
const Tickets = lazy(() => import('./pages/Tickets'))
const TicketDetail = lazy(() => import('./pages/TicketDetail'))
const Notifications = lazy(() => import('./pages/Notifications'))
const Lenders = lazy(() => import('./pages/Lenders'))
const Exports = lazy(() => import('./pages/Exports'))
const Staff = lazy(() => import('./pages/Staff'))
const Audit = lazy(() => import('./pages/Audit'))
const Integrations = lazy(() => import('./pages/Integrations'))
const LeadQueue = lazy(() => import('./pages/LeadQueue'))
const Leads = lazy(() => import('./pages/Leads'))
const SettingsPage = lazy(() => import('./pages/Settings'))
const NotFound = lazy(() => import('./pages/NotFound'))

function RequireAuth({ children }: { children: ReactNode }) {
  const { session, restoring } = useAuth()
  const location = useLocation()
  if (restoring) return <Loading label="Signing you in…" className="min-h-screen" />
  if (!session) return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />
  return <>{children}</>
}

/** Each screen checks the role's permission; the API checks it again. */
function Gate({ perm, children }: { perm: string; children: ReactNode }) {
  const { can } = useAuth()
  if (!can(perm))
    return (
      <EmptyState icon={Lock} title="You don't have access to this page">
        Your role does not include this area. Ask a super admin to change your role in Staff & roles.
      </EmptyState>
    )
  return <Suspense fallback={<Loading />}>{children}</Suspense>
}

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route
        element={
          <RequireAuth>
            <Layout />
          </RequireAuth>
        }
      >
        <Route index element={<Gate perm="dashboard"><Overview /></Gate>} />
        <Route path="analytics" element={<Gate perm="dashboard"><Analytics /></Gate>} />
        <Route path="applications" element={<Gate perm="applications"><Applications /></Gate>} />
        <Route path="applications/:id" element={<Gate perm="applications"><ApplicationDetail /></Gate>} />
        <Route path="dropoffs" element={<Gate perm="dropoffs"><Dropoffs /></Gate>} />
        <Route path="my-calls" element={<Gate perm="leads:work"><LeadQueue /></Gate>} />
        <Route path="leads" element={<Gate perm="leads"><Leads /></Gate>} />
        <Route path="customers" element={<Gate perm="customers"><Customers /></Gate>} />
        <Route path="customers/:id" element={<Gate perm="customers"><CustomerDetail /></Gate>} />
        <Route path="conversations" element={<Gate perm="conversations"><Conversations /></Gate>} />
        <Route path="conversations/:id" element={<Gate perm="conversations"><Conversations /></Gate>} />
        <Route path="tickets" element={<Gate perm="tickets"><Tickets /></Gate>} />
        <Route path="tickets/:id" element={<Gate perm="tickets"><TicketDetail /></Gate>} />
        <Route path="notifications" element={<Gate perm="notifications"><Notifications /></Gate>} />
        <Route path="lenders" element={<Gate perm="lenders"><Lenders /></Gate>} />
        <Route path="exports" element={<Gate perm="exports"><Exports /></Gate>} />
        <Route path="staff" element={<Gate perm="staff"><Staff /></Gate>} />
        <Route path="audit" element={<Gate perm="audit"><Audit /></Gate>} />
        <Route path="integrations" element={<Gate perm="integrations"><Integrations /></Gate>} />
        <Route path="settings" element={<Gate perm="dashboard"><SettingsPage /></Gate>} />
        <Route path="*" element={<Gate perm="dashboard"><NotFound /></Gate>} />
      </Route>
    </Routes>
  )
}
