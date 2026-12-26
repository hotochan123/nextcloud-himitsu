import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fileNameOf, readBlobError } from './csvDownload.js'

test('fileNameOf: the name of the server, else the fallback', () => {
	assert.equal(fileNameOf('attachment; filename="abstimmung-7.csv"', 'poll-7.csv'), 'abstimmung-7.csv')
	assert.equal(fileNameOf('attachment; filename=abstimmung-7.csv', 'poll-7.csv'), 'abstimmung-7.csv')
	assert.equal(fileNameOf(undefined, 'poll-7.csv'), 'poll-7.csv')
	assert.equal(fileNameOf('attachment', 'poll-7.csv'), 'poll-7.csv')
})

test('readBlobError: the reason of the server is readable, anything else gives none', async () => {
	const failed = (text) => ({ response: { status: 403, data: new Blob([text]) } })
	assert.deepEqual((await readBlobError(failed('{"error":"Kein Zugriff für dich"}'))).response, { status: 403, data: { error: 'Kein Zugriff für dich' } })
	assert.deepEqual((await readBlobError(failed('<html>'))).response, { status: 403, data: null })
	const offline = new Error('Network Error')
	assert.equal(await readBlobError(offline), offline)
})
