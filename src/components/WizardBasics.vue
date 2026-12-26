<template>
	<div class="sv-field">
		<label for="sv-title">{{ t('himitsu', 'Title') }} <span class="sv-req" aria-hidden="true">*</span><span class="sv-sr-only">{{ t('himitsu', 'Required field') }}</span></label>
		<input id="sv-title" v-model="draft.title" type="text" class="sv-input" :placeholder="t('himitsu', 'What is the vote about?')"
			:aria-invalid="hints.title !== ''" :aria-describedby="hints.title ? 'sv-title-hint' : null">
		<p v-if="hints.title" id="sv-title-hint" class="sv-hint sv-hint--warn">
			<SvIcon name="alert" /> {{ hints.title }}
		</p>
	</div>

	<div class="sv-field">
		<label for="sv-desc">{{ t('himitsu', 'Description') }} <span class="sv-t-sm">{{ t('himitsu', '(optional)') }}</span></label>
		<textarea id="sv-desc" v-model="draft.description" class="sv-input" rows="3"
			:placeholder="t('himitsu', 'Context, so that everyone can decide informed.')"
			:aria-invalid="hints.description !== ''" :aria-describedby="hints.description ? 'sv-desc-hint' : null"></textarea>
		<p v-if="hints.description" id="sv-desc-hint" class="sv-hint sv-hint--warn">
			<SvIcon name="alert" /> {{ hints.description }}
		</p>
	</div>

	<fieldset class="sv-fieldset">
		<legend>{{ t('himitsu', 'Voting method') }} <span class="sv-req" aria-hidden="true">*</span></legend>
		<p class="sv-group-label">{{ t('himitsu', 'Majority vote') }}</p>
		<div class="sv-modegrid">
			<label v-for="m in majorityModes" :key="m.id" class="sv-mode-card" :class="{ 'sv-mode-card--on': draft.mode === m.id }">
				<input v-model="draft.mode" type="radio" name="sv-mode" :value="m.id">
				<span>
					<span class="sv-mode-card__title">{{ m.label }}</span>
					<span class="sv-mode-card__desc">{{ m.card }}</span>
				</span>
			</label>
		</div>
		<p class="sv-group-label">{{ t('himitsu', 'Consensus & preference') }}</p>
		<div class="sv-modegrid">
			<label v-for="m in consensusModes" :key="m.id" class="sv-mode-card" :class="{ 'sv-mode-card--on': draft.mode === m.id }">
				<input v-model="draft.mode" type="radio" name="sv-mode" :value="m.id">
				<span>
					<span class="sv-mode-card__title">{{ m.label }}</span>
					<span class="sv-mode-card__desc">{{ m.card }}</span>
				</span>
			</label>
		</div>
		<p class="sv-notice sv-notice--info sv-mode-note">
			<SvIcon name="info" />
			<span><b>{{ currentMode.label }}</b>{{ currentMode.note }}</span>
		</p>
	</fieldset>

	<div v-if="draft.mode === 'resistance'" class="sv-field">
		<label for="sv-threshold">{{ t('himitsu', 'Highest allowed average resistance') }}</label>
		<input id="sv-threshold" v-model.number="draft.thresholdDisplay" type="number" min="0" max="10" step="1" class="sv-input"
			aria-describedby="sv-threshold-hint" :aria-invalid="hints.threshold !== ''">
		<p v-if="!hints.threshold" id="sv-threshold-hint" class="sv-hint">{{ t('himitsu', 'Scale 0–10, the same as when voting. With 0, only options without any resistance pass.') }}</p>
		<p v-else id="sv-threshold-hint" class="sv-hint sv-hint--warn">
			<SvIcon name="alert" /> {{ hints.threshold }}
		</p>
	</div>

	<div v-if="draft.mode === 'multiple_choice'" class="sv-field">
		<label for="sv-maxsel">{{ t('himitsu', 'Maximum number of options to pick') }}</label>
		<input id="sv-maxsel" type="number" min="2" :max="MAX_OPTIONS" class="sv-input" aria-describedby="sv-maxsel-hint" :aria-invalid="hints.limit !== ''"
			:value="draft.maxSelections ?? ''" @input="onLimitInput($event.target)">
		<p v-if="!hints.limit" id="sv-maxsel-hint" class="sv-hint">{{ limitHint }}</p>
		<p v-else id="sv-maxsel-hint" class="sv-hint sv-hint--warn">
			<SvIcon name="alert" /> {{ hints.limit }}
		</p>
	</div>

	<slot name="voters" />

	<div class="sv-row2">
		<div class="sv-field">
			<label for="sv-quorum">{{ t('himitsu', 'Minimum turnout') }}</label>
			<input id="sv-quorum" v-model.number="draft.quorumPercent" type="number" inputmode="numeric" min="0" max="100" step="5" class="sv-input"
				aria-describedby="sv-quorum-hint" :aria-invalid="hints.quorum !== ''" @input="draft.quorumUnreadable = $event.target.validity.badInput">
			<p v-if="!hints.quorum" id="sv-quorum-hint" class="sv-hint">{{ t('himitsu', 'In percent · 0 = none. If it is missed, the result is not valid.') }}</p>
			<p v-else id="sv-quorum-hint" class="sv-hint sv-hint--warn">
				<SvIcon name="alert" /> {{ hints.quorum }}
			</p>
		</div>
		<div class="sv-field">
			<label for="sv-closesat">{{ t('himitsu', 'Deadline') }} <span class="sv-t-sm">{{ t('himitsu', '(optional)') }}</span></label>
			<div class="sv-select-wrap">
				<input id="sv-closesat" ref="closesAt" v-model="draft.closesAt" type="datetime-local" class="sv-input"
					:aria-invalid="hints.deadline !== ''" :aria-describedby="hints.deadline ? 'sv-closesat-hint' : null" @blur="checkDeadline">
				<button type="button" class="sv-iconbtn sv-iconbtn--plain sv-calendar" :aria-label="t('himitsu', 'Open calendar')" @click="openCalendar">
					<SvIcon name="calendar" />
				</button>
			</div>
			<div class="sv-quickset" role="group" :aria-label="t('himitsu', 'Set a deadline quickly')">
				<button type="button" class="sv-btn sv-btn--secondary" @click="draft.closesAt = deadlineIn(1)">{{ t('himitsu', 'In 24 h') }}</button>
				<button type="button" class="sv-btn sv-btn--secondary" @click="draft.closesAt = deadlineIn(3)">{{ t('himitsu', 'In 3 days') }}</button>
				<button type="button" class="sv-btn sv-btn--secondary" @click="draft.closesAt = deadlineIn(7)">{{ t('himitsu', 'In 1 week') }}</button>
			</div>
			<p v-if="hints.deadline" id="sv-closesat-hint" class="sv-hint sv-hint--warn">
				<SvIcon name="alert" /> {{ hints.deadline }}
			</p>
			<p v-else-if="closes" class="sv-deadline-preview">
				<SvIcon name="clock" /> {{ t('himitsu', 'Closes {when} · {date}', { when: closes.rel, date: closes.abs }) }}
			</p>
		</div>
	</div>
