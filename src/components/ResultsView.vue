<template>
	<div v-if="results" class="results-view" :lang="lang">
		<h3 ref="title" tabindex="-1" class="sv-t-h2 sv-results-title">{{ t('himitsu', 'Result') }}</h3>

		<!-- Beteiligung / Mindestbeteiligung -->
		<div v-if="results.turnout" class="sv-turnout">
			<span class="sv-t-sm">
				<b class="sv-num">{{ t('himitsu', '{count} of {total}', { count: results.turnout.voted, total: results.turnout.eligible }) }}</b>
				{{ n('himitsu', 'eligible voters has voted', 'eligible voters have voted', results.turnout.voted) }} · <span class="sv-num">{{ formatRounded(results.turnout.percent) }} %</span>
			</span>
			<span v-if="results.turnout.invalid > 0" class="sv-chip sv-chip--warn sv-invalid">
				<SvIcon name="alert" />
				{{ n('himitsu', '%n invalid ballot not counted', '%n invalid ballots not counted', results.turnout.invalid) }}
			</span>
			<span v-if="results.quorum" class="sv-chip"
				:class="results.quorum.reached ? 'sv-chip--ok' : 'sv-chip--warn'">
				<SvIcon :name="results.quorum.reached ? 'check' : 'alert'" />
				{{ results.quorum.reached
					? t('himitsu', 'Minimum turnout {percent} % reached', { percent: results.quorum.percent })
					: t('himitsu', 'Minimum turnout {percent} % not reached', { percent: results.quorum.percent }) }}
			</span>
		</div>

		<!-- Verdict above the list: ranked choice (rounds follow), consent and a missed minimum turnout -->
		<div v-if="verdict && verdictFirst" class="sv-notice sv-verdict" :class="'sv-notice--' + verdict.tone">
			<SvIcon :name="verdict.icon" extra-class="sv-ico" />
			<div><b>{{ verdict.title }}</b>{{ verdict.text }}</div>
		</div>

		<!-- Einfache Wahl -->
		<div v-if="results.type === 'single_choice'">
			<div v-for="c in results.counts" :key="c.optionId" class="sv-bar-row sv-bar-row--share"
				:class="{ 'is-win': c.optionId === results.winnerOptionId }">
				<div class="sv-br-head">
					<span class="sv-br-name">
						<span class="sv-br-text" :class="{ 'has-ico': c.optionId === results.winnerOptionId }">
							<SvIcon v-if="c.optionId === results.winnerOptionId" name="check-circle" extra-class="sv-win-ico" />
							{{ c.text }}
						</span>
						<span v-if="c.optionId === results.winnerOptionId" class="sv-win-badge">
							<SvIcon name="trophy" /> {{ t('himitsu', 'Winner') }}
						</span>
						<span v-if="isTied(c.optionId)" class="sv-chip sv-chip--neutral sv-tied">
							<SvIcon name="equal" /> {{ t('himitsu', 'Tied') }}
						</span>
					</span>
					<span class="sv-br-pct sv-num">{{ shareOf(results.totalVotes, c) }}</span>
				</div>
				<div class="sv-track">
					<div class="sv-fill" :style="{ width: c.percent + '%' }" />
				</div>
			</div>
		</div>

		<!-- Mehrfachauswahl -->
		<div v-else-if="results.type === 'multiple_choice'">
			<div v-for="c in results.counts" :key="c.optionId" class="sv-bar-row sv-bar-row--share"
				:class="{ 'is-win': c.optionId === results.mostChosenOptionId }">
				<div class="sv-br-head">
					<span class="sv-br-name">
						<span class="sv-br-text">{{ c.text }}</span>
						<span v-if="c.optionId === results.mostChosenOptionId" class="sv-win-badge">
							<SvIcon name="trophy" /> {{ t('himitsu', 'Most votes') }}
						</span>
					</span>
					<span class="sv-br-pct sv-num">{{ shareOf(results.totalRespondents, c) }}</span>
				</div>
				<div class="sv-track">
					<div class="sv-fill" :style="{ width: c.percent + '%' }" />
				</div>
			</div>
			<p class="sv-hint">{{ t('himitsu', 'Bar = share of participants who chose the option. Several choices possible.') }} {{ sharedMostVotes(results) }}</p>
		</div>

		<!-- Widerstand -->
		<div v-else-if="results.type === 'resistance'">
			<div v-for="o in results.options" :key="o.optionId" class="sv-bar-row"
				:class="{ 'is-win': o.optionId === results.winnerOptionId }">
				<div class="sv-br-head">
					<span class="sv-br-name">
						<span class="sv-br-text" :class="{ 'has-ico': o.optionId === results.winnerOptionId }">
							<SvIcon v-if="o.optionId === results.winnerOptionId" name="check-circle" extra-class="sv-win-ico" />
							{{ o.text }}
						</span>
						<span v-if="o.optionId === results.winnerOptionId" class="sv-win-badge">
							<SvIcon name="trophy" /> {{ t('himitsu', 'lowest') }}
						</span>
						<span v-if="isTied(o.optionId)" class="sv-chip sv-chip--neutral sv-tied">
							<SvIcon name="equal" /> {{ t('himitsu', 'Tied') }}
						</span>
					</span>
					<span class="sv-br-pct sv-num">Ø {{ resVal(o.averageResistance) }}</span>
				</div>
				<div class="sv-track">
					<div class="sv-fill" :style="{ width: resWidth(o.averageResistance) + '%' }" />
				</div>
			</div>
			<p class="sv-hint">{{ t('himitsu', 'Bar = average resistance on the 0–10 scale. Short = little resistance.') }}</p>
		</div>

		<!-- Konsent -->
		<div v-else-if="results.type === 'consent'" class="sv-consent">
			<div v-for="o in results.options" :key="o.optionId" class="sv-consent-item">
				<div class="sv-consent-head">
					<span class="sv-t-h3">{{ o.text }}</span>
					<span v-if="o.responses === 0" class="sv-chip sv-chip--neutral">
						<SvIcon name="minus" /> {{ t('himitsu', 'No responses') }}
					</span>
					<span v-else-if="!undecided" class="sv-chip" :class="o.passed ? 'sv-chip--ok' : 'sv-chip--bad'">
						<SvIcon :name="o.passed ? 'check' : 'block'" />
						{{ o.passed ? t('himitsu', 'Passed') : t('himitsu', 'Blocked') }}
					</span>
				</div>
				<div class="sv-kbar">
					<span class="sv-s-ok" :style="{ flexGrow: o.yes }" />
					<span class="sv-s-warn" :style="{ flexGrow: o.reservation }" />
					<span class="sv-s-bad" :style="{ flexGrow: o.objection }" />
				</div>
				<div class="sv-klegend">
					<span><i :style="{ background: 'var(--sv-ok-solid)' }" />{{ n('himitsu', '%n agrees', '%n agree', o.yes) }}</span>
					<span><i :style="{ background: 'var(--sv-warn-solid)' }" />{{ n('himitsu', '%n concern', '%n concerns', o.reservation) }}</span>
					<span><i :style="{ background: 'var(--sv-bad-solid)' }" />{{ n('himitsu', '%n objection', '%n objections', o.objection) }}</span>
				</div>
			</div>
			<p v-if="!undecided" class="sv-hint">{{ t('himitsu', 'A single objection blocks the option.') }}</p>
		</div>

		<!-- Rangfolge (Instant-Runoff) -->
		<div v-else-if="results.type === 'ranked_choice'">
			<div v-for="(round, i) in results.rounds" :key="i" class="sv-round">
				<h4 class="sv-t-h3 sv-round__title">{{ t('himitsu', 'Round {number}', { number: i + 1 }) }}</h4>
				<div v-for="c in round.counts" :key="c.optionId" class="sv-bar-row sv-bar-row--share"
					:class="{ 'is-win': isRankedWinner(i, c.optionId) }">
					<div class="sv-br-head">
						<span class="sv-br-name">
							<span class="sv-br-text" :class="{ 'has-ico': isRankedWinner(i, c.optionId) }">
								<SvIcon v-if="isRankedWinner(i, c.optionId)" name="check-circle" extra-class="sv-win-ico" />
								{{ c.text }}
							</span>
						</span>
						<span class="sv-br-pct sv-num">{{ shareOf(round.totalVotes, c) }}</span>
					</div>
					<div class="sv-track">
						<div class="sv-fill" :style="{ width: c.percent + '%' }" />
					</div>
				</div>
				<p v-if="roundSentence(round)" class="sv-round__out">{{ roundSentence(round) }}</p>
			</div>
		</div>

		<!-- Verdict below the bars -->
		<div v-if="verdict && !verdictFirst" class="sv-notice sv-verdict" :class="'sv-notice--' + verdict.tone">
			<SvIcon :name="verdict.icon" extra-class="sv-ico" />
			<div><b>{{ verdict.title }}</b>{{ verdict.text }}</div>
		</div>
	</div>
