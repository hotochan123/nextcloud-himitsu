/**
 * Open and close state of an NcModal shown with `v-if="dialog === '<name>'"` and `v-model:show="dialogShown"`, or of a
 * SmallDialog (`:show="dialogShown" @cancel="hideDialog"`).
 *
 * NcModal of @nextcloud/vue 9 sets up its focus trap after its fade-in. Unmounting it with `v-if` during the
 * fade-in (a quick tap on "Abbrechen") makes that trap fail on an element that is gone ("fallbackFocus was
 * specified but was not a node"). So a dialog is first hidden through `show`, which cancels the fade-in, and only
 * unmounted once NcModal's own fade-out is over. NcModal's close button and Escape hide it the same way and then
 * emit `close`, which clears `dialog`.
 *
 * The keyboard focus goes back to the button that opened the dialog as soon as it hides, here and nowhere else (the
 * dialogs switch NcModal's own way off: `:set-return-focus="false"`). NcModal gives back only what its trap took after
 * the fade-in, and to the page itself in Safari, where a click does not focus a button. So `openDialog` takes the click.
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
			// a new one per opening (`:key`): a dialog opened again during its fade-out starts anew
			dialogKey: 0,
		}
	},
	watch: {
		// after the update: NcModal's focus trap has let go then
		dialogShown(shown) {
			if (!shown) {
				this.$nextTick(this.returnFocus)
			}
		},
	},
	beforeUnmount() {
		clearTimeout(this.dialogTimer)
	},
	methods: {
		openDialog(name, event) {
			clearTimeout(this.dialogTimer)
			this.dialogOpener = event?.currentTarget ?? document.activeElement
			this.dialog = name
			this.dialogKey++
			this.dialogShown = true
		},
		returnFocus() {
			if (this.dialogOpener?.isConnected) {
				this.dialogOpener.focus()
			}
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
