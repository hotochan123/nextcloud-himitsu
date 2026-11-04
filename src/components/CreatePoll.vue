<template>
	<div class="sv-create">
		<h2 id="sv-create-title" class="sv-t-h2 sv-create__title">{{ t('himitsu', 'New poll') }}</h2>
		<p class="sv-t-sm sv-create__sub">
			{{ t('himitsu', 'Anonymous & binding — votes are stored under a pseudonym (a token instead of a name).') }}
		</p>

		<!-- Stepper -->
		<nav class="sv-stepper" :aria-label="t('himitsu', 'Progress')">
			<template v-for="(s, idx) in steps" :key="s.n">
				<button type="button" class="sv-step"
					:class="{ 'sv-step--active': step === s.n, 'sv-step--done': s.n < unlocked && step !== s.n }"
					:data-clickable="s.n <= unlocked" :disabled="s.n > unlocked" @click="goStep(s.n)">
					<span class="sv-step__num">
						<SvIcon v-if="s.n < unlocked && step !== s.n" name="check" />
						<template v-else>{{ s.n }}</template>
					</span>
					<span class="sv-step__title">{{ s.title }}</span>
				</button>
				<span v-if="idx < steps.length - 1" class="sv-step-line"
					:class="{ 'sv-step-line--done': unlocked > s.n }"></span>
			</template>
		</nav>

		<!-- SCHRITT 1 · ECKDATEN -->
		<div v-if="step === 1" role="group" :aria-label="t('himitsu', 'Step 1: Basics')">
			<h3 ref="head1" tabindex="-1" class="sv-step-h">{{ t('himitsu', 'Basics') }}</h3>
			<p class="sv-step-sub">{{ t('himitsu', 'What is it about, which method, who votes?') }}</p>

			<div class="sv-field">
				<label for="sv-title">{{ t('himitsu', 'Title') }} <span class="sv-req" aria-hidden="true">*</span><span class="sv-sr-only">{{ t('himitsu', 'Required field') }}</span></label>
				<input id="sv-title" v-model="title" type="text" class="sv-input" :placeholder="t('himitsu', 'What is the vote about?')">
			</div>

			<div class="sv-field">
				<label for="sv-desc">{{ t('himitsu', 'Description') }} <span class="sv-t-sm">{{ t('himitsu', '(optional)') }}</span></label>
				<textarea id="sv-desc" v-model="description" class="sv-input" rows="3"
					:placeholder="t('himitsu', 'Context, so that everyone can decide informed.')"></textarea>
			</div>

			<fieldset class="sv-fieldset">
				<legend>{{ t('himitsu', 'Voting method') }} <span class="sv-req" aria-hidden="true">*</span></legend>
				<p class="sv-group-label">{{ t('himitsu', 'Majority vote') }}</p>
				<div class="sv-modegrid">
					<label v-for="m in majorityModes" :key="m.id" class="sv-mode-card" :class="{ 'sv-mode-card--on': mode === m.id }">
						<input v-model="mode" type="radio" name="sv-mode" :value="m.id">
						<span>
							<span class="sv-mode-card__title">{{ m.label }}</span>
							<span class="sv-mode-card__desc">{{ m.card }}</span>
						</span>
					</label>
				</div>
				<p class="sv-group-label">{{ t('himitsu', 'Consensus & preference') }}</p>
				<div class="sv-modegrid">
					<label v-for="m in consensusModes" :key="m.id" class="sv-mode-card" :class="{ 'sv-mode-card--on': mode === m.id }">
						<input v-model="mode" type="radio" name="sv-mode" :value="m.id">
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

			<div v-if="mode === 'resistance'" class="sv-field">
				<label for="sv-threshold">{{ t('himitsu', 'Highest allowed average resistance') }}</label>
				<input id="sv-threshold" v-model.number="thresholdDisplay" type="number" min="0" max="10" step="1" class="sv-input">
				<p class="sv-hint">{{ t('himitsu', 'Scale 0–10 — the same as when voting.') }}</p>
			</div>

			<div v-if="mode === 'multiple_choice'" class="sv-field">
				<label for="sv-maxsel">{{ t('himitsu', 'Maximum number of options to pick') }}</label>
				<input id="sv-maxsel" type="number" min="2" class="sv-input"
					:value="String(maxSelections)" @input="onMaxSelectionsInput($event.target.value)">
				<p class="sv-hint">
					{{ t('himitsu', 'Eligible voters may tick up to {max} of {count} options (they do not have to pick that many).', { max: clampedMaxSelections, count: optionCount }) }}
				</p>
			</div>

			<div class="sv-field">
				<label for="sv-source">{{ t('himitsu', 'Team') }} <span class="sv-req" aria-hidden="true">*</span></label>
				<div class="sv-select-wrap">
					<select id="sv-source" v-model="selectedSource" class="sv-select">
						<option :value="null" disabled>{{ t('himitsu', 'Choose a group or Circle …') }}</option>
						<option v-for="s in sourceOptions" :key="s.id" :value="s">{{ s.label }}</option>
					</select>
					<SvIcon name="users" />
				</div>
				<p class="sv-hint">{{ t('himitsu', 'Only members of this team may vote and see the poll.') }}</p>
			</div>

			<div class="sv-row2">
				<div class="sv-field">
					<label for="sv-quorum">{{ t('himitsu', 'Minimum turnout') }}</label>
					<input id="sv-quorum" type="number" min="0" max="100" step="5" class="sv-input"
						:value="String(quorumPercent)" @input="onQuorumInput($event.target.value)">
					<p class="sv-hint">{{ t('himitsu', 'In percent · 0 = none.') }}</p>
				</div>
				<div class="sv-field">
					<label for="sv-closesat">{{ t('himitsu', 'Deadline') }} <span class="sv-t-sm">{{ t('himitsu', '(optional)') }}</span></label>
					<div class="sv-select-wrap">
						<input id="sv-closesat" v-model="closesAt" type="datetime-local" class="sv-input">
						<SvIcon name="calendar" />
					</div>
					<div class="sv-quickset" role="group" :aria-label="t('himitsu', 'Set a deadline quickly')">
						<button type="button" @click="setQuickDeadline(1)">{{ t('himitsu', 'In 24 h') }}</button>
						<button type="button" @click="setQuickDeadline(3)">{{ t('himitsu', 'In 3 days') }}</button>
						<button type="button" @click="setQuickDeadline(7)">{{ t('himitsu', 'In 1 week') }}</button>
					</div>
					<p v-if="deadlinePreview" class="sv-deadline-preview">
						<SvIcon name="clock" /> {{ t('himitsu', 'Closes {when} · {date}', { when: deadlinePreview.rel, date: deadlinePreview.abs }) }}
					</p>
				</div>
			</div>

			<div class="sv-field sv-toggle-field">
				<NcCheckboxRadioSwitch v-model="hideResults" type="switch">
					{{ t('himitsu', 'Show results only after the poll has ended') }}
				</NcCheckboxRadioSwitch>
				<p class="sv-hint">
					{{ hideResults
						? t('himitsu', 'Nobody – not even you – sees interim results. The results become visible only after closing.')
						: t('himitsu', 'By default, eligible voters see the results as soon as they have voted themselves.') }}
				</p>
			</div>

			<div class="sv-wizfoot">
				<button type="button" class="sv-btn sv-btn--tertiary" :disabled="submitting" @click="$emit('cancel')">
					{{ t('himitsu', 'Cancel') }}
				</button>
				<div class="sv-wizfoot__next">
					<button type="button" class="sv-btn sv-btn--primary" :disabled="!step1Valid" @click="next">
						{{ t('himitsu', 'Next: Options') }} <SvIcon name="arrow" />
					</button>
					<p v-if="!step1Valid" class="sv-hint sv-hint--warn">
						<SvIcon name="alert" /> {{ t('himitsu', 'Title and team are needed to continue.') }}
					</p>
				</div>
			</div>
		</div>

		<!-- SCHRITT 2 · OPTIONEN -->
		<div v-else-if="step === 2" role="group" :aria-label="t('himitsu', 'Step 2: Options')">
			<h3 ref="head2" tabindex="-1" class="sv-step-h">{{ t('himitsu', 'Options') }}</h3>
			<p class="sv-step-sub">{{ t('himitsu', 'What can people vote for? At least two options.') }}</p>

			<div class="sv-opts">
				<div v-for="(opt, i) in options" :key="i" class="sv-opt-row"
					:class="{ 'sv-opt-row--dragging': dragIndex === i }" @dragover.prevent="onDragOver(i)">
					<button type="button" class="sv-iconbtn sv-opt-drag" draggable="true"
						:aria-label="t('himitsu', 'Move option {number}', { number: i + 1 })"
						:title="t('himitsu', 'Drag, or sort with the arrow keys ↑ / ↓')"
						@dragstart="onDragStart(i, $event)" @dragend="onDragEnd"
						@keydown.up.prevent="moveOption(i, -1)" @keydown.down.prevent="moveOption(i, 1)">
						<SvIcon name="drag" />
					</button>
					<label :for="`sv-opt-${i}`" class="sv-sr-only">{{ t('himitsu', 'Option {number}', { number: i + 1 }) }}</label>
					<input :id="`sv-opt-${i}`" class="sv-input" :value="options[i]"
						:placeholder="t('himitsu', 'Option {number}', { number: i + 1 })" @input="setOption(i, $event.target.value)">
					<button v-if="options.length > 2" type="button" class="sv-iconbtn"
						:aria-label="t('himitsu', 'Remove option {number}', { number: i + 1 })" @click="removeOption(i)">
						<SvIcon name="trash" />
					</button>
				</div>
				<button type="button" class="sv-btn sv-btn--secondary sv-opts__add" @click="addOption">
					<SvIcon name="plus" /> {{ t('himitsu', 'Add option') }}
				</button>
				<p class="sv-hint sv-opts__help">
					<SvIcon name="drag" /> {{ t('himitsu', 'Change the order: drag the handle — or reach the handle with Tab and move it with ↑ / ↓.') }}
				</p>
			</div>

			<p v-if="currentMode.kind === 'ranked'" class="sv-notice sv-notice--neutral sv-opts__rank-note">
				<SvIcon name="info" />
				<span><b>{{ t('himitsu', 'Handle for sorting') }}</b>{{ t('himitsu', 'The order here is only the starting view — eligible voters sort the options themselves when voting.') }}</span>
			</p>

			<div class="sv-wizfoot">
				<button type="button" class="sv-btn sv-btn--secondary" @click="goStep(1)">
					<SvIcon name="arrow" extra-class="sv-flip" /> {{ t('himitsu', 'Back') }}
				</button>
				<div class="sv-wizfoot__next">
					<button type="button" class="sv-btn sv-btn--primary" :disabled="!step2Valid" @click="next">
						{{ t('himitsu', 'Next: Preview') }} <SvIcon name="arrow" />
					</button>
					<p v-if="!step2Valid" class="sv-hint sv-hint--warn">
						<SvIcon name="alert" /> {{ t('himitsu', 'Fill in at least 2 options.') }}
					</p>
				</div>
			</div>
		</div>

		<!-- SCHRITT 3 · VORSCHAU & ERSTELLEN — Live-Stimmzettel + Zusammenfassung -->
		<div v-else role="group" :aria-label="t('himitsu', 'Step 3: Preview and create')">
			<h3 ref="head3" tabindex="-1" class="sv-step-h">{{ t('himitsu', 'Preview & create') }}</h3>
			<p class="sv-step-sub">{{ t('himitsu', 'This is how eligible voters see the poll. Is everything right?') }}</p>
			<p class="sv-hint sv-preview__note">
				<SvIcon name="info" /> {{ t('himitsu', 'Only for checking — nothing is saved yet. Only “Create poll” creates it for good.') }}
			</p>

			<div class="sv-pv-cols">
				<!-- LINKS · Ansicht der Wahlberechtigten -->
				<div role="group" aria-labelledby="sv-pv-viewlabel">
					<p id="sv-pv-viewlabel" class="sv-group-label sv-summary-label">
						<SvIcon name="eye" extra-class="sv-pv-eye" /> {{ t('himitsu', 'What eligible voters see') }}
					</p>

					<div class="sv-preview">
						<p class="sv-pv-title">{{ title.trim() || '—' }}</p>
						<p class="sv-notice sv-notice--info sv-pv-note">
							<SvIcon name="info" extra-class="sv-ico" />
							<span><b>{{ currentMode.label }}</b>{{ currentMode.note }}</span>
						</p>

						<!-- radio: einfache / absolute / Zweidrittelmehrheit -->
						<div v-if="currentMode.kind === 'radio'" class="sv-pv-body">
							<div v-for="(text, i) in previewOptions" :key="i" class="sv-pv-choice">
								<span class="sv-dotc sv-dotc--radio" aria-hidden="true"></span>
								<span class="sv-pv-lbl">{{ text }}</span>
							</div>
						</div>

						<!-- check: Mehrfachauswahl -->
						<div v-else-if="currentMode.kind === 'check'" class="sv-pv-body">
							<p class="sv-pv-legend sv-pv-legend--lead">{{ multiChoiceLead }}</p>
							<div v-for="(text, i) in previewOptions" :key="i" class="sv-pv-choice">
								<span class="sv-dotc sv-dotc--box" aria-hidden="true"></span>
								<span class="sv-pv-lbl">{{ text }}</span>
							</div>
						</div>

						<!-- slider: Widerstandsabfrage -->
						<div v-else-if="currentMode.kind === 'slider'" class="sv-pv-body">
							<div v-for="(text, i) in previewOptions" :key="i" class="sv-pv-slider">
								<div class="sv-pv-slider-top">
									<span class="sv-pv-sname">{{ text }}</span>
									<span class="sv-num sv-pv-sval">0 / 10</span>
								</div>
								<input class="sv-pv-range" type="range" min="0" max="10" value="0" disabled
									:aria-label="t('himitsu', 'Resistance to “{option}” (preview)', { option: text })">
								<div class="sv-pv-ticks" aria-hidden="true"><span>0</span><span>5</span><span>10</span></div>
								<p class="sv-pv-legend">{{ t('himitsu', '0 = no resistance · 10 = veto') }}</p>
							</div>
						</div>

						<!-- consent: Zustimmung / Bedenken / Einspruch -->
						<div v-else-if="currentMode.kind === 'consent'" class="sv-pv-body">
							<div v-for="(text, i) in previewOptions" :key="i" class="sv-pv-consent">
								<div class="sv-pv-oname">{{ text }}</div>
								<div class="sv-pv-seg" role="group" :aria-label="t('himitsu', 'Consent to “{option}” (preview)', { option: text })">
									<span v-for="seg in consentSegments" :key="seg.value" class="sv-pv-seg__item"
										:class="{ 'sv-pv-seg__item--on': seg.value === 'yes' }">
										<SvIcon :name="seg.icon" /> {{ seg.label }}
									</span>
								</div>
							</div>
						</div>

						<!-- ranked: Rangfolge -->
						<div v-else-if="currentMode.kind === 'ranked'" class="sv-pv-body">
							<div v-for="(text, i) in previewOptions" :key="i" class="sv-pv-choice">
								<span class="sv-chip sv-chip--accent sv-rank">{{ i + 1 }}</span>
								<span class="sv-pv-lbl">{{ text }}</span>
								<span class="sv-iconbtn sv-pv-iconbtn" aria-hidden="true"
									:class="{ 'sv-pv-iconbtn--off': i === 0 }">
									<SvIcon name="up" />
								</span>
								<span class="sv-iconbtn sv-pv-iconbtn" aria-hidden="true"
									:class="{ 'sv-pv-iconbtn--off': i === previewOptions.length - 1 }">
									<SvIcon name="down" />
								</span>
							</div>
						</div>

						<!-- Fuß: nur-optischer, deaktivierter Abschluss-Button -->
						<button type="button" class="sv-btn sv-btn--primary sv-pv-submit" disabled tabindex="-1" aria-hidden="true">
							<SvIcon name="lock" /> {{ t('himitsu', 'Cast binding vote') }}
						</button>
					</div>
				</div>

				<!-- RECHTS · Zusammenfassung -->
				<div role="group" aria-labelledby="sv-pv-sumlabel">
					<p id="sv-pv-sumlabel" class="sv-group-label sv-summary-label">{{ t('himitsu', 'Summary') }}</p>
					<div class="sv-preview">
						<dl class="sv-summary">
							<template v-for="row in summaryRows" :key="row[0]">
								<dt>{{ row[0] }}</dt>
								<dd>{{ row[1] }}</dd>
							</template>
						</dl>
					</div>
				</div>
			</div>

			<div class="sv-wizfoot">
				<button type="button" class="sv-btn sv-btn--secondary" :disabled="submitting" @click="goStep(2)">
					<SvIcon name="arrow" extra-class="sv-flip" /> {{ t('himitsu', 'Back') }}
				</button>
				<button type="button" class="sv-btn sv-btn--primary" :disabled="submitting" @click="submit">
					<SvIcon v-if="submitting" name="spinner" extra-class="sv-spin" />
					<SvIcon v-else name="check" />
					{{ submitting ? t('himitsu', 'Creating …') : t('himitsu', 'Create poll') }}
				</button>
			</div>
		</div>
	</div>
