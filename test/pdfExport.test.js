import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createAdminTablePdf, pdfDateStamp } from '../src/services/pdfExportService.js'

test('formatted admin PDF contains a valid PDF document and pagination metadata', async () => {
  const document = await createAdminTablePdf({
    title: 'Administrative Audit Trail',
    subtitle: 'System activity and accountability record',
    generatedBy: 'BFAR-NCR Test Administrator',
    filters: [{ label: 'Category', value: 'All categories' }],
    summary: [{ label: 'Exported activities', value: '2' }],
    columns: [
      { key: 'timestamp', header: 'Timestamp', width: 40 },
      { key: 'action', header: 'Action' },
    ],
    rows: [
      { timestamp: 'Nov 6, 2026, 10:00 AM', action: 'Reviewed report RPT-001' },
      { timestamp: 'Nov 6, 2026, 10:05 AM', action: 'Forwarded report to Pasig LGU' },
    ],
  })
  const bytes = new Uint8Array(document.output('arraybuffer'))
  assert.equal(new TextDecoder().decode(bytes.slice(0, 5)), '%PDF-')
  assert.ok(bytes.length > 1_000)
  assert.equal(document.getNumberOfPages(), 1)
})

test('PDF filenames use an ISO date stamp', () => {
  assert.equal(pdfDateStamp(new Date('2026-11-06T10:00:00+08:00')), '2026-11-06')
})
