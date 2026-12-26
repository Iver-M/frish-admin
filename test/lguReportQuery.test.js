import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { test } from 'node:test'

const asModule = source => `data:text/javascript,${encodeURIComponent(source)}`
const unused = ['addDoc', 'doc', 'getDoc', 'orderBy', 'runTransaction', 'serverTimestamp', 'updateDoc', 'writeBatch']
const firestore = asModule(`
  ${unused.map(name => `export const ${name} = () => { throw new Error('Unexpected ${name}') }`).join('\n')}
  export const queries = []
  export const collection = (_, name) => name
  export const where = (...args) => args
  export const query = (collection, ...constraints) => ({ collection, constraints })
  export const getDocs = async (ref) => { queries.push(ref); return { docs: [] } }
  export const onSnapshot = (ref) => { queries.push(ref); return () => {} }
`)
const service = new URL('../src/services/firestoreService.js?test=lgu-report-query', import.meta.url)
const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (context.parentURL === service.href) {
      if (specifier === 'firebase/firestore') return { url: firestore, shortCircuit: true }
      if (specifier === './firebase.js') return { url: asModule('export const db = null, isFirebaseEnabled = true'), shortCircuit: true }
    }
    return nextResolve(specifier, context)
  },
})
const { listMarketRecords, subscribeMarketRecords } = await import(service.href)
hooks.deregister()
const { queries } = await import(firestore)

const lgu = { role: 'market_admin', marketId: 'pasig' }
const bfar = { role: 'bfar_admin' }
const forwardedStatuses = [
  'closed', 'escalated to lgu', 'escalated-to-lgu', 'escalated_to_lgu',
  'forwarded to lgu', 'forwarded-lgu', 'forwarded_to_lgu', 'resolved',
  'under lgu action', 'under-lgu-action', 'under_lgu_action', 'validated',
]

async function constraintsFor(collectionName, user) {
  queries.length = 0
  subscribeMarketRecords(collectionName, user, () => {})
  await listMarketRecords(collectionName, user)
  assert.equal(queries.length, 2)
  assert.deepEqual(queries[0], queries[1])
  assert.equal(queries[0].collection, collectionName)
  return queries[0].constraints
}

test('the LGU requests only reports that BFAR has forwarded', async () => {
  const constraints = await constraintsFor('reports', lgu)
  assert.equal(constraints.length, 1)
  const [field, operator, statuses] = constraints[0]
  assert.deepEqual([field, operator], ['status', 'in'])
  assert.deepEqual([...statuses].sort(), forwardedStatuses)
})

test('BFAR still requests every report', async () => {
  assert.deepEqual(await constraintsFor('reports', bfar), [])
})

test('other LGU collections are still limited to the market', async () => {
  assert.deepEqual(await constraintsFor('vendors', lgu), [['marketId', '==', 'pasig']])
  assert.deepEqual(await constraintsFor('vendors', bfar), [])
})
