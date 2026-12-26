<!--
	A small question in the middle of the window (close, delete, discard): the box of the confirm dialog of a vote
	(.sv-dialog in designsystem.css) in an NcModal. The body stands in the default slot, the buttons in #actions, the
	harmless one first: it gets the keyboard focus, also back after an action that failed. Used with dialogMixin (dialog.js),
	which gives the focus back when the dialog hides.
-->
<template>
	<!-- no-close: NcModal has no close button and hears no Escape then; both are here -->
	<NcModal :show="show"
		no-close
		class="sv-small-dialog"
		size="small"
		:label-id="labelId"
		:set-return-focus="false">
		<div ref="box" class="sv-dialog" tabindex="-1" v-bind="$attrs" @focusin.once="scrollStop">
			<div class="sv-dialog__head">
				<h3 :id="labelId" class="sv-dialog__title">{{ title }}</h3>
			</div>
			<div ref="scroll" class="sv-dialog__scroll">
				<div class="sv-dialog__body">
					<slot />
				</div>
			</div>
			<div ref="actions" class="sv-dialog__actions" :class="{ 'sv-dialog__actions--stack': stack }">
				<slot name="actions" />
			</div>
			<!-- last, so NcModal's focus trap starts on the first of the actions -->
			<button type="button" class="sv-iconbtn sv-iconbtn--plain sv-dialog__close" :aria-label="t('himitsu', 'Close')"
				:title="t('himitsu', 'Close')" @click="$emit('cancel')">
				<SvIcon name="close" />
			</button>
		</div>
	</NcModal>
</template>

<script>
import NcModal from '@nextcloud/vue/components/NcModal'
import SvIcon from './SvIcon.vue'
import access, { holdsPage } from '../access.js'
import { t } from '../l10n.js'

export default {
	name: 'SmallDialog',
	components: { NcModal, SvIcon },
	mixins: [holdsPage(access)],
	inheritAttrs: false,
	props: {
		show: { type: Boolean, required: true },
		labelId: { type: String, required: true },
		title: { type: String, required: true },
		// labels too long to stand side by side
		stack: { type: Boolean, default: false },
		// the action runs and its buttons are locked
		busy: { type: Boolean, default: false },
	},
	// the close button or Escape
	emits: ['cancel'],
	watch: {
		// A locked button loses the keyboard focus to the page behind: the box holds it meanwhile.
		busy(on) {
			if (on) {
				this.$refs.box?.focus({ preventScroll: true })
				return
			}
			this.$nextTick(() => {
				if (this.show && this.$refs.box === document.activeElement) {
					this.$refs.actions.querySelector('button')?.focus()
				}
			})
		},
	},
	mounted() {
		// capture: before the wizard below this dialog, and from the first moment on, while the focus is still outside
		document.addEventListener('keydown', this.onKeydown, true)
		this.mountedAt = performance.now()
	},
	beforeUnmount() {
		document.removeEventListener('keydown', this.onKeydown, true)
	},
	methods: {
		t,
		onKeydown(event) {
			// NcModal hears Escape on the window, before this: the key press that opened the question must not close it (<=: browsers round both)
			if (event.key !== 'Escape' || !this.show || event.timeStamp <= this.mountedAt) {
				return
			}
			event.preventDefault()
			event.stopPropagation()
			this.$emit('cancel')
		},
		// A text that scrolls is a stop of the Tab key, so the arrow keys can scroll it. Set only once the focus is in the
		// dialog, or it would start there.
		scrollStop() {
			const area = this.$refs.scroll
			if (area.scrollHeight > area.clientHeight) {
				area.tabIndex = 0
			}
		},
	},
}
</script>

<style scoped>
/* The box holds the focus only while its action runs: no frame around it. */
.sv-dialog:focus {
	outline: none;
}
</style>
