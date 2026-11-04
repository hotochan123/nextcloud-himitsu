<template>
	<div v-if="results" class="results-view">
		<h3 class="sv-t-h2 sv-results-title">{{ t('himitsu', 'Result') }}</h3>

		<!-- Beteiligung / Mindestbeteiligung -->
		<div v-if="results.turnout" class="sv-turnout">
			<span class="sv-t-sm">
				<b class="sv-num">{{ results.turnout.voted }} / {{ results.turnout.eligible }}</b>
				{{ t('himitsu', 'eligible voters have voted') }} · <span class="sv-num">{{ results.turnout.percent }} %</span>
			</span>
			<span v-if="results.quorum" class="sv-chip"
				:class="results.quorum.reached ? 'sv-chip--ok' : 'sv-chip--warn'">
				<SvIcon :name="results.quorum.reached ? 'check' : 'alert'" />
				{{ results.quorum.reached
					? t('himitsu', 'Minimum turnout {percent} % reached', { percent: results.quorum.percent })
					: t('himitsu', 'Minimum turnout {percent} % not reached', { percent: results.quorum.percent }) }}
			</span>
		</div>

		<!-- Einfache Wahl -->
		<div v-if="results.type === 'single_choice'">
			<div v-for="c in results.counts" :key="c.optionId" class="sv-bar-row"
				:class="{ 'is-win': c.optionId === results.winnerOptionId }">
				<div class="sv-br-head">
					<span class="sv-br-name">
						<SvIcon v-if="c.optionId === results.winnerOptionId" name="check-circle" extra-class="sv-win-ico" />
						{{ c.text }}
						<span v-if="c.optionId === results.winnerOptionId" class="sv-win-badge">
							<SvIcon name="trophy" /> {{ t('himitsu', 'Winner') }}
						</span>
					</span>
					<span class="sv-br-pct sv-num">{{ sharePct(c.count, results.counts) }} %</span>
				</div>
				<div class="sv-track">
					<div class="sv-fill" :style="{ width: sharePct(c.count, results.counts) + '%' }" />
				</div>
			</div>
			<div v-if="results.winnerOptionId" class="sv-notice sv-verdict"
				:class="results.passed ? 'sv-notice--info' : 'sv-notice--error'">
				<SvIcon :name="results.passed ? 'check-circle' : 'alert'" extra-class="sv-ico" />
				<div>
					<b>{{ results.passed ? t('himitsu', 'Passed') : t('himitsu', 'Rejected') }}</b>
					{{ results.passed
						? t('himitsu', '“{option}” has {percent} % of all votes cast.', { option: winnerText(results.counts, results.winnerOptionId), percent: results.winnerPercent })
						: t('himitsu', '“{option}” has {percent} % of all votes cast — the required threshold was not reached.', { option: winnerText(results.counts, results.winnerOptionId), percent: results.winnerPercent }) }}
				</div>
			</div>
		</div>

		<!-- Mehrfachauswahl -->
		<div v-else-if="results.type === 'multiple_choice'">
			<div v-for="c in results.counts" :key="c.optionId" class="sv-bar-row">
				<div class="sv-br-head">
					<span class="sv-br-name">{{ c.text }}</span>
					<span class="sv-br-pct sv-num">{{ sharePct(c.count, results.counts) }} %</span>
				</div>
				<div class="sv-track">
					<div class="sv-fill" :style="{ width: sharePct(c.count, results.counts) + '%' }" />
				</div>
			</div>
			<p class="sv-hint">{{ t('himitsu', 'Bar = share of all votes cast. Several choices possible.') }}</p>
		</div>

		<!-- Widerstand -->
		<div v-else-if="results.type === 'resistance'">
			<div v-for="o in results.options" :key="o.optionId" class="sv-bar-row"
				:class="{ 'is-win': o.optionId === resistanceWinnerId }">
				<div class="sv-br-head">
					<span class="sv-br-name">
						<SvIcon v-if="o.optionId === resistanceWinnerId" name="check-circle" extra-class="sv-win-ico" />
						{{ o.text }}
						<span v-if="o.optionId === resistanceWinnerId" class="sv-win-badge">
							<SvIcon name="trophy" /> {{ t('himitsu', 'lowest') }}
						</span>
					</span>
					<span class="sv-br-pct sv-num">Ø {{ resVal(o.averageResistance) }}</span>
				</div>
				<div class="sv-track">
					<div class="sv-fill" :style="{ width: resWidth(o.averageResistance) + '%' }" />
				</div>
			</div>
			<p class="sv-hint">{{ t('himitsu', 'Bar = average resistance on the 0–10 scale. Short = little resistance.') }}</p>
			<div v-if="resistanceWinner" class="sv-notice sv-verdict"
				:class="resistanceWinner.passed ? 'sv-notice--info' : 'sv-notice--error'">
				<SvIcon :name="resistanceWinner.passed ? 'check-circle' : 'alert'" extra-class="sv-ico" />
				<div>
					<b>{{ resistanceWinner.passed ? t('himitsu', 'Passed') : t('himitsu', 'No proposal passed') }}</b>
					{{ resistanceWinner.passed
						? t('himitsu', '“{option}” has the lowest resistance with an average of {average}.', { option: resistanceWinner.text, average: resVal(resistanceWinner.averageResistance) })
						: t('himitsu', 'Even “{option}” is above the threshold with an average of {average}.', { option: resistanceWinner.text, average: resVal(resistanceWinner.averageResistance) }) }}
				</div>
			</div>
		</div>

		<!-- Konsent -->
		<div v-else-if="results.type === 'consent'" class="sv-consent">
			<div v-for="o in results.options" :key="o.optionId" class="sv-consent-item">
				<div class="sv-consent-head">
					<span class="sv-t-h3">{{ o.text }}</span>
					<span class="sv-chip" :class="o.passed ? 'sv-chip--ok' : 'sv-chip--bad'">
						<SvIcon :name="o.passed ? 'check' : 'block'" />
						{{ o.passed ? t('himitsu', 'Passed') : t('himitsu', 'Blocked') }}
					</span>
				</div>
				<div class="sv-kbar">
					<span class="sv-s-ok" :style="{ width: consentPct(o.yes, o) + '%' }" />
					<span class="sv-s-warn" :style="{ width: consentPct(o.reservation, o) + '%' }" />
					<span class="sv-s-bad" :style="{ width: consentPct(o.objection, o) + '%' }" />
				</div>
				<div class="sv-klegend">
					<span><i :style="{ background: 'var(--sv-ok-solid)' }" />{{ t('himitsu', '{count} agree', { count: o.yes }) }}</span>
					<span><i :style="{ background: 'var(--sv-warn-solid)' }" />{{ t('himitsu', '{count} concerns', { count: o.reservation }) }}</span>
					<span><i :style="{ background: 'var(--sv-bad-solid)' }" />{{ t('himitsu', '{count} objection', { count: o.objection }) }}</span>
				</div>
			</div>
			<p class="sv-hint">{{ t('himitsu', 'A single objection blocks the option.') }}</p>
		</div>

		<!-- Rangfolge (Instant-Runoff) -->
		<div v-else-if="results.type === 'ranked_choice'">
			<div v-if="results.winnerOptionId" class="sv-notice sv-notice--info sv-verdict">
				<SvIcon name="check-circle" extra-class="sv-ico" />
				<div>
					<b>{{ t('himitsu', 'Winner (instant runoff)') }}</b>
					{{ n('himitsu', '“{option}” wins after %n round.', '“{option}” wins after %n rounds.', results.rounds.length, { option: winnerTextRanked(results.winnerOptionId) }) }}
				</div>
			</div>
			<div v-for="(round, i) in results.rounds" :key="i" class="sv-round">
				<h4 class="sv-t-h3 sv-round__title">{{ t('himitsu', 'Round {number}', { number: i + 1 }) }}</h4>
				<div v-for="c in round.counts" :key="c.optionId" class="sv-bar-row"
					:class="{ 'is-win': isRankedWinner(i, c.optionId) }">
					<div class="sv-br-head">
						<span class="sv-br-name">
							<SvIcon v-if="isRankedWinner(i, c.optionId)" name="check-circle" extra-class="sv-win-ico" />
							{{ c.text }}
						</span>
						<span class="sv-br-pct sv-num">{{ sharePct(c.count, round.counts) }} %</span>
					</div>
					<div class="sv-track">
						<div class="sv-fill" :style="{ width: sharePct(c.count, round.counts) + '%' }" />
					</div>
				</div>
			</div>
		</div>
	</div>
