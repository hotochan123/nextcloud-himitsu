<template>
	<div class="vote-form">
		<!-- Einfache / absolute / Zweidrittelmehrheit: eine Option wählen -->
		<div v-if="['simple_majority', 'absolute_majority', 'two_thirds_majority'].includes(mode)" class="sv-options">
			<label v-for="opt in options" :key="opt.id" class="sv-opt">
				<input v-model="singleChoice" type="radio" :value="opt.id">
				<span class="sv-lbl">{{ opt.text }}</span>
			</label>
		</div>

		<!-- Mehrfachauswahl (mit optionaler Obergrenze) -->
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
				<input v-model="multiChoice" type="checkbox" :value="opt.id" :disabled="isOptionDisabled(opt.id)">
				<span class="sv-lbl">{{ opt.text }}</span>
				<span v-if="isOptionDisabled(opt.id)" class="sv-chip sv-chip--neutral">
					<SvIcon name="info" /> {{ t('himitsu', 'Limit reached') }}
				</span>
			</label>

			<div v-if="hasSelectionLimit && multiChoice.length >= effectiveMax" class="sv-notice sv-notice--neutral sv-limit-note">
				<SvIcon name="info" extra-class="sv-ico" />
				<div><b>{{ t('himitsu', 'Selection limit reached') }}</b>{{ t('himitsu', 'Remove a choice to pick another option.') }}</div>
			</div>
		</div>

		<!-- Widerstandsabfrage: Schieberegler 0-10 pro Option -->
		<div v-else-if="mode === 'resistance'" class="sv-options">
			<div class="sv-notice sv-notice--info sv-mode-note">
				<SvIcon name="info" extra-class="sv-ico" />
				<div><b>{{ t('himitsu', 'How the resistance poll works') }}</b>{{ t('himitsu', 'Give each option a resistance from 0 (no resistance) to 10 (veto). The option with the lowest average wins.') }}</div>
			</div>

			<div v-for="opt in options" :key="opt.id" class="sv-slider-opt">
				<div class="sv-so-top">
					<label :for="'sv-res-' + opt.id" class="sv-so-name">{{ opt.text }}</label>
					<span class="sv-so-val">{{ resistance[opt.id] }} / 10</span>
				</div>
				<input :id="'sv-res-' + opt.id" v-model.number="resistance[opt.id]" type="range" min="0" max="10"
					class="sv-range" :aria-describedby="'sv-res-leg-' + opt.id">
				<div class="sv-ticks"><span>0</span><span>5</span><span>10</span></div>
				<p :id="'sv-res-leg-' + opt.id" class="sv-legend">{{ t('himitsu', '0 = no resistance · 10 = veto') }}</p>
			</div>
		</div>

		<!-- Konsent: yes/reservation/objection pro Option -->
		<div v-else-if="mode === 'consent'" class="sv-options">
			<div class="sv-notice sv-notice--info sv-mode-note">
				<SvIcon name="block" extra-class="sv-ico" />
				<div><b>{{ t('himitsu', 'One objection blocks') }}</b>{{ t('himitsu', 'Choose for each option: agree, concerns or objection.') }}</div>
			</div>

			<fieldset v-for="opt in options" :key="opt.id" class="sv-consent-field">
				<legend>{{ opt.text }}</legend>
				<div class="sv-seg" role="group" :aria-label="t('himitsu', 'Consent to “{option}”', { option: opt.text })">
					<button type="button" class="sv-k-ok" :aria-pressed="consent[opt.id] === 'yes'"
						@click="setConsent(opt.id, 'yes')">
						<SvIcon name="check" /> {{ t('himitsu', 'Agree') }}
					</button>
					<button type="button" class="sv-k-warn" :aria-pressed="consent[opt.id] === 'reservation'"
						@click="setConsent(opt.id, 'reservation')">
						<SvIcon name="minus" /> {{ t('himitsu', 'Concerns') }}
					</button>
					<button type="button" class="sv-k-bad" :aria-pressed="consent[opt.id] === 'objection'"
						@click="setConsent(opt.id, 'objection')">
						<SvIcon name="block" /> {{ t('himitsu', 'Objection') }}
					</button>
				</div>
				<p v-if="!consent[opt.id]" class="sv-hint sv-hint--warn">
					<SvIcon name="alert" /> {{ t('himitsu', 'Please make a choice — there is no default.') }}
				</p>
			</fieldset>
		</div>

		<!-- Rangfolge: Reihenfolge per Buttons -->
		<div v-else-if="mode === 'ranked_choice'" class="sv-options">
			<div class="sv-notice sv-notice--info sv-mode-note">
				<SvIcon name="info" extra-class="sv-ico" />
				<div><b>{{ t('himitsu', 'Sort by preference') }}</b>{{ t('himitsu', 'Place 1 is your first choice. Use the arrows.') }}</div>
			</div>

			<div v-for="(id, index) in ranking" :key="id" class="sv-opt">
				<span class="sv-chip sv-chip--accent sv-rank-badge">{{ index + 1 }}</span>
				<span class="sv-lbl">{{ optionText(id) }}</span>
				<button type="button" class="sv-iconbtn" :disabled="index === 0"
					:aria-label="t('himitsu', 'Move “{option}” up', { option: optionText(id) })" :title="t('himitsu', 'up')" @click="moveUp(index)">
					<SvIcon name="up" />
				</button>
				<button type="button" class="sv-iconbtn" :disabled="index === ranking.length - 1"
					:aria-label="t('himitsu', 'Move “{option}” down', { option: optionText(id) })" :title="t('himitsu', 'down')" @click="moveDown(index)">
					<SvIcon name="down" />
				</button>
			</div>
		</div>

		<button type="button" class="sv-btn sv-btn--primary sv-submit" :disabled="!canSubmit || submitting"
			@click="openConfirm">
			<SvIcon name="lock" /> {{ t('himitsu', 'Cast binding vote') }}
		</button>

		<!-- Bestätigungs-Gate: bewusst & anonym (eigenes Overlay, kein NcModal) -->
		<div v-if="showConfirm" class="sv-backdrop" role="dialog" aria-modal="true"
			aria-labelledby="sv-confirm-title" @click.self="showConfirm = false">
			<div class="sv-dialog">
				<div class="sv-dialog__head">
					<h3 id="sv-confirm-title" class="sv-dialog__title">
						<SvIcon name="lock" /> {{ t('himitsu', 'Cast binding vote') }}
					</h3>
					<button type="button" class="sv-iconbtn sv-iconbtn--plain" :aria-label="t('himitsu', 'Close')"
						:title="t('himitsu', 'Close')" @click="showConfirm = false">
						<SvIcon name="close" />
					</button>
				</div>
				<div class="sv-dialog__body">
					{{ t('himitsu', 'Your vote is stored anonymously (a token instead of a name) and cannot be changed afterwards.') }}
				</div>
				<dl v-if="summaryRows.length" class="sv-dialog__summary">
					<dt>{{ t('himitsu', 'Your choice') }}</dt>
					<dd v-for="row in summaryRows" :key="row.key">
						{{ row.label }} — <span :class="{ 'sv-num': row.num }">{{ row.text }}</span>
					</dd>
				</dl>
				<div class="sv-dialog__actions">
					<button type="button" class="sv-btn sv-btn--secondary" :disabled="submitting"
						@click="showConfirm = false">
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
import { effectiveMax, hasSelectionLimit, canSubmitVote, buildVotePayload } from '../pollRules.js'
import { t } from '../l10n.js'

