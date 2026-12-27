import React from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Route, Routes, useSearchParams } from 'react-router-dom'
import AdminLayout from '../../src/layout/AdminLayout.jsx'
import Reports from '../../src/pages/admin/reports/Reports.jsx'
import ConsumerIntake from '../../src/pages/admin/consumer-intake/ConsumerIntake.jsx'
import AuthorityCases from '../../src/pages/admin/authority-cases/AuthorityCases.jsx'
import EscalatedReports from '../../src/pages/admin/reports/EscalatedReports.jsx'
import { useAuth } from '../../src/context/AuthContext.jsx'
import '../../src/pages/admin/reports/Reports.css'
import '../../src/styles/theme.css'
import '../../src/styles/utilities.css'
function Preview() {
  const [params] = useSearchParams()
  const { isMarketAdmin } = useAuth()
  return <div style={{ padding: '16px', maxWidth: '1200px', margin: 'auto' }}><p style={{ marginBottom: '16px' }}>Synthetic UI fixture · no Firebase connection</p>{isMarketAdmin ? <EscalatedReports /> : params.get('view') === 'consumer-cases' ? <AuthorityCases embedded selectedCaseId={params.get('caseId') || ''} /> : <ConsumerIntake embedded selectedReportId={params.get('reportId') || ''} />}</div>
}
// /full/... renders the whole Report Management page inside the admin layout.
// The basename keeps the page's own links, such as its view tabs, under /full.
const fullPage = window.location.pathname.startsWith('/full/')
function FullPage() {
  return <Routes><Route element={<AdminLayout />}><Route path="*" element={<Reports />} /></Route></Routes>
}
createRoot(document.getElementById('root')).render(fullPage
  ? <BrowserRouter basename="/full"><FullPage /></BrowserRouter>
  : <BrowserRouter><Preview /></BrowserRouter>)
