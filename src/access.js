// SPDX-FileCopyrightText: 2026 hotochan123
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Whether the admin has taken the access to Himitsu away while the app is open. The server marks that one refusal with a
// header (denyIfNoAccess() in PollApiController.php), so that no other 403 is taken for it. App.vue then shows the page
// "No access" in place of everything. It stays until the page is loaded again.
import { reactive } from 'vue'

export function createAccess() {
	const state = reactive({
		lost: false,
		// dialogs on the screen: the wizard keeps its texts until it is closed, and an NcModal must fade out (dialog.js)
		windows: 0,
	})
	return {
		get lost() { return state.lost },
		get pageGone() { return state.lost && state.windows === 0 },
		windowOpened() { state.windows++ },
		windowClosed() { state.windows-- },
		/** Sees every failed answer of the API before the caller does, and passes it on. */
		watchAnswers(http) {
			http.interceptors.response.use(undefined, (error) => {
				if (error?.response?.status === 403 && error.response.headers?.['x-himitsu-access'] === 'none') {
					state.lost = true
				}
				return Promise.reject(error)
			})
		},
	}
}

export default createAccess()

/** Mixin of a dialog: "No access" waits until it is gone. */
export const holdsPage = (access) => ({
	mounted() { access.windowOpened() },
	beforeUnmount() { access.windowClosed() },
})