</template>

<script>
import SvIcon from './SvIcon.vue'
import { t } from '../l10n.js'
import { MAX_OPTIONS, MODES, filledOptions, parseMaxSelectionsInput, selectionLimitHint } from '../pollRules.js'
import { deadlineIn } from '../wizardDraft.js'
import { deadlinePreview, modeOf } from '../wizardPreview.js'

/** Step 1 of the create wizard (CreatePoll.vue): title, method, voters (its slot), turnout and deadline. */
export default {
	name: 'WizardBasics',
	components: { SvIcon },
	props: {
		draft: { type: Object, required: true }, // wizardDraft.js; the fields write into it
		hints: { type: Object, required: true }, // what is wrong with each field: basicsHints() in wizardHints.js
	},
	data() {
		return {
			MAX_OPTIONS,
		}
	},
	computed: {
		majorityModes: () => MODES.filter(m => m.group === 'majority'),
		consensusModes: () => MODES.filter(m => m.group === 'consensus'),
		currentMode() {
			return modeOf(this.draft.mode)
		},
		optionCount() {
			return filledOptions(this.draft.options).length
		},
		limitHint() {
			return selectionLimitHint(this.draft.maxSelections, this.optionCount)
		},
		closes() {
			return deadlinePreview(this.draft.closesAt, this.draft.now)
		},
	},
	methods: {
		deadlineIn,
		onLimitInput(field) {
			this.draft.maxSelections = parseMaxSelectionsInput(field.value)
			this.draft.limitUnreadable = field.validity.badInput
		},
		/** Does the field of the deadline hold only part of a date and time? It then reads as empty. CreatePoll.vue asks, too. */
		deadlineCutShort() {
			return this.$refs.closesAt?.validity.badInput === true
		},
		// Without this the poll would get no deadline. Asked when the field is left, not in the middle of typing.
		checkDeadline() {
			this.draft.deadlineUnfinished = this.deadlineCutShort()
		},
		// The browser's own calendar; without showPicker() (or where it refuses) the field itself takes over.
		openCalendar() {
			const field = this.$refs.closesAt
			field.focus()
			try {
				field.showPicker()
			} catch (e) {
				// the field has the focus: the date can be typed
			}
		},
	},
}
</script>

