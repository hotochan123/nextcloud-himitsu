/**
 * Open and close state of an NcModal shown with `v-if="dialog === '<name>'"` and `v-model:show="dialogShown"`.
 *
 * NcModal of @nextcloud/vue 9 sets up its focus trap after its fade-in. Unmounting it with `v-if` during the
 * fade-in (a quick tap on "Abbrechen") makes that trap fail on an element that is gone ("fallbackFocus was
 * specified but was not a node"). So a dialog is first hidden through `show`, which cancels the fade-in, and only
 * unmounted once NcModal's own fade-out is over. NcModal's close button and Escape hide it the same way and then
 * emit `close`, which clears `dialog`.
 */

/** NcModal's fade-out in ms (its close() emits `close` after the same time). */
export const MODAL_LEAVE_MS = 300

export const dialogMixin = {
	data() {
		return {
			// name of the mounted dialog, or null
			dialog: null,
			// whether the mounted dialog is shown (false while it fades out)
			dialogShown: false,
		}
	},
	beforeUnmount() {
		clearTimeout(this.dialogTimer)
	},
	methods: {
		openDialog(name) {
			clearTimeout(this.dialogTimer)
			this.dialog = name
			this.dialogShown = true
		},
		hideDialog() {
			this.dialogShown = false
			clearTimeout(this.dialogTimer)
			this.dialogTimer = setTimeout(() => {
				if (!this.dialogShown) {
					this.dialog = null
				}
			}, MODAL_LEAVE_MS)
		},
		// NcModal's own close (button, Escape): it already faded out
		onDialogClose() {
			if (!this.dialogShown) {
				this.dialog = null
			}
		},
	},
}
