<template>
	<div class="sv-create" :lang="lang" @keydown.esc="onEscape">
		<!-- Stays at the top while the step scrolls below it; the dialog's own close button stands on it -->
		<div class="sv-create__head">
			<h2 id="sv-create-title" class="sv-t-h2">{{ t('himitsu', 'New poll') }}</h2>
			<p v-if="noAccess" class="sv-hint sv-hint--warn sv-create__lost" role="alert">
				<SvIcon name="alert" /> {{ t('himitsu', 'No access to Himitsu') }}
			</p>
		</div>
		<p class="sv-t-sm sv-create__sub">
			{{ t('himitsu', 'Secret & binding — votes are stored pseudonymously (a token instead of a name).') }}
		</p>

		<!-- Stepper -->
		<nav class="sv-stepper" :aria-label="t('himitsu', 'Progress')">
			<template v-for="(s, idx) in steps" :key="s.n">
				<button type="button" class="sv-step"
					:class="{ 'sv-step--active': step === s.n, 'sv-step--done': isDone(s.n) }"
					:data-clickable="canGoTo(s.n)" :disabled="submitting || !canGoTo(s.n)" @click="goStep(s.n)">
					<span class="sv-step__num">
						<SvIcon v-if="isDone(s.n)" name="check" />
						<template v-else>{{ s.n }}</template>
					</span>
					<span class="sv-step__title">{{ s.title }}</span>
				</button>
				<span v-if="idx < steps.length - 1" class="sv-step-line"
					:class="{ 'sv-step-line--done': unlocked > s.n && canGoTo(s.n + 1) }"></span>
			</template>
		</nav>

		<!-- Step 1: basics -->
		<div v-if="step === 1" role="group" :aria-label="t('himitsu', 'Step 1: Basics')">
			<h3 ref="head1" tabindex="-1" class="sv-step-h">{{ t('himitsu', 'Basics') }}</h3>
			<p class="sv-step-sub">{{ t('himitsu', 'What is it about, which method, who votes?') }}</p>

			<WizardBasics ref="basics" :draft="draft" :hints="hints">
				<template #voters>
					<WizardVoters :draft="draft" :hint="hints.voters" @left="heldByVoterText" @reload="voters.load()" @recount="voters.count()" />
				</template>
			</WizardBasics>

			<div class="sv-wizfoot">
				<button type="button" class="sv-btn sv-btn--tertiary" :disabled="submitting" @click="leave">
					{{ t('himitsu', 'Cancel') }}
				</button>
				<div class="sv-wizfoot__next">
					<button type="button" class="sv-btn sv-btn--primary" :disabled="nextLocked" @click="next">
						{{ t('himitsu', 'Next: Options') }} <SvIcon name="arrow" />
					</button>
					<p v-if="noAccess" class="sv-hint sv-hint--warn">
						<SvIcon name="alert" /> {{ lostHint }}
					</p>
					<p v-else-if="step1Hint" class="sv-hint sv-hint--warn">
						<SvIcon name="alert" /> {{ step1Hint }}
					</p>
				</div>
			</div>
		</div>

		<!-- Step 2: options -->
		<div v-else-if="step === 2" role="group" :aria-label="t('himitsu', 'Step 2: Options')">
			<h3 ref="head2" tabindex="-1" class="sv-step-h">{{ t('himitsu', 'Options') }}</h3>
			<p class="sv-step-sub">{{ oneIsEnough
				? t('himitsu', 'What can people vote for? One option is enough.')
				: t('himitsu', 'What can people vote for? At least two options.') }}</p>

			<WizardOptions :draft="draft" :hints="optionHints" />

			<div class="sv-wizfoot">
				<button type="button" class="sv-btn sv-btn--secondary" @click="goStep(1)">
					<SvIcon name="arrow" extra-class="sv-flip" /> {{ t('himitsu', 'Back') }}
				</button>
				<div class="sv-wizfoot__next sv-wizfoot__next--steady">
					<button type="button" class="sv-btn sv-btn--primary" :disabled="nextLocked" @click="next">
						{{ t('himitsu', 'Next: Preview') }} <SvIcon name="arrow" />
					</button>
					<p v-if="noAccess" class="sv-hint sv-hint--warn">
						<SvIcon name="alert" /> {{ lostHint }}
					</p>
					<p v-else-if="!step1Valid" class="sv-hint sv-hint--warn">
						<SvIcon name="alert" /> {{ t('himitsu', 'The deadline has passed. Set a new one in step 1 (Basics).') }}
					</p>
					<p v-else-if="!step2Valid" class="sv-hint sv-hint--warn">
						<SvIcon name="alert" /> {{ optionsHint }}
					</p>
					<p v-if="fewerOptions" class="sv-hint sv-fewer">
						<SvIcon name="info" /> {{ fewerOptions }}
					</p>
					<p class="hidden-visually" role="status">{{ fewerOptions }}</p>
				</div>
			</div>
		</div>

		<!-- Step 3: preview and create -->
		<div v-else role="group" :aria-label="t('himitsu', 'Step 3: Preview and create')">
			<h3 ref="head3" tabindex="-1" class="sv-step-h">{{ t('himitsu', 'Preview & create') }}</h3>
			<p class="sv-step-sub">{{ t('himitsu', 'This is how eligible voters see the poll. Is everything right?') }}</p>
			<WizardPreview :draft="draft" />

			<div class="sv-wizfoot">
				<button type="button" class="sv-btn sv-btn--secondary" :disabled="submitting" @click="goStep(2)">
					<SvIcon name="arrow" extra-class="sv-flip" /> {{ t('himitsu', 'Back') }}
				</button>
				<div class="sv-wizfoot__next">
					<button ref="create" type="button" class="sv-btn sv-btn--primary" :disabled="submitting || noAccess || !step1Valid" @click="submit">
						<SvIcon v-if="submitting" name="spinner" extra-class="sv-spin" />
						<SvIcon v-else name="check" />
						{{ submitting ? t('himitsu', 'Creating …') : t('himitsu', 'Create poll') }}
					</button>
					<!-- Only the deadline can go wrong by itself, while the wizard stays open -->
					<p v-if="noAccess" class="sv-hint sv-hint--warn">
						<SvIcon name="alert" /> {{ lostHint }}
					</p>
					<p v-else-if="!submitting && !step1Valid" class="sv-hint sv-hint--warn">
						<SvIcon name="alert" /> {{ t('himitsu', 'The deadline has passed. Set a new one in step 1 (Basics).') }}
					</p>
				</div>
			</div>
		</div>

		<SmallDialog v-if="dialog === 'discard'" :show="dialogShown" class="sv-discard" label-id="sv-discard-title" :title="t('himitsu', 'Discard draft?')" @cancel="hideDialog">
			<p class="sv-discard__text">{{ t('himitsu', 'The poll has not been created yet. Everything entered so far will be lost.') }}</p>
			<template #actions>
				<button type="button" class="sv-btn sv-btn--secondary" @click="hideDialog">{{ t('himitsu', 'Keep editing') }}</button>
				<button type="button" class="sv-btn sv-btn--danger-solid" @click="discard">{{ t('himitsu', 'Discard') }}</button>
			</template>
		</SmallDialog>
	</div>