</template>

<script>
import SvIcon from './SvIcon.vue'
import { languageTag } from '../l10n.js'
import { formatRounded, isTied, isUndecided, resultVerdict, roundSentence, sharedMostVotes, shareOf } from '../resultVerdict.js'

export default {
	name: 'ResultsView',
	components: { SvIcon },
	props: {
		results: { type: Object, default: null },
		mode: { type: String, required: true },
	},
	data() {
		return {
			// the account language: the browser hyphenates option texts in it
			lang: languageTag(),
		}
	},
	computed: {
		// What the server decided, in words; null = no overall verdict.
		verdict() {
			return this.results ? resultVerdict(this.results) : null
		},
		verdictFirst() {
			return this.undecided || ['ranked_choice', 'consent'].includes(this.results.type)
		},
		undecided() {
			return isUndecided(this.results)
		},
	},
	methods: {
		isTied(optionId) {
			return isTied(this.results, optionId)
		},
		formatRounded,
		roundSentence,
		sharedMostVotes,
		shareOf,
		// Average resistance in the decimal style of the page locale (de: comma), null → „–".
		resVal(v) {
			if (v === null || v === undefined) return '–'
			return formatRounded(v)
		},
		// Balkenbreite Widerstand: Ø auf 0–10-Skala → Prozent (Ø × 10).
		resWidth(v) {
			if (v === null || v === undefined) return 0
			return Math.max(0, Math.min(100, Math.round(Number(v) * 10)))
		},
		isRankedWinner(roundIndex, optionId) {
			return roundIndex === this.results.rounds.length - 1
				&& optionId === this.results.winnerOptionId
		},
	},
}
</script>

<style scoped>
.sv-results-title {
	margin: 0 0 14px;
}
.sv-turnout {
	display: flex;
	align-items: center;
	flex-wrap: wrap;
	gap: 10px;
	margin: 0 0 18px;
}
/* number and % stay on one line */
.sv-turnout .sv-num {
	white-space: nowrap;
}
.sv-turnout b {
	color: var(--sv-text);
}
.sv-verdict {
	margin-top: 14px;
}
.sv-verdict + div {
	margin-top: 16px;
}
/* the name beside it is bold; the chip looks like the other chips */
.sv-tied {
	font-weight: 400;
}
.sv-win-ico {
	color: var(--sv-ok-text);
}
.sv-consent-item {
	margin-bottom: 16px;
}
.sv-consent-head {
	display: flex;
	justify-content: space-between;
	align-items: center;
	flex-wrap: wrap;
	gap: 4px 10px;
	margin-bottom: 6px;
}
.sv-round__title {
	margin: 16px 0 8px;
}
.sv-round__out {
	margin: 0;
	font-size: var(--sv-fs-sm);
	color: var(--sv-muted);
}
</style>
