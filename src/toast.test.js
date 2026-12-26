import { test, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { apiError, failureOf, showError, showSuccess } from './toast.js'
import { useEnglish, useGerman } from './testL10n.js'

afterEach(() => {
	delete globalThis.window
})

test('apiError: takes the server message', () => {
	assert.equal(apiError({ response: { data: { error: 'Nicht erlaubt' } } }), 'Nicht erlaubt')
})

test('apiError: default fallback without a response', () => {
	assert.equal(apiError(new Error('Network Error')), 'An error occurred.')
	assert.equal(apiError(undefined), 'An error occurred.')
	assert.equal(apiError({ response: { data: '' } }), 'An error occurred.')
	useGerman()
	assert.equal(apiError(undefined), 'Es ist ein Fehler aufgetreten.')
	useEnglish()
})

test('apiError: own fallback', () => {
	assert.equal(apiError({ response: { status: 500 } }, 'Konnte nicht laden.'), 'Konnte nicht laden.')
})

test('failureOf: the reason of the server, or none', () => {
	assert.deepEqual(failureOf({ response: { data: { error: 'Zu viele Anfragen' } } }), { reason: 'Zu viele Anfragen' })
	assert.deepEqual(failureOf(new Error('Network Error')), { reason: '' })
	assert.deepEqual(failureOf(undefined), { reason: '' })
})

test('showSuccess and showError use OCP.Toast when it is there', () => {
	const seen = []
	globalThis.window = { OCP: { Toast: { success: (m) => seen.push(['success', m]), error: (m) => seen.push(['error', m]) } } }
	showSuccess('Gespeichert')
	showError('Fehler')
	assert.deepEqual(seen, [['success', 'Gespeichert'], ['error', 'Fehler']])
})

test('without OCP.Toast: success is dropped, error goes to the console', (t) => {
	const logged = t.mock.method(console, 'error', () => {})
	assert.doesNotThrow(() => showSuccess('x'))
	globalThis.window = {}
	assert.doesNotThrow(() => showError('Fehler'))
	assert.deepEqual(logged.mock.calls.map(c => c.arguments), [['[himitsu]', 'Fehler']])
})
