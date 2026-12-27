import assert from 'node:assert/strict'
import { test } from 'node:test'
import { normalizeFeedbackRecord } from '../src/utils/feedbackRecord.js'
import {
  assessMarketLocation,
  googleMapsView,
  PASIG_PUBLIC_MARKET_GEOFENCE,
} from '../src/utils/locationIntegrity.js'
import { normalizeReportRecord } from '../src/utils/reportRecord.js'
import { normalizeScanRecord } from '../src/utils/scanRecord.js'

const inspectorUid = 'FyvkHoJs9XO5MVfkop4x0DAn9JB2'

test('admin normalizes the Inspector mobile report document without losing evidence', () => {
  const report = normalizeReportRecord({
    assessment: {
      fishType: 'Bangus',
      freshness: 'Fresh',
      confidence: 69,
      overallStatus: 'WARNING',
      image: 'file:///data/user/0/com.frish_inspector/cache/scan.jpg',
      location: { latitude: 14.5586, longitude: 121.0841 },
      sensor: { ammonia: 'Low', temperature: 4 },
      detectedParts: [{ class: 'Eyes', confidence: 0.74 }],
    },
    vendor: { vendorName: 'Geri', stallNumber: '6', contactNumber: '09854631278' },
    inspector: { findings: 'Spoiled', actionTaken: 'Verbal' },
    sourceType: 'inspector',
    status: 'submitted',
    createdBy: { uid: inspectorUid, role: 'inspector' },
  })

  assert.equal(report.vendorName, 'Geri')
  assert.equal(report.description, 'Spoiled')
  assert.equal(report.actionTaken, 'Verbal')
  assert.equal(report.sourceType, 'inspector')
  assert.equal(report.status, 'submitted')
  assert.equal(report.assessment.fishType, 'Bangus')
  assert.equal(report.assessment.localImagePath.startsWith('file:///'), true)
  assert.equal(report.assessment.imageUrl, '')
  assert.equal(report.compatibility.legacyMobileSchema, true)
})

const NOT_MEASURED = { temperature: null, humidity: null, ammonia: null, gasResistance: null }
const MADE_UP_SENSOR = { temperature: 0, humidity: 0, ammonia: 'Low', gasResistance: 0 }

test('admin treats the readings an old Inspector app made up as not recorded', () => {
  const saved = { assessment: { overallStatus: 'PASS', shelfLife: 0, sensor: { ...MADE_UP_SENSOR } } }
  const { assessment } = normalizeReportRecord(saved)

  assert.deepEqual(assessment.sensor, NOT_MEASURED)
  assert.equal(assessment.shelfLife, null)
  assert.equal(assessment.overallStatus, 'PASS')
  assert.deepEqual(saved.assessment.sensor, MADE_UP_SENSOR)
})

test('admin treats the old sensor reading copied into later reports as not recorded', () => {
  const copied = { temperature: 31.43, humidity: 54.05, ammonia: 'Low', gasResistance: 20.44 }
  const saved = { assessment: { overallStatus: 'FAIL', shelfLife: 0, sensor: { ...copied } } }
  const { assessment } = normalizeReportRecord(saved)

  assert.deepEqual(assessment.sensor, NOT_MEASURED)
  assert.equal(assessment.shelfLife, null)
  assert.equal(assessment.overallStatus, 'FAIL')
  assert.deepEqual(saved.assessment.sensor, copied)
})

test('admin treats a shelf life of 0 without any reading as not recorded', () => {
  for (const sensor of [undefined, {}, NOT_MEASURED]) {
    const { assessment } = normalizeReportRecord({ assessment: { shelfLife: 0, sensor } })
    assert.equal(assessment.shelfLife, null)
  }
})

test('admin keeps a real shelf life beside made-up readings', () => {
  const { assessment } = normalizeReportRecord({ assessment: { shelfLife: 24, sensor: MADE_UP_SENSOR } })

  assert.deepEqual(assessment.sensor, NOT_MEASURED)
  assert.equal(assessment.shelfLife, 24)
})