</template>

<script>
import SmallDialog from './SmallDialog.vue'
import SvIcon from './SvIcon.vue'
import WizardBasics from './WizardBasics.vue'
import WizardOptions from './WizardOptions.vue'
import WizardPreview from './WizardPreview.vue'
import WizardVoters from './WizardVoters.vue'
import access, { holdsPage } from '../access.js'
import api from '../api.js'
import { showSuccess, showError, apiError } from '../toast.js'
import { dialogMixin } from '../dialog.js'
import { languageTag, t } from '../l10n.js'
import { voterList } from '../voterList.js'
import { newDraft } from '../wizardDraft.js'
import { basicsDone, basicsHint, basicsHints, optionHints, optionsHint } from '../wizardHints.js'
import { buildCreatePayload, draftContent, fewerOptionsNote, filledOptions, minOptions, optionRows, optionsProblem } from '../pollRules.js'

const STEPS = [
	{ n: 1, get title() { return t('himitsu', 'Basics') } },
	{ n: 2, get title() { return t('himitsu', 'Options') } },
	{ n: 3, get title() { return t('himitsu', 'Preview') } },
]

const CLOCK = 5000 // ms: how often the open wizard checks whether its deadline has passed

/**
 * The create wizard: holds the draft (wizardDraft.js) and leads through its steps, one component each, up to sending or
 * closing it.
 */
