import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { registerHooks } from 'node:module'
import { test } from 'node:test'
import { transformWithEsbuild } from 'vite'
import { filterLguCases, lguCaseRows, lguExportRow } from '../src/pages/admin/reports/lguReports.js'
import { getReportCode } from '../src/utils/reportCode.js'

const PHONE_NUMBER = 'RPT-20260105-0001'
const OLD_NUMBER = 'RPT-4321'
const phoneReport = {
  id: PHONE_NUMBER, reportId: PHONE_NUMBER, sourceType: 'inspector', status: 'submitted',
  vendor: { vendorName: 'Sample Fish Stall', stallNumber: '17' },
  createdBy: { uid: 'inspector-1', role: 'inspector' },
}
const handledReport = { ...phoneReport, reportCode: OLD_NUMBER, marketId: 'pasig' }

test('a new phone report shows the number the inspector sees', () => {
  assert.equal(getReportCode(phoneReport), PHONE_NUMBER)
  assert.equal(getReportCode({ id: PHONE_NUMBER }), PHONE_NUMBER)
  assert.equal(getReportCode({ id: 'random-id', reportId: PHONE_NUMBER }), PHONE_NUMBER)
})

test('a handled report shows the phone number instead of its saved 4-digit number', () => {
  assert.equal(getReportCode(handledReport), PHONE_NUMBER)
})

test('two reports from the same day show different numbers', () => {
  const second = { id: 'RPT-20260105-0002', reportId: 'RPT-20260105-0002' }
  assert.deepEqual([phoneReport, second].map(getReportCode), [PHONE_NUMBER, 'RPT-20260105-0002'])
  assert.equal(getReportCode({ id: 'RPT-20260105-10000' }), 'RPT-20260105-10000')
})

test('the document ID wins when the saved reportId names another report', () => {
  assert.equal(getReportCode({ ...phoneReport, reportId: 'RPT-20260105-0009' }), PHONE_NUMBER)
})

test('an older report keeps the number it has now', () => {
  // 'ab' gives 97 * 31 + 98 = 3105.
  assert.equal(getReportCode({ id: 'ab' }), 'RPT-3105')
  assert.equal(getReportCode({ id: 'ab', reportId: 'ab' }), 'RPT-3105')
  assert.equal(getReportCode({ id: 'ab', reportCode: 'RPT-1045' }), 'RPT-1045')
  assert.equal(getReportCode({ id: 'ab', reportId: `x${PHONE_NUMBER}` }), 'RPT-3105')
  assert.equal(getReportCode(undefined), 'RPT-0000')
})

test('the LGU list and export show the phone number, and search finds both numbers', () => {
  const rows = lguCaseRows([{ ...handledReport, status: 'forwarded-lgu' }], [], { role: 'market_admin', marketId: 'pasig' })
  assert.equal(rows[0].reference, PHONE_NUMBER)
  assert.equal(lguExportRow(rows[0])[0], PHONE_NUMBER)
  for (const query of [PHONE_NUMBER, OLD_NUMBER, OLD_NUMBER.toLowerCase()]) {
    assert.equal(filterLguCases(rows, query, 'all', 'all').length, 1, query)
  }
  assert.equal(filterLguCases(rows, 'RPT-9999', 'all', 'all').length, 0)
})

// Runs the real report pages with a fake React, session and database, so that a
// test can read what a page shows and press its confirm buttons.
const fakes = `data:text/javascript,${encodeURIComponent(`
  export const state = { reports: [], saved: [] }
  const save = (...args) => { state.saved.push(args) }
  export const updateReportWithAudit = async (id, report, audit) => save(id, { report, audit })
  export const sendReporterUpdate = async (id, reporterUpdate, notification, audit) => save(id, { notification, audit })
  export const listActiveInspectors = null, subscribeRecord = null
  export const subscribeInspectorProfiles = null, subscribeMarketRecords = null
  export const useAuth = () => ({ user: state.user, isBfarAdmin: state.user.role === 'bfar_admin', isFirebaseEnabled: false })
  export const getReports = () => state.reports
  export const useState = initial => [typeof initial === 'function' ? initial() : initial, () => {}]
  export const useEffect = () => {}
  export const useMemo = build => build()
  export const useRef = initial => ({ current: initial })
  export const useLayoutEffect = () => {}
  export const useFilterParams = defaults => [{ ...defaults, search: state.search }, () => {}, () => {}]
  export const useNavigate = () => () => {}
  export const useParams = () => ({ reportId: state.reports[0].id })
  export const useSearchParams = () => [new URLSearchParams({ search: state.search })]
  export const Link = 'a', Navigate = 'test-redirect', BfarBannerAction = 'test-banner'
  export default 'test-component'
