<template>
	<p class="sv-hint sv-preview__note">
		<SvIcon name="info" /> {{ t('himitsu', 'Only for checking — nothing is saved yet. Only “Create poll” creates it for good.') }}
	</p>

	<div class="sv-pv-cols">
		<!-- Left: what eligible voters see -->
		<div role="group" aria-labelledby="sv-pv-viewlabel">
			<p id="sv-pv-viewlabel" class="sv-group-label sv-summary-label">
				<SvIcon name="eye" extra-class="sv-pv-eye" /> {{ t('himitsu', 'What eligible voters see') }}
			</p>

			<div class="sv-preview">
				<p class="sv-pv-title">{{ draft.title.trim() || '—' }}</p>
				<p v-if="draft.description.trim()" class="sv-t-body sv-pv-desc">{{ draft.description.trim() }}</p>
				<p class="sv-notice sv-notice--info sv-pv-note">
					<SvIcon name="info" extra-class="sv-ico" />
					<span v-if="mode.kind === 'slider'">
						<b>{{ mode.label }}</b>{{ t('himitsu', 'Give each option a resistance from 0 (no resistance) to 10 (veto).') }}
						<span class="sv-limit-rule">{{ resistanceRule(draft.thresholdDisplay) }}</span>
					</span>
					<span v-else><b>{{ mode.label }}</b>{{ mode.note }}</span>
				</p>

				<!-- radio: simple, absolute and two-thirds majority -->
				<div v-if="mode.kind === 'radio'" class="sv-pv-body">
					<div v-for="(text, i) in options" :key="i" class="sv-pv-choice">
						<span class="sv-dotc sv-dotc--radio" aria-hidden="true"></span>
						<span class="sv-pv-lbl">{{ text }}</span>
					</div>
				</div>

				<!-- check: multiple choice -->
				<div v-else-if="mode.kind === 'check'" class="sv-pv-body">
					<p class="sv-pv-legend sv-pv-legend--lead">{{ multiChoiceLead }}</p>
					<div v-for="(text, i) in options" :key="i" class="sv-pv-choice">
						<span class="sv-dotc sv-dotc--box" aria-hidden="true"></span>
						<span class="sv-pv-lbl">{{ text }}</span>
					</div>
				</div>

				<!-- slider: resistance poll -->
				<div v-else-if="mode.kind === 'slider'" class="sv-pv-body">
					<div v-for="(text, i) in options" :key="i" class="sv-pv-slider">
						<div class="sv-pv-slider-top">
							<span class="sv-pv-sname">{{ text }}</span>
							<span class="sv-num sv-pv-sval">– / 10</span>
						</div>
						<input class="sv-pv-range" type="range" min="0" max="10" value="0" disabled
							:aria-label="t('himitsu', 'Resistance to “{option}” (preview)', { option: text })">
						<div class="sv-pv-ticks" aria-hidden="true"><span>0</span><span>5</span><span>10</span></div>
						<p class="sv-pv-legend">{{ t('himitsu', '0 = no resistance · 10 = veto') }}</p>
					</div>
				</div>

				<!-- consent: agree, concerns or objection -->
				<div v-else-if="mode.kind === 'consent'" class="sv-pv-body">
					<div v-for="(text, i) in options" :key="i" class="sv-pv-consent">
						<div class="sv-pv-oname">{{ text }}</div>
						<div class="sv-pv-seg" role="group" :aria-label="t('himitsu', 'Consent to “{option}” (preview)', { option: text })">
							<span v-for="seg in CONSENT_ANSWERS" :key="seg.value" class="sv-pv-seg__item">
								<SvIcon :name="seg.icon" /> {{ seg.label }}
							</span>
						</div>
					</div>
				</div>

				<!-- ranked: ranked choice -->
				<div v-else-if="mode.kind === 'ranked'" class="sv-pv-body">
					<div v-for="(text, i) in options" :key="i" class="sv-pv-choice">
						<span class="sv-chip sv-chip--accent sv-rank">{{ i + 1 }}</span>
						<span class="sv-pv-lbl">{{ text }}</span>
						<span class="sv-iconbtn sv-pv-iconbtn" aria-hidden="true"
							:class="{ 'sv-pv-iconbtn--off': i === 0 }">
							<SvIcon name="up" />
						</span>
						<span class="sv-iconbtn sv-pv-iconbtn" aria-hidden="true"
							:class="{ 'sv-pv-iconbtn--off': i === options.length - 1 }">
							<SvIcon name="down" />
						</span>
					</div>
				</div>

				<!-- Only for the look: never enabled -->
				<button type="button" class="sv-btn sv-btn--primary sv-pv-submit" disabled tabindex="-1" aria-hidden="true">
					<SvIcon name="lock" /> {{ t('himitsu', 'Cast binding vote') }}
				</button>
			</div>
		</div>

		<!-- Right: the summary -->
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
</template>

