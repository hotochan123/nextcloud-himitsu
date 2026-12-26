import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createAdminApi } from './adminApiClient.js'

const ADMIN = '/index.php/apps/himitsu/api/1.0/admin'

/** The client on a stubbed axios, and the calls it made. */
function client() {
	const calls = []
	const answer = (method) => async (...args) => {
		calls.push([method, ...args])
		return { data: method }
	}
	const http = {
		get: answer('get'),
		post: answer('post'),
		delete: answer('delete'),
		get interceptors() { throw new Error('the admin page must not watch the answers for a lost access') },
	}
	return { calls, api: createAdminApi(http, (path) => '/index.php' + path) }
}

test('getSettings: GET /admin/settings, the answer is passed on', async () => {
	const { calls, api } = client()
	assert.deepEqual(await api.getSettings(), { data: 'get' })
	assert.deepEqual(calls, [['get', ADMIN + '/settings']])
})

test('saveSettings: POST /admin/settings with the switch and the ids', async () => {
	const { calls, api } = client()
	await api.saveSettings({ restricted: true, groups: ['staff'], users: ['dave'] })
	assert.deepEqual(calls, [['post', ADMIN + '/settings', { restricted: true, groups: ['staff'], users: ['dave'] }]])
})

test('searchUsers: GET /admin/users with the search text', async () => {
	const { calls, api } = client()
	await api.searchUsers('dä v')
	assert.deepEqual(calls, [['get', ADMIN + '/users', { params: { search: 'dä v' } }]])
})

test('listOrphans and removeOrphan: GET /admin/polls, DELETE /admin/polls/<id>', async () => {
	const { calls, api } = client()
	await api.listOrphans()
	await api.removeOrphan(7)
	assert.deepEqual(calls, [['get', ADMIN + '/polls'], ['delete', ADMIN + '/polls/7']])
})
