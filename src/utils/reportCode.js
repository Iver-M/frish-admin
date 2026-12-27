// The Inspector app saves its report number, RPT-YYYYMMDD-0001, as the document
// ID and in `reportId`.
const INSPECTOR_REPORT_NUMBER = /^RPT-\d{8}-\d{4,}$/

// The report number shown on every page. The inspector's own number wins over
// `reportCode`, where earlier portal versions saved a 4-digit number.
export function getReportCode(report) {
  const inspectorNumber = [report?.id, report?.reportId].find((value) => INSPECTOR_REPORT_NUMBER.test(value))
  if (inspectorNumber) return inspectorNumber
  if (report?.reportCode) return report.reportCode
  const number = [...String(report?.id || '')]
    .reduce((total, character) => (total * 31 + character.charCodeAt(0)) % 10000, 0)
  return `RPT-${String(number).padStart(4, '0')}`
}