<script>
import SvIcon from './SvIcon.vue'
import { t } from '../l10n.js'
import { CONSENT_ANSWERS, resistanceRule } from '../pollRules.js'
import { modeOf, multiChoiceLead, previewOptions, summaryRows } from '../wizardPreview.js'

/** Step 3 of the create wizard (CreatePoll.vue): the ballot as eligible voters will see it (VoteForm.vue), and the summary. */
export default {
	name: 'WizardPreview',
	components: { SvIcon },
	props: {
		draft: { type: Object, required: true }, // wizardDraft.js
	},
	data: () => ({ CONSENT_ANSWERS }),
	computed: {
		mode() {
			return modeOf(this.draft.mode)
		},
		options() {
			return previewOptions(this.draft.options)
		},
		multiChoiceLead() {
			return multiChoiceLead(this.draft.maxSelections, this.draft.options)
		},
		summaryRows() {
			return summaryRows(this.draft)
		},
	},
	methods: { resistanceRule },
}
</script>

<style scoped>
/* ---- Preview and summary --------------------------------- */
/* The same height with and without a symbol, so both boxes start level */
.sv-summary-label {
	display: flex;
	align-items: center;
	gap: 6px;
	min-height: 14px;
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
	grid-template-columns: fit-content(45%) 1fr; /* a long label wraps instead of squeezing the values */
	gap: 8px 16px;
	font-size: 13px;
	margin: 0;
	padding: 0;
}
/* Nextcloud's apps.css styles every dt/dd (inline-block, 12px padding, a 130px right-aligned dt): reset them here. */
.sv-summary dt,
.sv-summary dd {
	display: block;
	width: auto;
	margin: 0;
	padding: 0;
	white-space: normal;
}
.sv-summary dt {
	color: var(--sv-muted);
	text-align: start;
}
.sv-summary dd {
	font-weight: 700;
	text-align: end;
}
.sv-preview__note {
	display: flex;
	align-items: flex-start;
	gap: 6px;
	margin: 0 0 14px; /* spans both columns, so both boxes start level */
}
.sv-preview__note svg {
	flex: none;
	margin-top: 1px;
}

/* ---- Ballot preview -------------------------------- */
/* Two columns: the ballot on the left, the summary on the right. */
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
	flex: none;
}

/* Head of the preview */
.sv-pv-title {
	font-size: 18px;
	font-weight: 700;
	margin: 0 0 8px;
	color: var(--sv-text);
}
/* As .sv-desc on the poll's page */
.sv-pv-desc {
	margin: 0 0 12px;
	white-space: pre-wrap;
	color: var(--sv-muted);
}
/* More compact than the notice elsewhere. */
.sv-pv-note {
	margin: 0 0 12px;
	padding: 8px 10px;
	font-size: 12px;
}
.sv-pv-note .sv-ico {
	width: 16px;
	height: 16px;
}

/* Cards of the options (radio, check, ranked): they stand out from the ground of the preview. */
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

/* The place (on .sv-chip.sv-chip--accent), and the arrows that lead nowhere. */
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

/* Resistance slider: only for the look, disabled but in colour. */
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
	gap: 8px;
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
	white-space: nowrap;
	flex-shrink: 0;
}
.sv-pv-range {
	width: 100%;
	height: 26px;
	accent-color: var(--sv-primary-el);
}
.sv-pv-range:disabled {
	opacity: 1; /* stays in colour though disabled: only a preview */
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

/* Consent answers: only for the look. */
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

/* The locked button; its look is .sv-btn[disabled]. */
.sv-pv-submit {
	--sv-b-margin: 14px 0 0;
	width: 100%;
	justify-content: center;
}
</style>
