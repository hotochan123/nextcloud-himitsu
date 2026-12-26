import { test } from 'node:test'
import assert from 'node:assert/strict'
import { computed } from 'vue'
import { createAccess } from './access.js'

// Stubbed axios: runs an error through the registered handler as axios does.
function watched() {
	const access = createAccess()
	let handler
	access.watchAnswers({ interceptors: { response: { use: (ok, failed) => { handler = failed } } } })
	const fail = (error) => assert.rejects(handler(error), (passed) => passed === error)
	return { access, fail }
}
const answer = (status, headers = {}) => ({ response: { status, headers, data: {} } })
const refusal = () => answer(403, { 'x-himitsu-access': 'none' })

test('the marked 403 takes the page away, and the caller still gets its error', async () => {
	const { access, fail } = watched()
	const gone = computed(() => access.pageGone)
	assert.equal(gone.value, false)
	await fail(refusal())
	assert.deepEqual([access.lost, gone.value], [true, true])
})

test('every other failure leaves the app as it is', async () => {
	const { access, fail } = watched()
	for (const error of [answer(403), { response: { status: 403 } }, answer(404), answer(500, { 'x-himitsu-access': 'none' }), new Error('offline')]) {
		await fail(error)
	}
	assert.deepEqual([access.lost, access.pageGone], [false, false])
})

test('an open dialog holds the page back until the last one is gone', async () => {
	const { access, fail } = watched()
	access.windowOpened()
	access.windowOpened()
	await fail(refusal())
	assert.deepEqual([access.lost, access.pageGone], [true, false])
	access.windowClosed()
	assert.equal(access.pageGone, false)
	access.windowClosed()
	assert.equal(access.pageGone, true)
})
