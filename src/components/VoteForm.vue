<template>
	<div class="vote-form" :lang="lang">
		<!-- Simple, absolute and two-thirds majority: pick one option -->
		<div v-if="['simple_majority', 'absolute_majority', 'two_thirds_majority'].includes(mode)" class="sv-options">
			<label v-for="opt in options" :key="opt.id" class="sv-opt">
				<input v-model="singleChoice" type="radio" :value="opt.id">
				<span class="sv-lbl">{{ opt.text }}</span>
			</label>
		</div>

		<!-- Multiple choice, with or without a limit -->
		<div v-else-if="mode === 'multiple_choice'" class="sv-options">
			<div class="sv-notice sv-notice--info sv-mode-note">
				<SvIcon name="info" extra-class="sv-ico" />
				<div>
					<b>{{ t('himitsu', 'Multiple choice') }}</b>
					<template v-if="hasSelectionLimit">
						{{ t('himitsu', 'You can pick up to {max} options ·', { max: effectiveMax }) }}
						<span class="sv-num">{{ t('himitsu', '{picked} / {max} picked', { picked: multiChoice.length, max: effectiveMax }) }}</span>
					</template>
					<template v-else>{{ t('himitsu', 'Pick one or more options.') }}</template>
				</div>
			</div>

			<label v-for="opt in options" :key="opt.id" class="sv-opt"
				:class="{ 'is-disabled': isOptionDisabled(opt.id) }">
				<input v-model="multiChoice" type="checkbox" :value="opt.id" :disabled="isOptionDisabled(opt.id)"
					:aria-describedby="isOptionDisabled(opt.id) ? 'sv-limit-note' : null"
					@change="onPick" @focus="onPickFocus">
				<span class="sv-lbl">{{ opt.text }}</span>
			</label>

			<!-- stays at the lower edge of the view while the list is longer than it: the reason stands where one picks -->
			<div v-if="hasSelectionLimit && multiChoice.length >= effectiveMax" id="sv-limit-note" ref="limitNote" class="sv-notice sv-notice--neutral sv-limit-note">
				<SvIcon name="info" extra-class="sv-ico" />
				<div><b>{{ t('himitsu', 'Selection limit reached') }}</b>{{ t('himitsu', 'Remove a choice to pick another option.') }}</div>
			</div>
		</div>

		<!-- Resistance poll: a slider from 0 to 10 per option -->
		<div v-else-if="mode === 'resistance'" class="sv-options">
			<div class="sv-notice sv-notice--info sv-mode-note">
				<SvIcon name="info" extra-class="sv-ico" />
				<div>
					<b>{{ t('himitsu', 'How the resistance poll works') }}</b>{{ t('himitsu', 'Give each option a resistance from 0 (no resistance) to 10 (veto).') }}
					<span class="sv-limit-rule">{{ resistanceRule(maxResistance) }}</span>
				</div>
			</div>

			<div v-for="opt in options" :key="opt.id" ref="answers" class="sv-slider-opt"
				:class="{ 'is-shown': shownId === opt.id }">
				<div class="sv-so-top">
					<label :for="'sv-res-' + opt.id" class="sv-so-name">{{ opt.text }}</label>
					<span class="sv-so-val">{{ resistance[opt.id] ?? '–' }} / 10</span>
				</div>
				<input :id="'sv-res-' + opt.id" type="range" min="0" max="10" :value="resistance[opt.id] ?? 0"
					class="sv-range" :class="{ 'is-open': resistance[opt.id] === null }"
					:aria-describedby="'sv-res-leg-' + opt.id"
					:aria-valuetext="resistance[opt.id] === null ? t('himitsu', 'No value yet') : null"
					@input="onSliderInput(opt.id, $event.target)" @pointerdown="onSliderDown(opt.id, $event)"
					@click="onSliderClick(opt.id, $event)" @keyup="onSliderKey(opt.id, $event)"
					@blur="shownId = null">
				<div class="sv-ticks"><span>0</span><span>5</span><span>10</span></div>
				<div class="sv-so-foot">
					<p :id="'sv-res-leg-' + opt.id" class="sv-legend">{{ t('himitsu', '0 = no resistance · 10 = veto') }}</p>
					<!-- keeps its place once answered, so nothing below moves -->
					<p class="sv-hint sv-open-hint" :class="{ 'is-answered': resistance[opt.id] !== null }">
						<SvIcon name="info" /> {{ t('himitsu', 'No value yet') }}
					</p>
				</div>
			</div>
		</div>

		<!-- Consent: yes, reservation or objection per option -->
		<div v-else-if="mode === 'consent'" class="sv-options">
			<div class="sv-notice sv-notice--info sv-mode-note">
				<SvIcon name="block" extra-class="sv-ico" />
				<div><b>{{ t('himitsu', 'One objection blocks') }}</b>{{ t('himitsu', 'Choose for each option: agree, concerns or objection.') }}</div>
			</div>

			<fieldset v-for="opt in options" :key="opt.id" ref="answers" class="sv-consent-field">
				<legend>{{ opt.text }}</legend>
				<div class="sv-seg" role="group" :aria-label="t('himitsu', 'Consent to “{option}”', { option: opt.text })">
					<button v-for="answer in CONSENT_ANSWERS" :key="answer.value" type="button" :class="'sv-k-' + answer.tone"
						:aria-pressed="consent[opt.id] === answer.value" @click="setConsent(opt.id, answer.value)">
						<SvIcon :name="answer.icon" /> {{ answer.label }}
					</button>
				</div>
				<p class="sv-hint sv-open-hint" :class="{ 'is-answered': consent[opt.id] !== null }">
					<SvIcon name="info" /> {{ t('himitsu', 'Please make a choice — there is no default.') }}
				</p>
			</fieldset>
		</div>

		<!-- Ranked choice: sorted with buttons -->
		<div v-else-if="mode === 'ranked_choice'" class="sv-options sv-ranking">
			<div class="sv-notice sv-notice--info sv-mode-note">
				<SvIcon name="info" extra-class="sv-ico" />
				<div><b>{{ t('himitsu', 'Sort by preference') }}</b>{{ t('himitsu', 'Place 1 is your first choice. Use the arrows.') }}</div>
			</div>

			<div v-for="(id, index) in ranking" :key="id" class="sv-opt">
				<span class="sv-chip sv-chip--accent sv-rank-badge">{{ index + 1 }}</span>
				<span class="sv-lbl">{{ optionText(id) }}</span>
				<button type="button" class="sv-iconbtn" :disabled="index === 0"
					:aria-label="t('himitsu', 'Move “{option}” up', { option: optionText(id) })" :title="t('himitsu', 'up')" @click="move(index, -1, $event)">
					<SvIcon name="up" />
				</button>
				<button type="button" class="sv-iconbtn" :disabled="index === ranking.length - 1"
					:aria-label="t('himitsu', 'Move “{option}” down', { option: optionText(id) })" :title="t('himitsu', 'down')" @click="move(index, 1, $event)">
					<SvIcon name="down" />
				</button>
			</div>
		</div>

		<!-- What is still missing, right above the locked button; the same height once all is answered -->
		<div v-if="needsAnswers" class="sv-notice sv-notice--neutral sv-missing"
			:class="{ 'sv-missing--order': mode === 'ranked_choice', 'is-done': canSubmit }">
			<SvIcon :name="canSubmit ? 'check-circle' : 'info'" extra-class="sv-ico" />
			<div id="sv-missing-text" class="sv-missing__text" role="status">
				{{ missingText }}
			</div>
			<!-- ranked choice: the longer of its two texts holds the height, so nothing below moves -->
			<div v-if="mode === 'ranked_choice'" class="sv-missing__room" aria-hidden="true">
				{{ t('himitsu', 'Still open: sort or confirm.') }}
			</div>
			<!-- invisible, not gone, once all is answered: the button below must not move -->
			<button v-if="mode === 'ranked_choice'" type="button" class="sv-btn sv-btn--secondary" :class="{ 'is-answered': canSubmit }"
				@click="confirmOrder">
				{{ t('himitsu', 'This order is fine') }}
			</button>
			<button v-else type="button" class="sv-btn sv-btn--secondary" :class="{ 'is-answered': !openIds.length }"
				:aria-label="t('himitsu', 'Show the next option without an answer')" @click="showOpen">
				{{ t('himitsu', 'Show') }}
			</button>
		</div>

		<button ref="submitBtn" type="button" class="sv-btn sv-btn--primary sv-submit" :disabled="!canSubmit || submitting"
			:aria-describedby="needsAnswers ? 'sv-missing-text' : null"
			@click="openConfirm">
			<SvIcon name="lock" /> {{ t('himitsu', 'Cast binding vote') }}
		</button>

		<!-- The question before a vote is cast: an overlay of its own, as SmallDialog.vue looks and sounds different (it fades, dims Nextcloud's header, is read out whole) -->
		<div v-if="showConfirm" class="sv-backdrop" role="dialog" aria-modal="true"
			aria-labelledby="sv-confirm-title" @click.self="closeConfirm">
			<div ref="dialog" class="sv-dialog" tabindex="-1">
				<div class="sv-dialog__head">
					<h3 id="sv-confirm-title" class="sv-dialog__title">
						<SvIcon name="lock" /> {{ t('himitsu', 'Cast binding vote') }}
					</h3>
					<button type="button" class="sv-iconbtn sv-iconbtn--plain sv-dialog__close" :aria-label="t('himitsu', 'Close')"
						:title="t('himitsu', 'Close')" @click="closeConfirm">
						<SvIcon name="close" />
					</button>
				</div>
				<!-- Hint and summary scroll inside; title and buttons stay in view (the box never outgrows the window) -->
				<div ref="dialogScroll" class="sv-dialog__scroll">
					<div class="sv-dialog__body">
						{{ t('himitsu', 'Your vote is stored pseudonymously (a token instead of a name) and cannot be changed afterwards.') }}
					</div>
					<dl v-if="summaryRows.length" class="sv-dialog__summary">
						<dt>{{ t('himitsu', 'Your choice') }}</dt>
						<dd v-for="row in summaryRows" :key="row.key">
							{{ row.label }} — <span :class="{ 'sv-num': row.num }">{{ row.text }}</span>
						</dd>
					</dl>
				</div>
				<div class="sv-dialog__actions">
					<button ref="cancelBtn" type="button" class="sv-btn sv-btn--secondary" :disabled="submitting"
						@click="closeConfirm">
						{{ t('himitsu', 'Cancel') }}
					</button>
					<button type="button" class="sv-btn sv-btn--primary" :disabled="submitting" @click="submit">
						<SvIcon name="lock" /> {{ submitting ? t('himitsu', 'Saving …') : t('himitsu', 'Cast binding vote') }}
					</button>
				</div>
			</div>
		</div>
	</div>
</template>

<script>
import SvIcon from './SvIcon.vue'
import { CONSENT_ANSWERS, ballotStarted, effectiveMax, hasSelectionLimit, openOptions, canSubmitVote, buildVotePayload, resistanceRule } from '../pollRules.js'
import { createSliderGestures, valueAt } from '../sliderGesture.js'
import { clearOfBar, whenKeyboardFocused } from '../keyboardFocus.js'
import { languageTag, n, t } from '../l10n.js'

export default {
	name: 'VoteForm',
	components: { SvIcon },
	emits: ['submit'],
	props: {
		mode: { type: String, required: true },
		options: { type: Array, required: true },
		// Multiple choice: how many options may be picked (0 = no limit)
		maxSelections: { type: Number, default: 0 },
		// Resistance poll: the highest average (0–10) with which an option can win
		maxResistance: { type: Number, default: 10 },
		// true while the page sends the vote
		submitting: { type: Boolean, default: false },
	},
	data() {
		const resistance = {}
		const consent = {}
		// null = not answered: the ballot never answers for the voter
		this.options.forEach(o => { resistance[o.id] = null; consent[o.id] = null })
		return {
			CONSENT_ANSWERS,
			singleChoice: null,
			multiChoice: [],
			resistance,
			consent,
			ranking: this.options.map(o => o.id),
			// the voter moved an option or confirmed the order the ballot started with
			rankingDecided: false,
			showConfirm: false,
			// resistance: the option "Show" jumped to, framed until the focus moves on
			shownId: null,
			// the account language: the browser hyphenates option texts in it
			lang: languageTag(),
		}
	},
	created() {
		// which slider a finger is on, and whether it scrolls or means it (no need to be reactive)
		this.sliderGestures = createSliderGestures()
	},
	computed: {
		// The limit that counts: the one set, else all options.
		effectiveMax() {
			return effectiveMax(this.maxSelections, this.options.length)
		},
		// Whether there is a real limit, lower than the number of options.
		hasSelectionLimit() {
			return hasSelectionLimit(this.maxSelections, this.options.length)
		},
		canSubmit() {
			return canSubmitVote(this.mode, this, this.maxSelections, this.options.map(o => o.id))
		},
		// Modes with the note above the button: an answer per option, or a decision on the order
		needsAnswers() {
			return ['consent', 'resistance', 'ranked_choice'].includes(this.mode)
		},
		// read by PollDetail when the poll closes under this ballot
		started() {
			return ballotStarted(this.mode, this, this.options.map(o => o.id))
		},
		// What is still missing; with a single option (consent) there is nothing to count.
		missingText() {
			if (this.mode === 'ranked_choice') {
				return this.canSubmit ? t('himitsu', 'The order is chosen.') : t('himitsu', 'Still open: sort or confirm.')
			}
			const open = this.openIds.length
			if (this.options.length === 1) {
				return open ? t('himitsu', 'Your answer is still missing.') : t('himitsu', 'Your answer is chosen.')
			}
			return open
				? n('himitsu', '%n of {total} options has no answer yet.', '%n of {total} options have no answer yet.', open, { total: this.options.length })
				: t('himitsu', 'All options are answered.')
		},
		openIds() {
			return openOptions(this.mode, this, this.options.map(o => o.id))
		},
		// All answers, for the summary in the confirm dialog.
		summaryRows() {
			const rows = []
			switch (this.mode) {
			case 'simple_majority':
			case 'absolute_majority':
			case 'two_thirds_majority':
				if (this.singleChoice !== null) {
					rows.push({ key: 'choice', label: t('himitsu', 'Your vote'), text: this.optionText(this.singleChoice), num: false })
				}
				break
			case 'multiple_choice':
				this.multiChoice.forEach(id => {
					rows.push({ key: id, label: t('himitsu', 'Picked'), text: this.optionText(id), num: false })
				})
				break
			case 'resistance':
				this.options.forEach(o => {
					rows.push({ key: o.id, label: o.text, text: this.resistance[o.id] + ' / 10', num: true })
				})
				break
			case 'consent':
				this.options.forEach(o => {
					rows.push({ key: o.id, label: o.text, text: this.consentLabel(this.consent[o.id]), num: false })
				})
				break
			case 'ranked_choice':
				this.ranking.forEach((id, i) => {
					rows.push({ key: id, label: t('himitsu', 'Place {number}', { number: i + 1 }), text: this.optionText(id), num: false })
				})
				break
			}
			return rows
		},
	},
	watch: {
		// Both buttons are locked while the vote is saved, and a locked button loses the keyboard focus to the page
		// behind: the box holds it meanwhile. After a failed save it goes back to Cancel.
		submitting(saving) {
			if (!this.showConfirm) return
			if (saving) {
				this.$refs.dialog?.focus()
			} else {
				this.$nextTick(() => {
					if (document.activeElement === this.$refs.dialog) {
						this.$refs.cancelBtn?.focus()
					}
				})
			}
		},
		showConfirm(open) {
			if (open) {
				document.addEventListener('keydown', this.onKeydown)
				this.$nextTick(this.focusDialog)
			} else {
				document.removeEventListener('keydown', this.onKeydown)
			}
		},
	},
	beforeUnmount() {
		document.removeEventListener('keydown', this.onKeydown)
	},
	methods: {
		resistanceRule,
		optionText(id) {
			return this.options.find(o => o.id === id)?.text ?? ''
		},
		consentLabel(v) {
			return CONSENT_ANSWERS.find(answer => answer.value === v)?.label ?? v
		},
		// Resistance: scrolling with a finger on a slider must not change the vote (see sliderGesture.js).
		onSliderInput(id, el) {
			this.setResistance(id, el, this.sliderGestures.input(id, Number(el.value)))
		},
		// A pen may slip off the narrow slider and lift beside it, so the rest of the gesture is heard on the window.
		onSliderDown(id, down) {
			const el = down.target
			if (!this.sliderGestures.down(id, down, this.resistance[id])) return
			const steps = { pointermove: 'move', pointerup: 'up', pointercancel: 'cancel' }
			const follow = (event) => {
				if (event.pointerId !== down.pointerId) return
				if (event.type !== 'pointermove') {
					Object.keys(steps).forEach(type => window.removeEventListener(type, follow, true))
				}
				let value = this.sliderGestures[steps[event.type]](id, event, this.resistance[id])
				if (value === null && event.type === 'pointerup') {
					// a tap the slider reported no value for: at 0, where the thumb of an open slider lies unseen
					value = valueAt(event.clientX, el.getBoundingClientRect(), Number(el.max), getComputedStyle(el).direction === 'rtl')
				}
				this.setResistance(id, el, value)
			}
			Object.keys(steps).forEach(type => window.addEventListener(type, follow, true))
		},
		setResistance(id, el, value) {
			this.resistance[id] = value
			// the browser may have moved the thumb already although the value did not change
			const shown = value ?? 0
			if (Number(el.value) !== shown) {
				el.value = shown
			}
		},
		// A click or key that leaves an open slider at 0 is an answer too, but the browser reports no change for it.
		answerAsShown(id, el) {
			if (this.resistance[id] === null) {
				this.resistance[id] = Number(el.value)
			}
		},
		// A click on the proposal's text reaches the slider too (it is its label), but means no value.
		onSliderClick(id, event) {
			const box = event.target.getBoundingClientRect()
			if (event.clientX >= box.left && event.clientX <= box.right && event.clientY >= box.top && event.clientY <= box.bottom) {
				this.answerAsShown(id, event.target)
			}
		},
		onSliderKey(id, event) {
			// not with a modifier: Alt + arrow left goes back in the browser
			if (!event.altKey && !event.ctrlKey && !event.metaKey && /^(Arrow(Left|Right|Up|Down)|Home|End|Page(Up|Down))$/.test(event.key)) {
				this.answerAsShown(id, event.target)
			}
		},
		// Brings the first option without an answer into view and frames it until the focus moves on. The keyboard
		// focus goes to its slider, or to the field around the three consent buttons (a focused button would look
		// like a picked answer).
		showOpen() {
			const id = this.openIds[0]
			const el = this.$refs.answers[this.options.findIndex(o => o.id === id)]
			el.scrollIntoView({ block: 'center' })
			const slider = el.querySelector('input')
			if (!slider) {
				// only for this jump: a tap on the motion's text must not frame it
				el.tabIndex = -1
				el.addEventListener('blur', () => el.removeAttribute('tabindex'), { once: true })
			}
			(slider ?? el).focus({ preventScroll: true })
			if (slider) {
				this.shownId = id
			}
		},
		// value: 'yes', 'reservation' or 'objection'
		setConsent(id, value) {
			this.consent[id] = value
		},
		// Once the limit is reached, the options not picked are locked.
		isOptionDisabled(id) {
			if (this.mode !== 'multiple_choice') {
				return false
			}
			return this.multiChoice.length >= this.effectiveMax && !this.multiChoice.includes(id)
		},
		// The note on the limit has come with this pick: the row just picked must not lie under it.
		onPick(event) {
			const row = event.target.closest('.sv-opt')
			this.$nextTick(() => this.clearOfNote(row))
		},
		onPickFocus({ target }) {
			whenKeyboardFocused(target, () => this.clearOfNote(target.closest('.sv-opt')))
		},
		// Scrolls a row out from under the note on the limit.
		clearOfNote(row) {
			clearOfBar(row, this.$refs.limitNote, { covered: (box, over) => box.bottom > over.top, block: 'end', gap: 16 })
		},
		// Moves the option at place i up (-1) or down (1). Its row moves in the page, which can take the keyboard focus
		// away: it stays on the arrow just used, or on the row's other one when the option has reached the end.
		move(i, step, event) {
			const button = event.currentTarget
			this.ranking.splice(i + step, 0, this.ranking.splice(i, 1)[0])
			this.rankingDecided = true
			this.$nextTick(() => {
				const row = button.closest('.sv-opt')
				const next = button.disabled ? row.querySelector('.sv-iconbtn:not(:disabled)') : button
				next?.focus({ preventScroll: true })
				// the page scrolls only when the row would leave the view, and only as far as it needs
				row.scrollIntoView({ block: 'nearest' })
			})
		},
		// The order stays as it is. The button pressed is gone now: the keyboard goes on at "Cast binding vote".
		confirmOrder(event) {
			this.rankingDecided = true
			this.$nextTick(() => this.$refs.submitBtn?.focus({ preventScroll: event.detail > 0 }))
		},
		onKeydown(e) {
			if (!this.showConfirm) return
			if (e.key === 'Escape') {
				this.closeConfirm()
			} else if (e.key === 'Tab') {
				this.keepTabInside(e)
			}
		},
		// The keyboard focus starts on Cancel: a second Enter must not cast the vote. A summary that scrolls is a stop
		// of the Tab key too, so the arrow keys can scroll it.
		focusDialog() {
			const area = this.$refs.dialogScroll
			if (!area) return // closed again at once
			if (area.scrollHeight > area.clientHeight) {
				area.tabIndex = 0
			}
			this.$refs.cancelBtn.focus()
		},
		// Tab goes round inside the dialog; from outside of it (or from the box itself) it leads to an end of it. In
		// between the browser goes its own way: a summary that scrolls only since a zoom is a stop we do not know.
		keepTabInside(event) {
			const box = this.$refs.dialog
			const active = document.activeElement
			const outside = active === box || !box.contains(active)
			const stops = [...box.querySelectorAll('button:not(:disabled), [tabindex="0"]')]
			const end = event.shiftKey ? stops[0] : stops[stops.length - 1]
			if (outside || active === end) {
				event.preventDefault()
				stops[event.shiftKey ? stops.length - 1 : 0].focus()
			}
		},
		// Closes the dialog without voting (Cancel, the X, Escape, a click beside the box) and gives the keyboard
		// focus back to the button that opened it.
		closeConfirm() {
			this.showConfirm = false
			this.$nextTick(() => this.$refs.submitBtn?.focus())
		},
		// No question before the ballot is complete.
		openConfirm() {
			if (!this.canSubmit || this.submitting) return
			this.showConfirm = true
		},
		submit() {
			this.$emit('submit', buildVotePayload(this.mode, this))
		},
	},
}
</script>

<style scoped>
.sv-options {
	margin-bottom: 16px;
}
/* Some air around the notes on the method and on the limit. */
.sv-mode-note {
	margin-bottom: 12px;
}
.sv-limit-note {
	position: sticky;
	bottom: calc(8px + env(safe-area-inset-bottom, 0px));
	z-index: 1;
	margin-top: 10px;
	box-shadow: var(--sv-shadow);
}
/* "5 / 5 picked" stays in one piece. */
.sv-mode-note .sv-num {
	white-space: nowrap;
}
/* A row that moves must not take the page along (the browser's scroll anchoring). */
.sv-ranking {
	overflow-anchor: none;
}
/* The box holds the focus only while the vote is saved: no frame around it. */
.sv-dialog:focus {
	outline: none;
}
.sv-dialog__scroll:focus-visible {
	outline: 2px solid var(--sv-primary);
	outline-offset: -2px;
}
/* The number of a place: centred, never narrower than two digits need. */
.sv-opt .sv-rank-badge {
	min-width: 26px;
	justify-content: center;
}
/* Consent: a frame around each option, the three buttons fill its width. */
.sv-consent-field {
	border: 1px solid var(--sv-border);
	border-radius: var(--sv-radius, 8px);
	padding: 10px 12px;
	margin: 0;
}
/* The option "Show" jumped to: the same frame in both modes. */
.sv-consent-field:focus,
.sv-slider-opt.is-shown {
	outline: 2px solid var(--sv-primary);
	outline-offset: 1px;
}
.sv-consent-field + .sv-consent-field {
	margin-top: 8px;
}
/* A legend stands on the frame of its fieldset; floated it is a normal block inside the card. */
.sv-consent-field legend {
	float: left;
	width: 100%;
	font-size: 14px;
	font-weight: 600;
	padding: 0;
	margin: 0 0 8px;
}
.sv-consent-field .sv-seg {
	clear: both;
	display: flex;
	flex-wrap: wrap;
	width: 100%;
}
.sv-consent-field .sv-seg button {
	flex: 1 1 0;
	white-space: nowrap;
	justify-content: center;
}
.sv-submit {
	--sv-b-margin: 14px 0 0;
}
/* Open options and the note above the button: nothing changes its size when an answer comes in. */
.sv-open-hint {
	display: flex;
	align-items: center;
	gap: 5px;
}
.sv-open-hint svg {
	width: 14px;
	height: 14px;
	flex: none;
}
.sv-open-hint.is-answered,
.sv-missing .is-answered {
	visibility: hidden;
}
.sv-so-foot {
	display: flex;
	flex-wrap: wrap;
	justify-content: space-between;
	column-gap: 12px;
}
.sv-missing {
	margin-bottom: 12px;
	align-items: center;
}
.sv-missing .sv-ico {
	margin-top: 0;
	flex: none;
}
.sv-missing__text {
	flex: 1;
	min-width: 0;
}
/* Ranked choice: the button's label is long, so on a phone it stands below the text. Once the order is chosen the
   text takes the place of both, in a note of the same height. */
.sv-missing--order {
	display: grid;
	grid-template-columns: auto minmax(0, 1fr) auto;
}
.sv-missing--order > .sv-ico {
	grid-area: 1 / 1;
}
.sv-missing--order .sv-missing__text,
.sv-missing__room {
	grid-area: 1 / 2;
}
.sv-missing__room {
	visibility: hidden;
}
.sv-missing--order .sv-btn {
	grid-area: 1 / 3;
}
.sv-missing--order.is-done .sv-missing__text {
	grid-column: 2 / -1;
}
@media (max-width: 480px) {
	.sv-missing--order {
		grid-template-columns: auto minmax(0, 1fr);
	}
	.sv-missing--order .sv-btn {
		grid-area: 2 / 2;
		justify-self: start;
	}
	.sv-missing--order.is-done > .sv-ico,
	.sv-missing--order.is-done .sv-missing__text {
		grid-row: 1 / 3;
	}
}
/* The backdrop of the confirm dialog. */
.sv-backdrop {
	position: fixed;
	inset: 0;
	background: rgba(0, 0, 0, .5);
	/* flex, not grid: the box's max-height: 100% resolves against this definite height */
	display: flex;
	align-items: center;
	justify-content: center;
	box-sizing: border-box;
	z-index: 9000;
	padding: 16px;
}
</style>