export default {
	name: 'VoteForm',
	components: { SvIcon },
	emits: ['submit'],
	props: {
		mode: { type: String, required: true },
		options: { type: Array, required: true },
		// Mehrfachauswahl: max. gleichzeitig wählbare Optionen (0 = kein Limit)
		maxSelections: { type: Number, default: 0 },
		// true, während die Elternkomponente die Stimme absendet
		submitting: { type: Boolean, default: false },
	},
	data() {
		const resistance = {}
		const consent = {}
		this.options.forEach(o => { resistance[o.id] = 0; consent[o.id] = 'yes' })
		return {
			singleChoice: null,
			multiChoice: [],
			resistance,
			consent,
			ranking: this.options.map(o => o.id),
			showConfirm: false,
		}
	},
	computed: {
		// Wirksame Obergrenze: gesetztes Limit, sonst "alle Optionen".
		effectiveMax() {
			return effectiveMax(this.maxSelections, this.options.length)
		},
		// Gibt es ein echtes Limit (kleiner als die Optionsanzahl)?
		hasSelectionLimit() {
			return hasSelectionLimit(this.maxSelections, this.options.length)
		},
		canSubmit() {
			return canSubmitVote(this.mode, this, this.maxSelections, this.options.length)
		},
		// Nicht-neutrale Eingaben für die Zusammenfassung im Bestätigungsdialog.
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
					if (this.resistance[o.id] > 0) {
						rows.push({ key: o.id, label: o.text, text: this.resistance[o.id] + ' / 10', num: true })
					}
				})
				break
			case 'consent':
				this.options.forEach(o => {
					const v = this.consent[o.id]
					if (v && v !== 'yes') {
						rows.push({ key: o.id, label: o.text, text: this.consentLabel(v), num: false })
					}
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
		showConfirm(open) {
			if (open) {
				document.addEventListener('keydown', this.onKeydown)
			} else {
				document.removeEventListener('keydown', this.onKeydown)
			}
		},
	},
	beforeUnmount() {
		document.removeEventListener('keydown', this.onKeydown)
	},
	methods: {
		optionText(id) {
			return this.options.find(o => o.id === id)?.text ?? ''
		},
		consentLabel(v) {
			return { yes: t('himitsu', 'Agree'), reservation: t('himitsu', 'Concerns'), objection: t('himitsu', 'Objection') }[v] ?? v
		},
		// Konsent-Auswahl setzen (identische Werte wie zuvor das <select>).
		setConsent(id, value) {
			this.consent[id] = value
		},
		// Nicht gewählte Optionen sperren, sobald die Obergrenze erreicht ist.
		isOptionDisabled(id) {
			if (this.mode !== 'multiple_choice') {
				return false
			}
			return this.multiChoice.length >= this.effectiveMax && !this.multiChoice.includes(id)
		},
		moveUp(i) {
			if (i === 0) return
			// Vue 2 erkennt Index-Zuweisungen an Arrays nicht -> splice() (reaktiv gewrappt)
			const item = this.ranking.splice(i, 1)[0]
			this.ranking.splice(i - 1, 0, item)
		},
		moveDown(i) {
			if (i === this.ranking.length - 1) return
			const item = this.ranking.splice(i, 1)[0]
			this.ranking.splice(i + 1, 0, item)
		},
		onKeydown(e) {
			if (e.key === 'Escape') {
				this.showConfirm = false
			}
		},
		// Client-Validierung (canSubmit) vor dem Öffnen des Bestätigungs-Gates.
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
/* Modus-Erklärung und Limit-Hinweis brauchen etwas Luft. */
.sv-mode-note {
	margin-bottom: 12px;
}
.sv-limit-note {
	margin-top: 10px;
}
/* Rang-Badge: Nummer zentriert, feste Mindestbreite. */
.sv-opt .sv-rank-badge {
	min-width: 26px;
	justify-content: center;
}
/* Konsent: Fieldset rahmt jede Option, Segmented füllt die Breite. */
.sv-consent-field {
	border: 1px solid var(--sv-border);
	border-radius: var(--sv-radius, 8px);
	padding: 10px 12px;
	margin: 0;
}
.sv-consent-field + .sv-consent-field {
	margin-top: 8px;
}
.sv-consent-field legend {
	font-size: 14px;
	font-weight: 600;
	padding: 0 4px;
}
.sv-consent-field .sv-seg {
	display: flex;
	flex-wrap: wrap;
	width: 100%;
	margin-top: 6px;
}
.sv-consent-field .sv-seg button {
	flex: 1 1 0;
	white-space: nowrap;
	justify-content: center;
}
.sv-submit {
	margin-top: 14px;
}
/* Bestätigungs-Overlay (eigenes Backdrop, kein NcModal). */
.sv-backdrop {
	position: fixed;
	inset: 0;
	background: rgba(0, 0, 0, .4);
	display: grid;
	place-items: center;
	z-index: 9000;
	padding: 16px;
}
</style>
