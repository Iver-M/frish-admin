import { formatConsumerDate } from '../../../services/consumerAuthorityPolicy.js'
import { getReportCode } from '../../../utils/reportCode.js'
import { normalizeReportRecord, reportSourceLabel } from '../../../utils/reportRecord.js'

export const LGU_STATUSES = [
  { value: 'all', label: 'All statuses' },
  { value: 'forwarded-lgu', label: 'Awaiting LGU action' },
  { value: 'under-lgu-action', label: 'Under LGU action' },
  { value: 'under-review', label: 'With BFAR-NCR' },
  { value: 'resolved', label: 'Resolved' },
]

export function isLguReportVisible(report, user) {
  return report.marketId === user?.marketId
    && LGU_STATUSES.slice(1).some(({ value }) => value === report.status)
    // Reports BFAR is reviewing or closed itself stay private unless the LGU handled them.
    && (Boolean(report.lguReturn) || (report.status !== 'under-review' && !report.bfarDecision))
}

export function vendorOrStall(report) {
  return report.stallNumber
    ? [report.vendorName === 'Vendor not recorded' ? '' : report.vendorName, `Stall ${report.stallNumber}`].filter(Boolean).join(' · ')
    : report.vendorName
}

export function caseReason(reason) {
  return String(reason || '').replace(/_/g, ' ').trim().replace(/\b\w/g, (letter) => letter.toUpperCase()).replace(/\bLgu\b/g, 'LGU') || 'Not recorded'
}

export function lguCaseRows(reports, consumerCases, user) {
  const reportRows = reports.map(normalizeReportRecord).filter(report => isLguReportVisible(report, user)).map(report => ({
    key: `report:${report.id}`,
    type: 'inspector',
    sourceLabel: report.sourceType === 'consumer' ? 'Legacy Consumer report' : `${reportSourceLabel(report)} report`,
    reference: getReportCode(report),
    title: report.title,
    market: report.assignedMarket,
    vendor: vendorOrStall(report),
    reason: caseReason(report.reason),
    description: report.description,
    status: report.status,
    updatedAt: report.updatedAt,
    submittedAt: report.createdAt,
    searchFields: [report.id, report.vendorName, report.stallNumber, report.assignedInspectorName, report.assessment?.fishType],
    csvVendor: report.vendorName,
    csvSource: report.sourceType,
    csvInspector: report.assignedInspectorName,
    path: `/reports/${encodeURIComponent(report.id)}`,
    action: ['resolved', 'under-review'].includes(report.status) ? 'View report' : 'Review & decide',
  }))

  const consumerRows = consumerCases.filter(record => record.marketId === user?.marketId
    && ['forwarded_lgu', 'lgu_decided', 'closed_lgu_action', 'resolved'].includes(record.status)).map(record => ({
    key: `case:${record.id}`,
    type: 'consumer',
    sourceLabel: 'Consumer case',
    reference: record.id,
    title: record.title,
    market: record.assignedMarket,
    vendor: record.vendorOrStall || 'Vendor not recorded',
    reason: caseReason(record.reason),
    status: LGU_ROW_STATUS[record.status],
    updatedAt: record.updatedAt || record.createdAt,
    searchFields: [record.reason],
    csvVendor: record.vendorOrStall,
    csvSource: 'consumer',
    path: `/reports?view=consumer-cases&caseId=${encodeURIComponent(record.id)}`,
    action: 'Open case',
  }))

  return [...reportRows, ...consumerRows].sort((a, b) => timestampValue(b.updatedAt) - timestampValue(a.updatedAt))
}

// LGU view of Consumer case statuses (case flow contract 1.1.0). After the LGU
// records its decision the case waits for BFAR-NCR, which the LGU sees as resolved.
const LGU_ROW_STATUS = Object.freeze({
  forwarded_lgu: 'forwarded-lgu',
  lgu_decided: 'under-review',
  closed_lgu_action: 'resolved',
  resolved: 'resolved',
})

export function filterLguCases(rows, query, source, status) {
  const search = query.trim().toLowerCase()
  return rows.filter(row => (source === 'all' || row.type === source)
    && (status === 'all' || row.status === status)
    && [row.reference, row.title, row.market, row.vendor, row.reason, ...row.searchFields].join(' ').toLowerCase().includes(search))
}

export function lguExportRow(row) {
  return [row.reference, row.title, row.csvVendor, row.market, row.csvSource, row.csvInspector, statusLabel(row.status), formatConsumerDate(row.submittedAt)]
    .map(value => typeof value === 'string' && /^[\s\uFEFF]*[=+@-]|^[\t\r\n]/.test(value) ? `'${value}` : value)
}

export function timestampValue(value) {
  return value?.toMillis?.() || (typeof value === 'string' ? Date.parse(value) || 0 : 0)
}

export function statusLabel(status) {
  return status.replace(/[-_]/g, ' ').replace(/\b\w/g, (letter) => letter.toUpperCase())
    .replace('Forwarded Lgu', 'Forwarded to LGU').replace('Lgu', 'LGU')
}

export const REPORT_EXPORT_HEADERS = ['Report code', 'Title', 'Vendor', 'Market', 'Source', 'Inspector', 'Status', 'Submitted']

export function downloadReportsCsv(rows) {
  const contents = [REPORT_EXPORT_HEADERS, ...rows]
    .map((row) => row.map((value) => `"${String(value ?? '').replace(/"/g, '""')}"`).join(','))
    .join('\r\n')
  const url = URL.createObjectURL(new Blob([contents], { type: 'text/csv;charset=utf-8' }))
  const link = document.createElement('a')
  link.href = url
  link.download = `frish-reports-${new Date().toISOString().slice(0, 10)}.csv`
  link.click()
  URL.revokeObjectURL(url)
}
