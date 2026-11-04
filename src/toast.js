// Zentrale Toast-Helfer. Nutzen die von Nextcloud-Core global bereitgestellte
// OCP.Toast-API (entspricht @nextcloud/dialogs), damit wir diese nicht separat
// bündeln müssen. Alle Aufrufe sind null-sicher.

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

// Zieht die Server-Fehlermeldung aus einem Axios-Fehler, sonst Fallback.
export function apiError(error, fallback) {
	return error?.response?.data?.error || fallback || t('himitsu', 'An error occurred.')
}