`)}`
const { state } = await import(fakes)

async function loadPage(name) {
  const target = new URL(`../src/pages/admin/reports/${name}`, import.meta.url)
  const { code } = await transformWithEsbuild(await readFile(target, 'utf8'), target.pathname, { jsx: 'automatic' })
  const hooks = registerHooks({
    resolve(specifier, context, nextResolve) {
      const real = /jsx-runtime$|react-icons|\/utils\/|lguReports\.js$|queueGroups\.js$/.test(specifier)
      if (context.parentURL === target.href && !real) return { url: fakes, shortCircuit: true }
      return nextResolve(specifier, context)
    },
    load(url, context, nextLoad) {
      if (url === target.href) return { format: 'module', source: code, shortCircuit: true }
      return nextLoad(url, context)
    },
  })
  try { return (await import(target.href)).default } finally { hooks.deregister() }
}

// Every element the page renders, including those inside its own components.
function elementsOf(node) {
  if (Array.isArray(node)) return node.flatMap(elementsOf)
  if (!node?.props) return []
  const inner = typeof node.type === 'function' ? node.type(node.props) : node.props.children
  return [node, ...elementsOf(inner)]
}

const bfar = { uid: 'bfar-1', role: 'bfar_admin' }
const lgu = { uid: 'lgu-1', role: 'market_admin', marketId: 'pasig' }
const ReportDetail = await loadPage('ReportDetail.jsx')

async function confirm(title, user, report) {
  Object.assign(state, { user, reports: [report], saved: [] })
  const dialog = elementsOf(ReportDetail()).find(({ props }) => props.onConfirm && title.test(props.title))
  assert.deepEqual(dialog.props.details[0], { label: 'Report', value: PHONE_NUMBER })
  assert.equal(await dialog.props.onConfirm(), true)
  assert.equal(state.saved.length, 1)
  assert.equal(state.saved[0][0], report.id)
  return state.saved[0][1]
}

test('a BFAR save stores the phone number on a new report', async () => {
  const { report } = await confirm(/Acknowledge and start BFAR review/, bfar, { ...phoneReport, status: 'under-review' })
  assert.equal(report.reportCode, PHONE_NUMBER)
})

test('a BFAR save leaves a number that is already saved as it is', async () => {
  const { report } = await confirm(/Acknowledge and start BFAR review/, bfar, { ...handledReport, status: 'under-review' })
  assert.equal(report.reportCode, OLD_NUMBER)
})

test('the reporter notification and its audit entry use the phone number', async () => {
  const { notification, audit } = await confirm(/Send conclusion/, bfar, {
    ...handledReport, status: 'resolved', lguAction: 'warning',
    reporterUpdate: { conclusion: 'Sample conclusion', message: 'A sample message for the reporter.' },
  })
  assert.equal(notification.reportId, PHONE_NUMBER)
  assert.equal(notification.reportCode, PHONE_NUMBER)
  assert.match(audit.details, new RegExp(`^${PHONE_NUMBER} — `))
})

test('LGU audit entries use the phone number, and LGU saves leave the saved number alone', async () => {
  for (const [title, status] of [[/Acknowledge receipt/, 'forwarded-lgu'], [/Submit the final LGU decision/, 'under-lgu-action']]) {
    const { report, audit } = await confirm(title, lgu, {
      ...handledReport, status, lguAction: 'warning', lguRemarks: 'Sample remarks for the decision.',
    })
    assert.match(audit.details, new RegExp(`^${PHONE_NUMBER} — `))
    assert.equal('reportCode' in report, false)
  }
})

test('BFAR search finds a handled report by its phone number and its old number', async () => {
  const Reports = await loadPage('Reports.jsx')
  const found = (search) => {
    Object.assign(state, { user: bfar, search, reports: [handledReport, { id: 'ab', sourceType: 'inspector' }] })
    return elementsOf(Reports()).find(({ props }) => props.groups).props.groups.flatMap(({ items }) => items.map(({ key }) => key))
  }
  assert.deepEqual(found(PHONE_NUMBER), [PHONE_NUMBER])
  assert.deepEqual(found(OLD_NUMBER), [PHONE_NUMBER])
  assert.deepEqual(found('RPT-3105'), ['ab'])
  assert.deepEqual(found('RPT-9999'), [])
})
