// SPDX-FileCopyrightText: 2026 hotochan123
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Client of the administration's part of the REST API, independent of the transport like apiClient.js.
import { API_BASE } from './apiClient.js'

export function createAdminApi(http, url) {
	const base = (path) => url(API_BASE + '/admin' + path)
	return {
		getSettings: () => http.get(base('/settings')),
		// groups and users: lists of ids
		saveSettings: ({ restricted, groups, users }) => http.post(base('/settings'), { restricted, groups, users }),
		searchUsers: (search) => http.get(base('/users'), { params: { search } }),
		// the polls whose creator no longer exists
		listOrphans: () => http.get(base('/polls')),
		removeOrphan: (id) => http.delete(base('/polls/' + encodeURIComponent(id))),
	}
}