test('admin keeps real readings, including a real zero', () => {
  for (const real of [
    { temperature: 0, humidity: 71, ammonia: 'Low', gasResistance: 18 },
    { temperature: 31.43, humidity: 54.05, ammonia: 'Low', gasResistance: 20.45 },
    { temperature: 0, humidity: 0, ammonia: 'High', gasResistance: 0 },
    { temperature: 0, humidity: null, ammonia: null, gasResistance: null },
  ]) {
    const { assessment } = normalizeReportRecord({ assessment: { shelfLife: 0, sensor: real } })
    assert.deepEqual(assessment.sensor, real)
    assert.equal(assessment.shelfLife, 0)
  }
})

test('admin keeps readings that the Inspector app saved as missing', () => {
  const { assessment } = normalizeReportRecord({ assessment: { shelfLife: null, sensor: NOT_MEASURED } })

  assert.deepEqual(assessment.sensor, NOT_MEASURED)
  assert.equal(assessment.shelfLife, null)
})

test('admin normalizes Inspector mobile scan records and device-local images safely', () => {
  const scan = normalizeScanRecord({
    id: 'mobile-scan-001',
    fishType: 'Galunggong (Round Scad)',
    freshness: 'Fresh',
    confidence: 88,
    imagePath: 'file:///data/user/0/com.frish_inspector/cache/scan.jpg',
    createdBy: { uid: inspectorUid, email: 'inspector@example.com', role: 'inspector' },
  })

  assert.equal(scan.assessmentCode.startsWith('GG - '), true)
  assert.equal(scan.species, 'Galunggong (Round Scad)')
  assert.equal(scan.status, 'fresh')
  assert.equal(scan.inspectorUid, inspectorUid)
  assert.equal(scan.photo, '')
  assert.equal(scan.imageAvailability, 'Device-local path only')
})

test('admin normalizes mobile feedback for the BFAR feedback inbox', () => {
  const feedback = normalizeFeedbackRecord({
    id: 'feedback-001',
    userId: inspectorUid,
    userEmail: 'inspector@example.com',
    userName: 'Inspector Demo',
    role: 'inspector',
    rating: 2,
    message: 'The scan took too long.',
    status: 'pending',
    platform: 'mobile',
    appVersion: '0.1.0',
  })

  assert.equal(feedback.user, 'Inspector Demo')
  assert.equal(feedback.userType, 'Inspector')
  assert.equal(feedback.sentiment, 'negative')
  assert.equal(feedback.status, 'pending')
  assert.equal(feedback.feedbackCode.startsWith('FDB-'), true)
})

test('location integrity distinguishes missing, inside, and outside coordinates', () => {
  assert.equal(assessMarketLocation({ latitude: 0, longitude: 0 }).state, 'missing')
  assert.equal(assessMarketLocation({
    latitude: PASIG_PUBLIC_MARKET_GEOFENCE.latitude,
    longitude: PASIG_PUBLIC_MARKET_GEOFENCE.longitude,
  }).state, 'verified')
  assert.equal(assessMarketLocation({ latitude: 14.5995, longitude: 120.9842 }).state, 'outside')
})

test('GIS view uses the same Google Maps provider as the Consumer app', () => {
  const result = assessMarketLocation({
    latitude: PASIG_PUBLIC_MARKET_GEOFENCE.latitude,
    longitude: PASIG_PUBLIC_MARKET_GEOFENCE.longitude,
  })
  const map = googleMapsView(result, PASIG_PUBLIC_MARKET_GEOFENCE, 'browser-restricted-test-key')

  assert.equal(map.provider, 'google_maps')
  assert.equal(map.api, 'maps_embed')
  assert.equal(map.configured, true)
  assert.match(map.embedUrl, /^https:\/\/www\.google\.com\/maps\/embed\/v1\/place\?/)
  assert.match(map.openUrl, /^https:\/\/www\.google\.com\/maps\/search\//)
  assert.equal(map.markerLabel, 'Submitted scan location')
})

test('GIS view keeps a navigable Google Maps link when the web embed key is absent', () => {
  const map = googleMapsView(assessMarketLocation({ latitude: 0, longitude: 0 }))
  assert.equal(map.configured, false)
  assert.equal(map.embedUrl, '')
  assert.match(map.openUrl, /query=14\.5586%2C121\.0841/)
})
