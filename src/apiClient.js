// Client of the Himitsu REST API, independent of the transport so it can be tested
// without a browser: http is an axios-like object, url turns an app path into a URL.

export const API_BASE = '/apps/himitsu/api/1.0'

export function createApi(http, url) {
	const base = (path) => url(API_BASE + path)
	const poll = (id) => '/polls/' + encodeURIComponent(id)
	return {
		getSources: () => http.get(base('/sources')),
		listPolls: () => http.get(base('/polls')),
		createPoll: (data) => http.post(base('/polls'), data),
		getPoll: (id) => http.get(base(poll(id))),
		vote: (id, payload) => http.post(base(poll(id) + '/vote'), { payload }),
		results: (id) => http.get(base(poll(id) + '/results')),
		resultsExportUrl: (id) => base(poll(id) + '/results/export'),
		close: (id) => http.post(base(poll(id) + '/close')),
		remove: (id) => http.delete(base(poll(id))),
	}
}