<style scoped>
.sv-req {
	color: var(--sv-bad-text);
}

/* ---- Cards of the methods ------------------------------------------------ */
.sv-fieldset {
	border: 0;
	margin: 0 0 16px;
	padding: 0;
}
.sv-fieldset > legend {
	font-size: var(--sv-fs-sm);
	font-weight: 600;
	margin-bottom: 6px;
	padding: 0;
}
.sv-modegrid {
	display: grid;
	grid-template-columns: 1fr 1fr;
	gap: 8px;
}
@media (max-width: 640px) {
	.sv-modegrid { grid-template-columns: 1fr; }
}
.sv-mode-card {
	display: flex;
	gap: 10px;
	align-items: flex-start;
	padding: 11px 12px;
	border: 1px solid var(--sv-border-strong);
	border-radius: var(--sv-radius);
	cursor: pointer;
	background: var(--sv-bg);
	min-height: 44px;
	transition: border-color .12s, background .12s;
}
.sv-mode-card:hover {
	background: var(--sv-hover);
}
.sv-mode-card input {
	margin: 2px 0 0;
	width: 18px;
	height: 18px;
	min-height: 0;
	accent-color: var(--sv-primary-el);
	flex: none;
}
/* Nextcloud draws a square in the page's colour around a focused input; the card itself shows the focus */
.sv-mode-card input:not(#sv) {
	box-shadow: none;
}
.sv-mode-card__title {
	display: block;
	font-size: 14px;
	font-weight: 600;
	line-height: 1.3;
}
.sv-mode-card__desc {
	display: block;
	font-size: 12px;
	color: var(--sv-muted);
	margin-top: 2px;
}
.sv-mode-card--on {
	border-color: var(--sv-primary);
	box-shadow: 0 0 0 1px var(--sv-primary) inset;
	background: var(--sv-primary-tint);
}
.sv-mode-card:focus-within {
	outline: 2px solid var(--sv-primary);
	outline-offset: 2px;
}
.sv-mode-note {
	margin-top: 12px;
}

/* ---- Two columns (minimum turnout / deadline) -------------------- */
.sv-row2 {
	display: grid;
	grid-template-columns: 1fr 1fr;
	gap: 14px;
}
@media (max-width: 520px) {
	.sv-row2 { grid-template-columns: 1fr; }
}
.sv-row2 .sv-field {
	margin-bottom: 0;
}

/* ---- Quick choice of the deadline -------------------------------------------------- */
.sv-quickset {
	display: flex;
	gap: 6px;
	flex-wrap: wrap;
	margin-top: 8px;
}
.sv-quickset .sv-btn {
	--sv-b-pad: 8px 14px;
	--sv-b-radius: var(--sv-radius-pill);
	font-size: 12px;
}
/* One symbol that opens the calendar: our button. Safari has none of its own, Chromium's is hidden, and Firefox's
   cannot be hidden, so there our button goes. */
#sv-closesat {
	padding-inline-end: 46px;
}
#sv-closesat::-webkit-calendar-picker-indicator {
	display: none;
}
.sv-calendar {
	--sv-b-margin: auto 0;
	position: absolute;
	inset-block: 0;
	height: 44px;
	inset-inline-end: 0;
}
/* The ground on hover ends inside the field's own edge; the button stays 44 px. */
.sv-calendar:not(#sv) {
	border-width: 3px;
	background-clip: padding-box;
}
@supports (-moz-appearance: none) {
	#sv-closesat { padding-inline-end: 12px; }
	.sv-calendar:not(#sv) { display: none; }
}
.sv-deadline-preview {
	margin-top: 8px;
	font-size: 13px;
	display: flex;
	align-items: center;
	gap: 6px;
	color: var(--sv-primary);
}
.sv-deadline-preview svg {
	width: 15px;
	height: 15px;
}
</style>
