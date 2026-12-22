import { useState } from 'react'
import { FiDownload } from 'react-icons/fi'
import { downloadAdminTablePdf, pdfDateStamp } from '../../../services/pdfExportService.js'
import { formatConsumerDate } from '../../../services/consumerAuthorityPolicy.js'

const label = (value) => String(value || '').replace(/_/g, ' ').replace(/\b\w/g, (letter) => letter.toUpperCase()).replace(/\bLgu\b/g, 'LGU')
const count = (records, statuses) => String(records.filter(({ status }) => statuses.includes(status)).length)

// BFAR-only register of the cases currently listed.
export default function CaseRegisterExport({ records, user }) {
  const [exporting, setExporting] = useState(false)
  const [error, setError] = useState('')

  async function handleExport() {
    if (!records.length || exporting) return
    setExporting(true)
    setError('')
    try {
      await downloadAdminTablePdf({
        filename: `frish-consumer-authority-cases-${pdfDateStamp()}.pdf`,
        title: 'Consumer Authority Case Register',
        subtitle: 'BFAR-NCR accepted Consumer concerns',
        generatedBy: user?.name || user?.displayName || user?.email || 'BFAR-NCR Administrator',
        filters: [{ label: 'Access scope', value: 'BFAR-NCR authority cases' }],
        summary: [
          { label: 'Exported cases', value: String(records.length) },
          { label: 'Awaiting assignment', value: count(records, ['submitted']) },
          { label: 'Under investigation', value: count(records, ['assigned', 'in_progress']) },
          { label: 'With LGU', value: count(records, ['forwarded_lgu']) },
        ],
        columns: [
          { key: 'caseId', header: 'Case ID', width: 31 },
          { key: 'title', header: 'Case title', width: 42 },
          { key: 'vendor', header: 'Vendor or stall', width: 39 },
          { key: 'market', header: 'Market', width: 38 },
          { key: 'status', header: 'Status', width: 30 },
          { key: 'inspector', header: 'Assigned inspector', width: 42 },
          { key: 'updated', header: 'Last updated' },
        ],
        rows: records.map((item) => ({
          caseId: item.caseId || item.id,
          title: item.title,
          vendor: item.vendorOrStall,
          market: item.assignedMarket,
          status: label(item.status),
          inspector: item.assignedInspectorName || 'Not assigned',
          updated: formatConsumerDate(item.updatedAt || item.createdAt),
        })),
      })
    } catch (pdfError) {
      console.error(pdfError)
      setError('The Consumer case PDF could not be prepared. Please try again.')
    } finally {
      setExporting(false)
    }
  }

  return <>
    <button className="btn btn-outline btn-sm" type="button" onClick={handleExport} disabled={exporting || !records.length}>
      <FiDownload size={14} /> {exporting ? 'Preparing PDF...' : 'Download PDF'}
    </button>
    {error && <span className="intake-alert" role="alert">{error}</span>}
  </>
}
