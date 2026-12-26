// Messages to the user. They use the OCP.Toast API that Nextcloud's core provides globally (the same as
// @nextcloud/dialogs), so it need not be bundled here. Every call is safe without it.

import { t } from './l10n.js'

function toastApi() {
	return (typeof window !== 'undefined' && window.OCP && window.OCP.Toast) || null
}

export function showSuccess(message) {
	const toast = toastApi()
	if (toast) {
		toast.success(message)
	}
}

export function showError(message) {
	const toast = toastApi()
	if (toast) {
		toast.error(message)
	} else {
		// eslint-disable-next-line no-console
		console.error('[himitsu]', message)
	}
}

// The server's message from an axios error, else the fallback.
export function apiError(error, fallback) {
	return error?.response?.data?.error || fallback || t('himitsu', 'An error occurred.')
}

/** What a page keeps of a failed request while it says so: the server's reason, '' without one. */
export function failureOf(error) {
	return { reason: apiError(error, ' ').trim() }
}
