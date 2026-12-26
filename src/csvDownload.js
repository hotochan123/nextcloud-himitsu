// Saves a CSV that was fetched in the background, so that a failed export never replaces the app by an error page.

/** The file name the server gave its answer (Content-Disposition), else the fallback. */
export function fileNameOf(disposition, fallback) {
	return /filename="?([^";]+)/.exec(disposition || '')?.[1] || fallback
}

/** The error of a request made with responseType 'blob', with its JSON answer readable for apiError(). */
export async function readBlobError(error) {
	const body = error?.response?.data
	if (typeof body?.text === 'function') {
		try {
			error.response.data = JSON.parse(await body.text())
		} catch {
			// no JSON (a proxy's error page, say): the caller's own sentence stands
			error.response.data = null
		}
	}
	return error
}

/** Lets the browser save a blob under that name. */
export function saveBlob(blob, name) {
	const url = URL.createObjectURL(blob)
	const link = document.createElement('a')
	link.href = url
	link.download = name
	document.body.appendChild(link)
	link.click()
	link.remove()
	// not at once: Safari still reads it after the click
	setTimeout(() => URL.revokeObjectURL(url), 60000)
}
