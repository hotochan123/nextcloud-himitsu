import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createApi, API_BASE } from './apiClient.js'

// Stubbed axios: records every call and answers with a resolved or rejected promise.
function stubHttp(reject = null) {
	const calls = []
	const answer = (method) => (url, body) => {
		calls.push(body === undefined ? { method, url } : { method, url, body })
		return reject ? Promise.reject(reject) : Promise.resolve({ data: method + ' ' + url })
	}
	return { calls, http: { get: answer('get'), post: answer('post'), delete: answer('delete') } }
}
const url = (path) => '/index.php' + path

test('base path is the API 1.0 of the app', () => {
	assert.equal(API_BASE, '/apps/himitsu/api/1.0')
})

test('getSources: GET /sources', async () => {
	const { calls, http } = stubHttp()
	const res = await createApi(http, url).getSources()
	assert.deepEqual(calls, [{ method: 'get', url: '/index.php/apps/himitsu/api/1.0/sources' }])
	assert.equal(res.data, 'get /index.php/apps/himitsu/api/1.0/sources')
})

test('searchPeople: GET /sources/users with the search text', async () => {
	const { calls, http } = stubHttp()
	await createApi(http, url).searchPeople('dav')
	assert.deepEqual(calls, [{ method: 'get', url: '/index.php/apps/himitsu/api/1.0/sources/users', body: { params: { search: 'dav' } } }])
})

test('countVoters: POST /voters/count with the list', async () => {
	const { calls, http } = stubHttp()
	await createApi(http, url).countVoters([{ type: 'user', id: 'dave' }])
	assert.deepEqual(calls, [{ method: 'post', url: '/index.php/apps/himitsu/api/1.0/voters/count', body: { voters: [{ type: 'user', id: 'dave' }] } }])
})

test('listPolls: GET /polls', async () => {
	const { calls, http } = stubHttp()
	await createApi(http, url).listPolls()
	assert.deepEqual(calls, [{ method: 'get', url: '/index.php/apps/himitsu/api/1.0/polls' }])
})

test('createPoll: POST /polls with the form data as body', async () => {
	const { calls, http } = stubHttp()
	const data = { title: 'T', options: ['a', 'b'] }
	await createApi(http, url).createPoll(data)
	assert.deepEqual(calls, [{ method: 'post', url: '/index.php/apps/himitsu/api/1.0/polls', body: data }])
})

test('getPoll: GET /polls/<id>', async () => {
	const { calls, http } = stubHttp()
	await createApi(http, url).getPoll(7)
	assert.deepEqual(calls, [{ method: 'get', url: '/index.php/apps/himitsu/api/1.0/polls/7' }])
})

test('votesToLose: GET /polls/<id>/votes, given up after 5 s', async () => {
	const { calls, http } = stubHttp()
	await createApi(http, url).votesToLose(7)
	assert.deepEqual(calls, [{ method: 'get', url: '/index.php/apps/himitsu/api/1.0/polls/7/votes', body: { timeout: 5000 } }])
})

test('vote: POST /polls/<id>/vote with the payload wrapped', async () => {
	const { calls, http } = stubHttp()
	await createApi(http, url).vote(7, { optionId: 3 })
	assert.deepEqual(calls, [{ method: 'post', url: '/index.php/apps/himitsu/api/1.0/polls/7/vote', body: { payload: { optionId: 3 } } }])
})

test('results: GET /polls/<id>/results', async () => {
	const { calls, http } = stubHttp()
	await createApi(http, url).results(7)
	assert.deepEqual(calls, [{ method: 'get', url: '/index.php/apps/himitsu/api/1.0/polls/7/results' }])
})

test('resultsExportUrl: returns the URL and sends no request', () => {
	const { calls, http } = stubHttp()
	assert.equal(createApi(http, url).resultsExportUrl(7), '/index.php/apps/himitsu/api/1.0/polls/7/results/export')
	assert.deepEqual(calls, [])
})

test('exportResults: GET /polls/<id>/results/export as a blob', async () => {
	const { calls, http } = stubHttp()
	await createApi(http, url).exportResults(7)
	assert.deepEqual(calls, [{ method: 'get', url: '/index.php/apps/himitsu/api/1.0/polls/7/results/export', body: { responseType: 'blob' } }])
})

test('close: POST /polls/<id>/close without body', async () => {
	const { calls, http } = stubHttp()
	await createApi(http, url).close(7)
	assert.deepEqual(calls, [{ method: 'post', url: '/index.php/apps/himitsu/api/1.0/polls/7/close' }])
})

test('remove: DELETE /polls/<id>', async () => {
	const { calls, http } = stubHttp()
	await createApi(http, url).remove(7)
	assert.deepEqual(calls, [{ method: 'delete', url: '/index.php/apps/himitsu/api/1.0/polls/7' }])
})

test('an id with path characters stays inside its segment', async () => {
	const { calls, http } = stubHttp()
	const api = createApi(http, url)
	await api.getPoll('../admin')
	assert.equal(calls[0].url, '/index.php/apps/himitsu/api/1.0/polls/..%2Fadmin')
	assert.equal(api.resultsExportUrl('1?x=2'), '/index.php/apps/himitsu/api/1.0/polls/1%3Fx%3D2/results/export')
})

test('a failed request reaches the caller unchanged', async () => {
	const error = Object.assign(new Error('Request failed'), { response: { status: 429, data: { error: 'Zu viele Anfragen' } } })
	const { http } = stubHttp(error)
	const api = createApi(http, url)
	for (const call of [() => api.getSources(), () => api.listPolls(), () => api.createPoll({}), () => api.getPoll(1), () => api.vote(1, {}), () => api.results(1), () => api.close(1), () => api.remove(1)]) {
		await assert.rejects(call(), (e) => e === error)
	}
})