export default {
	name: 'CreatePoll',
	components: { SmallDialog, SvIcon, WizardBasics, WizardOptions, WizardPreview, WizardVoters },
	mixins: [dialogMixin, holdsPage(access)],
	emits: ['busy', 'cancel', 'created'],
	data() {
		return {
			// the account language: the browser hyphenates option texts and group names in it
			lang: languageTag(),
			steps: STEPS,
			step: 1,
			unlocked: 1,
			submitting: false,
			draft: newDraft(),
		}
	},
	computed: {
		// The access was taken away: nothing can be created any more, the wizard only keeps its texts until it is closed.
		noAccess: () => access.lost,
		lostHint: () => t('himitsu', 'The poll can no longer be created. The text stays here to be copied until this window is closed.'),
		nextLocked() {
			return this.noAccess ? !this.canGoTo(this.step + 1) : !this.step1Valid || (this.step === 2 && !this.step2Valid)
		},
		hints() {
			return basicsHints(this.draft)
		},
		step1Valid() {
			return basicsDone(this.draft, this.hints)
		},
		step1Hint() {
			return basicsHint(this.draft, this.hints)
		},
		oneIsEnough() {
			return minOptions(this.draft.mode) === 1
		},
		optionHints() {
			return optionHints(this.draft.options)
		},
		step2Valid() {
			return optionsProblem(this.draft.options, this.draft.mode) === null
		},
		optionsHint() {
			return optionsHint(this.draft.options, this.draft.mode)
		},
		// Options that are filled in; empty rows are dropped when the poll is sent.
		optionCount() {
			return filledOptions(this.draft.options).length
		},
		fewerOptions() {
			return this.draft.mode === 'multiple_choice' ? fewerOptionsNote(this.draft.maxSelections, this.optionCount) : ''
		},
	},
	watch: {
		// no other try to offer
		noAccess() {
			this.voters.giveUp()
		},
		// From consent with a single row to a method that needs two.
		'draft.mode'(mode) {
			this.draft.options = optionRows(this.draft.options, mode)
		},
		// Each change of the list asks the server how many distinct people it holds.
		'draft.selectedVoters': {
			deep: true,
			handler() {
				this.voters.count()
			},
		},
		submitting(busy) {
			this.$emit('busy', busy)
		},
		'draft.closesAt'() {
			this.draft.now = Date.now()
			this.draft.deadlineUnfinished = false
		},
	},
	created() {
		this.untouched = draftContent(this.draft)
		// a deadline can pass while the wizard is open
		this.clock = setInterval(() => { this.draft.now = Date.now() }, CLOCK)
		this.voters = voterList(this.draft, api, access)
		this.voters.load()
		window.addEventListener('beforeunload', this.onUnload)
	},
	beforeUnmount() {
		window.removeEventListener('beforeunload', this.onUnload)
		clearInterval(this.clock)
	},
	methods: {
		// Escape cancels from every field (NcModal leaves out keys typed in one). The voter field keeps the key
		// while its list is open or text stands in it (EntryPicker.vue).
		onEscape(event) {
			if (event.isComposing) {
				return
			}
			event.stopPropagation()
			this.leave()
		},
		/** Would something be lost if the page went away now? Asked by PollList.vue, too. */
		holdsDraft() {
			// a date typed only in part is not in closesAt
			return !this.gone && (this.submitting || draftContent(this.draft) !== this.untouched || this.$refs.basics?.deadlineCutShort() === true)
		},
		// Reload, another address, a closed tab: the browser asks in its own words.
		onUnload(event) {
			if (this.holdsDraft()) {
				event.preventDefault()
			}
		},
		// The one way out for "Cancel", Escape and the close button of the dialog around the wizard (PollList.vue).
		leave(event) {
			if (this.submitting || this.dialogShown || this.gone) {
				return
			}
			if (this.holdsDraft()) {
				this.openDialog('discard', event)
			} else {
				this.close()
			}
		},
		async discard() {
			this.hideDialog()
			// the question gives the focus back first, then the wizard gives it to the button that opened it
			await this.$nextTick()
			this.close()
		},
		close() {
			this.gone = true
			this.$emit('cancel')
		},
		// ---- Steps ---------------------------------------------------------
		/** Does step 1 hold text that is no voter yet? The field then says so. */
		heldByVoterText() {
			this.draft.votersLeft = !this.noAccess && this.step === 1 && this.draft.peopleTerm.trim() !== ''
			return this.draft.votersLeft
		},
		next() {
			if (this.noAccess) {
				this.goStep(this.step + 1)
				return
			}
			this.draft.now = Date.now()
			this.draft.deadlineUnfinished = this.$refs.basics?.deadlineCutShort() === true
			if (this.heldByVoterText() || !this.step1Valid) {
				return
			}
			if (this.step === 2 && !this.step2Valid) {
				return
			}
			this.unlocked = Math.max(this.unlocked, this.step + 1)
			this.goStep(this.step + 1)
		},
		// Back is always free. Forward only to steps already reached, and none past a step that is incomplete
		// (going back and emptying a field or picking another method must not get around its check).
		canGoTo(n) {
			return n <= this.step || (n <= this.unlocked && (this.noAccess || (this.step1Valid && (n < 3 || this.step2Valid))))
		},
		// Passed and still complete: the stepper shows a check mark.
		isDone(n) {
			return n < this.unlocked && n !== this.step && (n === 1 ? this.step1Valid : this.step2Valid)
		},
		goStep(n) {
			if (this.heldByVoterText() || !this.canGoTo(n)) {
				return
			}
			this.step = n
			// the focus goes to the heading of the step, without scrollIntoView (it would break the preview)
			this.$nextTick(() => {
				this.$refs['head' + n]?.focus()
			})
		},
		// ---- Sending -------------------------------------------------------
		async submit() {
			this.draft.now = Date.now()
			if (!this.step1Valid) {
				return
			}
			this.submitting = true
			try {
				await api.createPoll(buildCreatePayload(this.draft))
				this.gone = true
				showSuccess(t('himitsu', 'The poll was created.'))
				// stays locked while it fades out, so that nothing is created twice
				this.$emit('created')
			} catch (e) {
				// without access the wizard says it itself, in its head and next to the button
				if (!this.noAccess) {
					showError(apiError(e, t('himitsu', 'The poll could not be created.')))
				}
				this.submitting = false
				await this.$nextTick()
				// the locked button had lost it; without access it stays locked
				;(this.noAccess ? this.$refs.head3 : this.$refs.create)?.focus({ preventScroll: this.noAccess })
			}
		},
	},
}
</script>