</template>

<script>
import NcCheckboxRadioSwitch from '@nextcloud/vue/components/NcCheckboxRadioSwitch'
import SvIcon from './SvIcon.vue'
import api from '../api.js'
import { showSuccess, showError, apiError } from '../toast.js'
import { getCanonicalLocale } from '@nextcloud/l10n'
import { n, t } from '../l10n.js'
import {
	MODES,
	step1Valid,
	step2Valid,
	filledOptions,
	maxSelectable,
	clampMaxSelections,
	parseMaxSelectionsInput,
	clampQuorum,
	buildCreatePayload,
} from '../pollRules.js'

const STEPS = [
	{ n: 1, get title() { return t('himitsu', 'Basics') } },
	{ n: 2, get title() { return t('himitsu', 'Options') } },
	{ n: 3, get title() { return t('himitsu', 'Preview') } },
]

export default {
	name: 'CreatePoll',
	components: { NcCheckboxRadioSwitch, SvIcon },
	emits: ['cancel', 'created'],
	data() {
		return {
			steps: STEPS,
			step: 1,
			unlocked: 1,
			submitting: false,
			title: '',
			description: '',
			mode: 'simple_majority',
			sourceOptions: [],
			selectedSource: null,
			// Anzeige-Skala 0–10; beim Senden ×10 → Payload thresholdPercent 0–100
			// (Default-Anzeige 5 entspricht dem bisherigen thresholdPercent 50).
			thresholdDisplay: 5,
			maxSelections: 2,
			maxSelectionsTouched: false, // sobald true, nicht mehr automatisch mit der Optionsanzahl mitwachsen
			quorumPercent: 0,
			closesAt: '', // datetime-local-String, leer = keine Frist
			hideResults: false, // Ergebnisse bis zum Ende der Abstimmung verbergen
			options: ['', ''],
			dragIndex: null, // Quell-Index während Drag & Drop der Optionen
		}
	},
	computed: {
		majorityModes() {
			return MODES.filter(m => m.group === 'majority')
		},
		consensusModes() {
			return MODES.filter(m => m.group === 'consensus')
		},
		currentMode() {
			return MODES.find(m => m.id === this.mode) || MODES[0]
		},
		// Schritt 1 gültig, sobald Titel und Team gesetzt sind (Optionen prüft Schritt 2).
		step1Valid() {
			return step1Valid(this.title, this.selectedSource)
		},
		// Schritt 2 gültig, sobald mindestens 2 Optionen befüllt sind.
		step2Valid() {
			return step2Valid(this.options)
		},
		// Anzahl tatsächlich befüllter Optionen (leere Zeilen werden beim Absenden verworfen)
		optionCount() {
			return filledOptions(this.options).length
		},
		// Obergrenze für die Stimmenzahl: mind. 2, höchstens Anzahl der Optionen
		maxSelectable() {
			return maxSelectable(this.optionCount)
		},
		// Auf den gültigen Bereich [2, maxSelectable] geklemmter Wert
		clampedMaxSelections() {
			return clampMaxSelections(this.maxSelections, this.optionCount)
		},
		// Frist relativ + absolut (null = keine/ungültige Frist). Basis für Vorschau + Zusammenfassung.
		deadlinePreview() {
			if (!this.closesAt) {
				return null
			}
			const d = new Date(this.closesAt)
			if (Number.isNaN(d.getTime())) {
				return null
			}
			const diff = d.getTime() - Date.now()
			const day = 864e5
			const hour = 36e5
			let rel
			if (diff < 0) {
				rel = t('himitsu', 'in the past')
			} else if (diff < hour) {
				rel = t('himitsu', 'in under 1 h')
			} else if (diff < day) {
				rel = t('himitsu', 'in {hours} h', { hours: Math.round(diff / hour) })
			} else {
				rel = n('himitsu', 'in %n day', 'in %n days', Math.round(diff / day))
			}
			const abs = d.toLocaleString(getCanonicalLocale(), { day: 'numeric', month: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' })
			return { rel, abs }
		},
		// Zeilen der Zusammenfassung in Schritt 3.
		summaryRows() {
			const dl = this.deadlinePreview
			return [
				[t('himitsu', 'Method'), this.currentMode.label],
				[t('himitsu', 'Team'), this.selectedSource ? this.selectedSource.label : '—'],
				[t('himitsu', 'Deadline'), dl ? `${dl.rel} · ${dl.abs}` : t('himitsu', 'No deadline')],
				[t('himitsu', 'Minimum turnout'), this.quorumPercent > 0 ? this.quorumPercent + ' %' : t('himitsu', 'none')],
				[t('himitsu', 'Results'), this.hideResults ? t('himitsu', 'only after the end') : t('himitsu', 'after one\'s own vote')],
				[t('himitsu', 'Options'), String(this.optionCount)],
			]
		},
		// Befüllte Optionstexte für die Vorschau; wenn noch keine ausgefüllt ist,
		// Platzhalter "Option 1" … "Option N" (Anzahl folgt den vorhandenen Slots).
		previewOptions() {
			const filled = this.options.map(o => o.trim()).filter(o => o.length > 0)
			return filled.length ? filled : this.options.map((_, i) => t('himitsu', 'Option {number}', { number: i + 1 }))
		},
		// Konsent-Segmente – Label + SvIcon-name exakt aus dem echten VoteForm.vue:
		// yes→check/Zustimmung, reservation→minus/Bedenken, objection→block/Einspruch.
		// Der echte Ballot startet mit 'yes' → in der Vorschau das erste Segment markiert.
		consentSegments() {
			return [
				{ value: 'yes', icon: 'check', label: t('himitsu', 'Agree') },
				{ value: 'reservation', icon: 'minus', label: t('himitsu', 'Concerns') },
				{ value: 'objection', icon: 'block', label: t('himitsu', 'Objection') },
			]
		},
		// Kopfzeile der Mehrfachauswahl-Vorschau: spiegelt VoteForm.hasSelectionLimit —
		// nur bei echtem Limit (< Optionsanzahl) "bis zu N", sonst "eine oder mehrere".
		multiChoiceLead() {
			return this.clampedMaxSelections < this.optionCount
				? t('himitsu', 'You can pick up to {max} options.', { max: this.clampedMaxSelections })
				: t('himitsu', 'Pick one or more options.')
		},
	},
	watch: {
		// Solange der Nutzer das Feld nicht selbst angefasst hat, folgt der Wert
		// automatisch der Optionsanzahl (Default = "alle Optionen wählbar").
		// Nach manueller Eingabe wird nur noch nach unten geklemmt.
		maxSelectable(n) {
			if (!this.maxSelectionsTouched) {
				this.maxSelections = n
			} else if (Number(this.maxSelections) > n) {
				this.maxSelections = n
			}
		},
	},
	async created() {
		const { data } = await api.getSources()
		this.sourceOptions = data.map(s => ({ id: s.id, label: s.type === 'group' ? t('himitsu', '{name} (group)', { name: s.label }) : t('himitsu', '{name} (Circle)', { name: s.label }), type: s.type }))
	},
	methods: {
		// ---- Schritt-Navigation --------------------------------------------
		next() {
			if (this.step === 1 && !this.step1Valid) {
				return
			}
			if (this.step === 2 && !this.step2Valid) {
				return
			}
			this.unlocked = Math.max(this.unlocked, this.step + 1)
			this.goStep(this.step + 1)
		},
		goStep(n) {
			if (n > this.unlocked) {
				return // nie zu einem noch nicht erreichten Schritt springen
			}
			this.step = n
			// Fokus auf die Schritt-Überschrift, ohne scrollIntoView (bricht sonst die Vorschau).
			this.$nextTick(() => {
				const h = this.$refs['head' + n]
				const el = Array.isArray(h) ? h[0] : h
				if (el) {
					el.focus()
				}
			})
		},
		// ---- Optionen: bearbeiten & sortieren ------------------------------
		// Vue 3 tracks index assignment on reactive arrays.
		setOption(i, val) {
			this.options[i] = val
		},
		// Elements of the option rows in display order. Vue 3 does not guarantee the order of
		// ref arrays inside v-for, so they are read from the DOM.
		optionRowParts(selector) {
			return Array.from(this.$el.querySelectorAll('.sv-opt-row' + (selector ? ' ' + selector : '')))
		},
		addOption() {
			this.options.push('')
			this.$nextTick(() => {
				const inputs = this.optionRowParts('input.sv-input')
				if (inputs.length) {
					inputs[inputs.length - 1].focus()
				}
			})
		},
		removeOption(i) {
			if (this.options.length <= 2) {
				return
			}
			this.options.splice(i, 1)
		},
		// Verschiebt eine Option von from nach to.
		reorder(from, to) {
			if (from === to || to < 0 || to >= this.options.length) {
				return
			}
			const arr = this.options.slice()
			const [moved] = arr.splice(from, 1)
			arr.splice(to, 0, moved)
			this.options = arr
		},
		// Tastatur-Sortierung: ↑ / ↓ am Griff; Fokus bleibt am Griff der Zeile.
		moveOption(i, dir) {
			const to = i + dir
			if (to < 0 || to >= this.options.length) {
				return
			}
			this.reorder(i, to)
			this.$nextTick(() => {
				const handles = this.optionRowParts('.sv-opt-drag')
				if (handles[to]) {
					handles[to].focus()
				}
			})
		},
		// Zeiger-Sortierung: Drag startet am Griff, Zeile ist Drag-Bild.
		onDragStart(i, e) {
			this.dragIndex = i
			try {
				e.dataTransfer.effectAllowed = 'move'
				e.dataTransfer.setData('text/plain', '')
				const rows = this.optionRowParts()
				if (rows[i]) {
					e.dataTransfer.setDragImage(rows[i], 20, 20)
				}
			} catch (x) {
				// setDragImage/setData nicht überall verfügbar — Reihenfolge klappt trotzdem.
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
		// ---- Einzelfelder --------------------------------------------------
		onMaxSelectionsInput(v) {
			this.maxSelectionsTouched = true
			// Empty input while typing does not snap back to 2. The upper bound applies at once
			// (shown = effective value), the lower bound (2) on submit via clampedMaxSelections.
			const n = parseMaxSelectionsInput(v, this.optionCount)
			if (n !== null) {
				this.maxSelections = n
			}
		},
		onQuorumInput(v) {
			this.quorumPercent = clampQuorum(v)
		},
		// Frist-Schnellwahl: setzt closesAt auf jetzt + N Tage (datetime-local-Format).
		setQuickDeadline(days) {
			const d = new Date(Date.now() + days * 864e5)
			const p = n => String(n).padStart(2, '0')
			this.closesAt = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`
		},
		// ---- Absenden ------------------------------------------------------
		async submit() {
			this.submitting = true
			try {
				await api.createPoll(buildCreatePayload(this))
				showSuccess(t('himitsu', 'The poll was created.'))
				this.$emit('created')
			} catch (e) {
				showError(apiError(e, t('himitsu', 'The poll could not be created.')))
			} finally {
				this.submitting = false
			}
		},
	},
}
</script>

<style scoped>
.sv-create {
	padding: 24px 28px 28px;
	max-width: 760px;
	/* zentriert im breiten Modal -> gleicher Rand links wie rechts */
	margin: 0 auto;
}
.sv-create__title {
	margin: 0 0 2px;
}
.sv-create__sub {
	margin: 0 0 18px;
}
.sv-req {
	color: var(--sv-bad-text);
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
	/* Nextcloud stylt <button> global (u. a. per ID-Selektor mit höherer
	   Spezifität als unser Scoped-CSS) mit Hintergrund, Rahmen, Radius,
	   Box-Shadow & min-height — DAS sind die Kästen um die Schritte. Hart
	   überschreiben, sonst bleibt nicht nur Ziffer + Titel übrig. */
	background: none !important;
	border: 0 !important;
	border-radius: 0 !important;
	box-shadow: none !important;
	min-height: 0 !important;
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
/* NC-Fokus-Kasten nur bei Maus unterdrücken; Tastatur-Fokus behält den
   sichtbaren Ring (.sv-step:focus-visible weiter unten). */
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
/* Ziffer-Kreis pro Zustand (aktiv gefüllt, erledigt grün, offen grau); noch
   nicht erreichte Schritte gedämpft. Der KASTEN um den ganzen Button bleibt
   via .sv-step-Reset (oben) entfernt. */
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
	.sv-step__title { display: none; }
	.sv-step-line { margin: 0 8px; }
}

/* ---- Panels / Fußnavigation --------------------------------------------- */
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
	gap: 10px;
	margin-top: 22px;
	padding-top: 16px;
	border-top: 1px solid var(--sv-border);
	flex-wrap: wrap;
}
.sv-wizfoot__next {
	display: flex;
	flex-direction: column;
	align-items: flex-end;
	gap: 4px;
}
.sv-wizfoot__next .sv-hint {
	margin: 0;
}

/* ---- Modus-Auswahlkarten ------------------------------------------------ */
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
.sv-group-label {
	font-family: var(--sv-mono);
	font-weight: 600;
	font-size: 11px;
	line-height: 1;
	letter-spacing: .1em;
	text-transform: uppercase;
	color: var(--sv-muted);
	margin: 14px 0 6px;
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
	accent-color: var(--sv-primary-el);
	flex: none;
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

/* ---- Zwei-Spalten-Zeile (Mindestbeteiligung / Frist) -------------------- */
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

/* ---- Frist-Schnellwahl -------------------------------------------------- */
.sv-quickset {
	display: flex;
	gap: 6px;
	flex-wrap: wrap;
	margin-top: 8px;
}
.sv-quickset button {
	min-height: 44px;
	padding: 0 14px;
	border-radius: var(--sv-radius-pill);
	border: 1px solid var(--sv-border-strong);
	background: var(--sv-bg);
	color: var(--sv-text);
	font-weight: 600;
	font-size: 12px;
	cursor: pointer;
}
.sv-quickset button:hover {
	background: var(--sv-hover);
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

.sv-toggle-field {
	margin-top: 4px;
}

/* ---- Optionen ----------------------------------------------------------- */
.sv-opt-row {
	display: flex;
	gap: 8px;
	align-items: center;
	margin-bottom: 8px;
}
.sv-opt-row .sv-input {
	flex: 1;
}
.sv-opt-row--dragging {
	opacity: .55;
	outline: 2px dashed var(--sv-primary);
	outline-offset: 2px;
	border-radius: var(--sv-radius);
}
.sv-opt-drag {
	cursor: grab;
	border-style: dashed;
	color: var(--sv-muted);
	touch-action: none;
}
.sv-opts__add {
	margin-top: 4px;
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

/* ---- Vorschau/Zusammenfassung (Stufe 1) --------------------------------- */
.sv-summary-label {
	margin-top: 0;
}
.sv-preview {
	border: 1px solid var(--sv-border);
	border-radius: var(--sv-radius-lg);
	padding: 18px;
	background: var(--sv-surface);
}
.sv-summary {
	display: grid;
	grid-template-columns: auto 1fr;
	gap: 8px 16px;
	font-size: 13px;
	margin: 0;
}
.sv-summary dt {
	color: var(--sv-muted);
}
.sv-summary dd {
	margin: 0;
	font-weight: 600;
	text-align: right;
}
.sv-preview__note {
	display: flex;
	align-items: flex-start;
	gap: 6px;
	margin: 0 0 14px; /* spannt über beide Spalten → beide Vorschau-Boxen starten gleich hoch */
}
.sv-preview__note svg {
	flex: none;
	margin-top: 1px;
}

/* ---- Helfer ------------------------------------------------------------- */
.sv-flip {
	transform: rotate(180deg);
}
/* Spinner-Rotation für den SvIcon-Spinner (Foundation liefert nur Skeleton-Shimmer). */
.sv-spin {
	animation: sv-create-spin 0.9s linear infinite;
}
@keyframes sv-create-spin {
	to { transform: rotate(360deg); }
}
@media (prefers-reduced-motion: reduce) {
	.sv-spin { animation: none; }
}

/* ---- Live-Stimmzettel-Vorschau (Stufe 2) -------------------------------- */
/* Zwei Spalten: links Ballot-Vorschau, rechts Zusammenfassung. */
.sv-pv-cols {
	display: grid;
	grid-template-columns: 1fr 1fr;
	gap: 14px;
	align-items: start;
}
@media (max-width: 520px) {
	.sv-pv-cols { grid-template-columns: 1fr; }
}
.sv-pv-eye {
	width: 12px;
	height: 12px;
	vertical-align: -1px;
}

/* Kopf der Vorschau */
.sv-pv-title {
	font-size: 18px;
	font-weight: 700;
	margin: 0 0 8px;
	color: var(--sv-text);
}
/* In-Vorschau-Notice kompakter als die Foundation-Notice (wie im Mockup). */
.sv-pv-note {
	margin: 0 0 12px;
	padding: 8px 10px;
	font-size: 12px;
}
.sv-pv-note .sv-ico {
	width: 16px;
	height: 16px;
}

/* Options-Karten (radio / check / ranked) — heben sich weiß von der Wanne ab. */
.sv-pv-choice {
	display: flex;
	align-items: center;
	gap: 12px;
	padding: 12px 14px;
	min-height: 52px;
	border: 1px solid var(--sv-border);
	border-radius: var(--sv-radius);
	background: var(--sv-bg);
}
.sv-pv-choice + .sv-pv-choice {
	margin-top: 8px;
}
.sv-pv-lbl {
	flex: 1;
	font-size: 14px;
	color: var(--sv-text);
}
.sv-dotc {
	width: 20px;
	height: 20px;
	border: 2px solid var(--sv-border-strong);
	flex: none;
}
.sv-dotc--radio { border-radius: 50%; }
.sv-dotc--box { border-radius: 5px; }

/* Rangnummer (auf .sv-chip.sv-chip--accent) + deaktivierte Pfeil-Enden. */
.sv-rank {
	min-width: 26px;
	justify-content: center;
}
.sv-pv-iconbtn {
	cursor: default;
}
.sv-pv-iconbtn--off {
	opacity: .4;
}

/* Widerstands-Slider (nur Optik, disabled, aber farbig belassen). */
.sv-pv-slider {
	padding: 12px 14px;
	border: 1px solid var(--sv-border);
	border-radius: var(--sv-radius);
	background: var(--sv-bg);
}
.sv-pv-slider + .sv-pv-slider {
	margin-top: 8px;
}
.sv-pv-slider-top {
	display: flex;
	justify-content: space-between;
	align-items: center;
	margin-bottom: 6px;
}
.sv-pv-sname {
	font-size: 14px;
	font-weight: 600;
	color: var(--sv-text);
}
.sv-pv-sval {
	font-size: 13px;
	font-weight: 600;
	color: var(--sv-primary);
	background: var(--sv-primary-tint);
	border-radius: var(--sv-radius-pill);
	padding: 3px 9px;
}
.sv-pv-range {
	width: 100%;
	height: 26px;
	accent-color: var(--sv-primary-el);
}
.sv-pv-range:disabled {
	opacity: 1; /* farbig belassen trotz disabled — reine Vorschau */
}
.sv-pv-ticks {
	display: flex;
	justify-content: space-between;
	font-size: 11px;
	color: var(--sv-muted);
	margin-top: 2px;
}
.sv-pv-legend {
	font-size: 12px;
	color: var(--sv-muted);
	margin: 6px 0 0;
}
.sv-pv-legend--lead {
	margin: 0 0 8px;
}

/* Konsent-Segmente (nur Optik). */
.sv-pv-consent {
	margin-bottom: 10px;
}
.sv-pv-consent:last-child {
	margin-bottom: 0;
}
.sv-pv-oname {
	font-size: 14px;
	font-weight: 600;
	margin-bottom: 5px;
	color: var(--sv-text);
}
.sv-pv-seg {
	display: flex;
	flex-wrap: wrap;
	gap: 3px;
	padding: 3px;
	background: var(--sv-surface);
	border: 1px solid var(--sv-border);
	border-radius: var(--sv-radius);
}
.sv-pv-seg__item {
	flex: 1;
	white-space: nowrap;
	display: inline-flex;
	align-items: center;
	justify-content: center;
	gap: 5px;
	min-height: 34px;
	border-radius: 6px;
	font-size: 12px;
	font-weight: 600;
	color: var(--sv-muted);
}
.sv-pv-seg__item svg {
	width: 13px;
	height: 13px;
}
.sv-pv-seg__item--on {
	background: var(--sv-bg);
	color: var(--sv-ok-text); /* grüne Zustimmung wie im echten Ballot (.sv-k-ok[aria-pressed]) */
	box-shadow: 0 1px 2px rgba(0, 0, 0, .08);
}

/* Deaktivierter Abschluss-Button (Optik greift .sv-btn[disabled] global). */
.sv-pv-submit {
	margin-top: 14px;
	width: 100%;
	justify-content: center;
}
</style>
