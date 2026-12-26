// Client of the Himitsu REST API, independent of the transport so it can be tested
// without a browser: http is an axios-like object, url turns an app path into a URL.

export const API_BASE = '/apps/himitsu/api/1.0'

export function createApi(http, url) {
	const base = (path) => url(API_BASE + path)
	const poll = (id) => '/polls/' + encodeURIComponent(id)
	return {
		getSources: () => http.get(base('/sources')),
		searchPeople: (search) => http.get(base('/sources/users'), { params: { search } }),
		countVoters: (voters) => http.post(base('/voters/count'), { voters }),
		listPolls: () => http.get(base('/polls')),
		createPoll: (data) => http.post(base('/polls'), data),
		getPoll: (id) => http.get(base(poll(id))),
		vote: (id, payload) => http.post(base(poll(id) + '/vote'), { payload }),
		results: (id) => http.get(base(poll(id) + '/results')),
		resultsExportUrl: (id) => base(poll(id) + '/results/export'),
		// as a blob: the bytes stay the server's (BOM, umlauts); an error answer is a blob then too (csvDownload.js)
		exportResults: (id) => http.get(base(poll(id) + '/results/export'), { responseType: 'blob' }),
		close: (id) => http.post(base(poll(id) + '/close')),
		// how many votes deleting the open poll destroys; the delete dialog waits for it, but not long
		votesToLose: (id) => http.get(base(poll(id) + '/votes'), { timeout: 5000 }),
		remove: (id) => http.delete(base(poll(id))),
	}
}