</template>

<script>
import { getCanonicalLocale } from '@nextcloud/l10n'
import SvIcon from './SvIcon.vue'

export default {
	name: 'ResultsView',
	components: { SvIcon },
	props: {
		results: { type: Object, default: null },
		mode: { type: String, required: true },
	},
	computed: {
		// Anzeige-Markierung: Option mit dem geringsten Ø-Widerstand (null wird ignoriert).
		resistanceWinnerId() {
			if (!this.results || this.results.type !== 'resistance' || !Array.isArray(this.results.options)) {
				return null
			}
			let best = null
			for (const o of this.results.options) {
				const v = o.averageResistance
				if (v === null || v === undefined) continue
				if (best === null || v < best.v) best = { id: o.optionId, v }
			}
			return best ? best.id : null
		},
		resistanceWinner() {
			if (this.resistanceWinnerId === null || this.resistanceWinnerId === undefined) return null
			return this.results.options.find(o => o.optionId === this.resistanceWinnerId) ?? null
		},
	},
	methods: {
		// Balken auf Gesamtstimmen normiert (Anteil an allen abgegebenen Stimmen).
		sharePct(count, list) {
			const total = list.reduce((s, x) => s + (x.count || 0), 0)
			if (!total) return 0
			return Math.round(((count || 0) / total) * 100)
		},
		// Average resistance in the decimal style of the page locale (de: comma), null → „–".
		resVal(v) {
			if (v === null || v === undefined) return '–'
			return new Intl.NumberFormat(getCanonicalLocale(), { maximumFractionDigits: 2 }).format(Number(v))
		},
		// Balkenbreite Widerstand: Ø auf 0–10-Skala → Prozent (Ø × 10).
		resWidth(v) {
			if (v === null || v === undefined) return 0
			return Math.max(0, Math.min(100, Math.round(Number(v) * 10)))
		},
		// Segmentbreite Konsent: Anteil eines Zählers an der Summe der Stimmen der Option.
		consentPct(value, o) {
			const total = (o.yes || 0) + (o.reservation || 0) + (o.objection || 0)
			if (!total) return 0
			return Math.round(((value || 0) / total) * 100)
		},
		isRankedWinner(roundIndex, optionId) {
			return roundIndex === this.results.rounds.length - 1
				&& optionId === this.results.winnerOptionId
		},
		winnerText(counts, id) {
			return counts.find(c => c.optionId === id)?.text ?? ''
		},
		winnerTextRanked(id) {
			const last = this.results.rounds[this.results.rounds.length - 1]
			return last?.counts.find(c => c.optionId === id)?.text ?? ''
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
.sv-turnout b {
	color: var(--sv-text);
}
.sv-verdict {
	margin-top: 14px;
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
	gap: 10px;
	margin-bottom: 6px;
}
.sv-round__title {
	margin: 16px 0 8px;
}
</style>