<style scoped>
.sv-create {
	position: relative; /* holds the .sv-sr-only labels: else they stretch the dialog, which scrolls on into nothing */
	/* 704 px of content, centred in the wide dialog; the percentage counts for each child: the dialog's width */
	--sv-create-side: max(28px, calc((100% - 704px) / 2));
	padding-bottom: 28px;
	hyphenate-character: "-"; /* the font's own: the typographic one can come from another font and stick out on the right */
}
.sv-create > :not(.sv-create__head) {
	margin-inline: var(--sv-create-side);
}
/* A bar over the whole width of the dialog with a ground of its own: what scrolls passes below it, not below the
   close button (NcModal puts that one, 44 px, 4 px from the top and the right edge of the dialog). */
.sv-create__head {
	position: sticky;
	top: 0;
	z-index: 1;
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	align-content: center;
	column-gap: 16px;
	min-height: var(--sv-create-head);
	margin: 0 0 14px;
	padding-inline: var(--sv-create-side) max(52px, var(--sv-create-side));
	background: var(--color-main-background);
	border-bottom: 1px solid var(--sv-border);
}
.sv-create__lost {
	margin: 0;
}
.sv-create__sub {
	margin: 0 0 18px;
}

/* ---- Stepper ------------------------------------------------------------ */
.sv-stepper {
	display: flex;
	align-items: center;
	margin-bottom: 22px;
}
.sv-step {
	display: flex;
	align-items: center;
	gap: 9px;
	/* Nextcloud styles every <button> (ground, border, radius, shadow, min-height), partly by ID and so stronger than a
	   scoped rule: only number and title are to be seen. */
	background: none !important;
	border: 0 !important;
	border-radius: 0 !important;
	box-shadow: none !important;
	min-width: 44px;
	min-height: 44px !important;
	padding: 2px;
	cursor: default;
	font: inherit;
	color: inherit;
}
.sv-step:hover,
.sv-step:focus,
.sv-step:active,
.sv-step:disabled {
	background: none !important;
	box-shadow: none !important;
}
/* No focus box of Nextcloud after a click; the keyboard keeps its ring (.sv-step:focus-visible below). */
.sv-step:focus:not(:focus-visible) {
	outline: none !important;
}
.sv-step[data-clickable="true"] {
	cursor: pointer;
}
.sv-step__num {
	width: 30px;
	height: 30px;
	border-radius: 50%;
	display: grid;
	place-items: center;
	font-family: var(--sv-mono);
	font-weight: 600;
	font-size: 13px;
	background: var(--sv-surface);
	color: var(--sv-muted);
	border: 1px solid var(--sv-border-strong);
	flex: none;
}
.sv-step__num svg {
	width: 15px;
	height: 15px;
}
.sv-step__title {
	font-size: 13px;
	font-weight: 600;
	color: var(--sv-muted);
	white-space: nowrap;
}
.sv-step--active .sv-step__num {
	background: var(--sv-primary-el);
	color: var(--sv-on-primary);
	border-color: transparent;
}
.sv-step--active .sv-step__title,
.sv-step--done .sv-step__title {
	color: var(--sv-text);
}
.sv-step--done .sv-step__num {
	background: var(--sv-ok-bg);
	color: var(--sv-ok-text);
	border-color: var(--sv-ok-line);
}
/* Steps not reached yet are paler. */
.sv-step:disabled {
	opacity: .5;
}
.sv-step:focus-visible {
	outline: 2px solid var(--sv-primary);
	outline-offset: 2px;
	border-radius: var(--sv-radius);
}
.sv-step-line {
	flex: 1;
	height: 2px;
	background: var(--sv-border);
	margin: 0 12px;
	min-width: 16px;
}
.sv-step-line--done {
	background: var(--sv-ok-line);
}
@media (max-width: 560px) {
	/* only the number is seen; a screen reader still reads the name */
	.sv-step { position: relative; }
	.sv-step__title { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
	.sv-step-line { margin: 0 8px; }
}

/* ---- Steps and their buttons --------------------------------------------- */
.sv-step-h {
	font-size: var(--sv-fs-h);
	font-weight: 700;
	margin: 0 0 4px;
}
.sv-step-h:focus-visible {
	outline: 2px solid var(--sv-primary);
	outline-offset: 3px;
	border-radius: 4px;
}
.sv-step-sub {
	font-size: 13px;
	color: var(--sv-muted);
	margin: 0 0 16px;
}
.sv-wizfoot {
	display: flex;
	justify-content: space-between;
	align-items: flex-start;
	gap: 10px;
	margin-top: 22px;
	padding-top: 16px;
	border-top: 1px solid var(--sv-border);
}
/* Takes the room beside "Back": a long hint wraps there instead of moving the buttons. */
.sv-wizfoot__next {
	flex: 1;
	min-width: 0;
	display: flex;
	flex-direction: column;
	align-items: flex-end;
	gap: 4px;
}
/* Step 2 keeps the room of one line below the button: a hint comes and goes while an option is typed, and the dialog,
   centred in the window, would move with its height. */
.sv-wizfoot__next--steady {
	min-height: calc(44px + 4px + 1.5 * 12px);
}
.sv-wizfoot__next .sv-hint {
	margin: 0;
	text-align: end;
}
.sv-discard__text {
	margin: 0;
}

.sv-flip {
	transform: rotate(180deg);
}
</style>
