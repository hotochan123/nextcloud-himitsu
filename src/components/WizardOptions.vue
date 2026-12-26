<template>
	<div ref="list" class="sv-opts">
		<template v-for="(opt, i) in draft.options" :key="i">
			<div class="sv-opt-row"
				:class="{ 'sv-opt-row--dragging': dragIndex === i }" @dragover.prevent="onDragOver(i)">
				<button v-if="draft.options.length > 1" type="button" class="sv-iconbtn sv-opt-drag" draggable="true"
					:aria-label="t('himitsu', 'Move option {number}', { number: i + 1 })"
					:title="t('himitsu', 'Drag, or sort with the arrow keys ↑ / ↓')"
					@dragstart="onDragStart(i, $event)" @dragend="onDragEnd"
					@keydown.up.prevent="moveOption(i, -1)" @keydown.down.prevent="moveOption(i, 1)">
					<SvIcon name="drag" />
				</button>
				<label :for="`sv-opt-${i}`" class="sv-sr-only">{{ t('himitsu', 'Option {number}', { number: i + 1 }) }}</label>
				<input :id="`sv-opt-${i}`" class="sv-input" :value="opt"
					:placeholder="t('himitsu', 'Option {number}', { number: i + 1 })"
					:aria-invalid="hints[i] !== ''" :aria-describedby="hints[i] ? `sv-opt-${i}-hint` : null" @input="draft.options[i] = $event.target.value">
				<button v-if="draft.options.length > minOptions" type="button" class="sv-iconbtn"
					:aria-label="t('himitsu', 'Remove option {number}', { number: i + 1 })" @click="removeOption(i, $event)">
					<SvIcon name="trash" />
				</button>
			</div>
			<p v-if="hints[i]" :id="`sv-opt-${i}-hint`" class="sv-hint sv-hint--warn sv-opt-hint"
				:class="{ 'sv-opt-hint--inset': draft.options.length > 1 }">
				<SvIcon name="alert" /> {{ hints[i] }}
			</p>
		</template>
		<button type="button" class="sv-btn sv-btn--secondary sv-opts__add" @click="addOption">
			<SvIcon name="plus" /> {{ t('himitsu', 'Add option') }}
		</button>
		<p v-if="draft.options.length > 1" class="sv-hint sv-opts__help">
			<SvIcon name="drag" /> {{ t('himitsu', 'Change the order: drag the handle — or reach the handle with Tab and move it with ↑ / ↓.') }}
		</p>
	</div>

	<p v-if="ranked" class="sv-notice sv-notice--neutral sv-opts__rank-note">
		<SvIcon name="info" />
		<span><b>{{ t('himitsu', 'Handle for sorting') }}</b>{{ t('himitsu', 'The order here is only the starting view — eligible voters sort the options themselves when voting.') }}</span>
	</p>
</template>

<script>
import SvIcon from './SvIcon.vue'
import { t } from '../l10n.js'
import { minOptions } from '../pollRules.js'
import { modeOf } from '../wizardPreview.js'

/** Step 2 of the create wizard (CreatePoll.vue): the options, sorted by dragging or with the arrow keys. */
export default {
	name: 'WizardOptions',
	components: { SvIcon },
	props: {
		draft: { type: Object, required: true }, // wizardDraft.js; the rows write into it
		hints: { type: Array, required: true }, // what is wrong with each option: optionHints() in wizardHints.js
	},
	data() {
		return {
			dragIndex: null, // where the option dragged stands
		}
	},
	computed: {
		// How many options the chosen method needs (consent: one).
		minOptions() {
			return minOptions(this.draft.mode)
		},
		ranked() {
			return modeOf(this.draft.mode).kind === 'ranked'
		},
	},
	methods: {
		// Elements of the option rows in display order. Vue 3 does not guarantee the order of
		// ref arrays inside v-for, so they are read from the DOM.
		rowParts(selector) {
			return Array.from(this.$refs.list.querySelectorAll('.sv-opt-row' + (selector ? ' ' + selector : '')))
		},
		addOption() {
			this.draft.options.push('')
			this.$nextTick(() => {
				this.rowParts('input.sv-input').at(-1)?.focus()
			})
		},
		// The button pressed may be gone: the keyboard goes on in the option that moved up, or in the last one. A pointer
		// gets the row's handle instead: a text field would bring up the on-screen keyboard.
		removeOption(i, event) {
			if (this.draft.options.length <= this.minOptions) {
				return
			}
			this.draft.options.splice(i, 1)
			this.$nextTick(() => {
				const row = this.rowParts()[Math.min(i, this.draft.options.length - 1)]
				const next = row.querySelector(event.detail ? '.sv-opt-drag' : 'input.sv-input') ?? this.$refs.list.querySelector('.sv-opts__add')
				next.focus({ preventScroll: event.detail > 0 })
			})
		},
		reorder(from, to) {
			if (from === to || to < 0 || to >= this.draft.options.length) {
				return
			}
			const options = this.draft.options.slice()
			const [moved] = options.splice(from, 1)
			options.splice(to, 0, moved)
			this.draft.options = options
		},
		// By keyboard: ↑ / ↓ on the handle; the focus stays on the handle of the option moved.
		moveOption(i, dir) {
			const to = i + dir
			if (to < 0 || to >= this.draft.options.length) {
				return
			}
			this.reorder(i, to)
			this.$nextTick(() => {
				this.rowParts('.sv-opt-drag')[to]?.focus()
			})
		},
		// By pointer: a drag starts on the handle and shows the whole row.
		onDragStart(i, e) {
			this.dragIndex = i
			try {
				e.dataTransfer.effectAllowed = 'move'
				e.dataTransfer.setData('text/plain', '')
				const row = this.rowParts()[i]
				if (row) {
					e.dataTransfer.setDragImage(row, 20, 20)
				}
			} catch (x) {
				// not every browser has setDragImage/setData; sorting works without them
			}
		},
		onDragOver(i) {
			if (this.dragIndex === null || this.dragIndex === i) {
				return
			}
			this.reorder(this.dragIndex, i)
			this.dragIndex = i
		},
		onDragEnd() {
			this.dragIndex = null
		},
	},
}
</script>

<style scoped>
/* ---- Options ----------------------------------------------------------- */
.sv-opt-row {
	display: flex;
	gap: 8px;
	align-items: center;
	margin-bottom: 8px;
}
.sv-opt-row .sv-input {
	flex: 1;
}
.sv-opt-hint {
	margin: -4px 0 10px;
}
/* Below the text, not below the handle (44 px and the gap) */
.sv-opt-hint--inset {
	margin-inline-start: 52px;
}
.sv-opt-row--dragging {
	opacity: .55;
	outline: 2px dashed var(--sv-primary);
	outline-offset: 2px;
	border-radius: var(--sv-radius);
}
.sv-opt-drag {
	--sv-b-line-style: dashed;
	--sv-b-fg: var(--sv-muted);
	cursor: grab;
	touch-action: none;
}
.sv-opts__add {
	--sv-b-margin: 4px 0 0;
}
.sv-opts__help {
	display: flex;
	align-items: center;
	gap: 6px;
	margin-top: 10px;
}
.sv-opts__help svg {
	width: 14px;
	height: 14px;
	flex: none;
}
.sv-opts__rank-note {
	margin-top: 12px;
}
</style>
