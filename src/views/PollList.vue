<template>
	<div class="sv-page">
		<div class="sv-header">
			<h2 class="sv-t-page">{{ t('himitsu', 'Polls') }}</h2>
			<button type="button" class="sv-btn sv-btn--primary" @click="openDialog('create')">
				<SvIcon name="plus" /> {{ t('himitsu', 'Start poll') }}
			</button>
		</div>

		<!--
			Ladezustand statt Leer-Blitz: solange loadPolls() läuft, überbrücken
			drei ruhige Skeleton-Karten. Der Empty-State erscheint erst, wenn
			wirklich nichts da ist (!loading && polls.length === 0).
		-->
		<div v-if="loading" class="sv-list" aria-hidden="true">
			<div v-for="k in 3" :key="`sk-${k}`" class="sv-vote-card">
				<div class="sv-sk" style="height:15px;width:55%;margin-bottom:10px"></div>
				<div class="sv-vc-row">
					<div class="sv-sk" style="height:22px;width:120px;border-radius:999px"></div>
					<div class="sv-sk" style="height:22px;width:90px;border-radius:999px"></div>
				</div>
			</div>
		</div>

		<NcEmptyContent v-else-if="polls.length === 0"
			:name="t('himitsu', 'No polls yet')"
			:description="t('himitsu', 'Create the first secret poll for your team.')">
			<template #action>
				<NcButton variant="primary" @click="openDialog('create')">{{ t('himitsu', 'Start poll') }}</NcButton>
			</template>
		</NcEmptyContent>

		<template v-else>
			<!-- Filterzeile: „Wo muss ich noch abstimmen?" + Titelsuche (rein clientseitig). -->
			<div class="sv-filterbar sv-poll-filters">
				<div class="sv-seg sv-seg--filter" role="group" :aria-label="t('himitsu', 'Filter the list')">
					<button type="button" :aria-pressed="filter === 'all' ? 'true' : 'false'" @click="filter = 'all'">{{ t('himitsu', 'All') }}</button>
					<button type="button" :aria-pressed="filter === 'todo' ? 'true' : 'false'" @click="filter = 'todo'">
						<SvIcon name="ballot" /> {{ t('himitsu', 'Open for you') }}
					</button>
					<button type="button" :aria-pressed="filter === 'mine' ? 'true' : 'false'" @click="filter = 'mine'">
						<SvIcon name="users" /> {{ t('himitsu', 'By you') }}
					</button>
				</div>
				<div class="sv-search">
					<SvIcon name="search" />
					<input v-model="query"
						class="sv-input"
						type="text"
						:placeholder="t('himitsu', 'Search…')"
						:aria-label="t('himitsu', 'Search polls')">
				</div>
			</div>

			<!-- Offen: immer sichtbar (Primärfokus) -->
			<section class="sv-section">
				<h3 class="sv-section__title">
					{{ t('himitsu', 'Open') }}
					<span class="sv-chip sv-chip--count">{{ openPolls.length }}</span>
				</h3>
				<ul v-if="openPolls.length" class="sv-list">
					<li v-for="poll in visibleOpen" :key="poll.id">
						<router-link :to="`/poll/${poll.id}`" class="sv-vote-card">
							<p class="sv-vc-title">{{ poll.title }}</p>
							<div class="sv-vc-row">
								<span class="sv-chip sv-chip--mode"><SvIcon name="ballot" /> {{ modeLabel(poll.mode) }}</span>
								<span class="sv-chip" :class="`sv-chip--${fristOf(poll).tone}`">
									<SvIcon :name="fristOf(poll).icon" /> {{ fristOf(poll).label }}
								</span>
								<span v-if="poll.hasVoted" class="sv-chip sv-chip--ok"><SvIcon name="check" /> {{ t('himitsu', 'Voted') }}</span>
								<span v-if="poll.hideResults" class="sv-chip sv-chip--lock"><SvIcon name="eye-off" /> {{ t('himitsu', 'Results hidden') }}</span>
								<span v-if="poll.isOwner" class="sv-chip sv-chip--accent"><SvIcon name="users" /> {{ t('himitsu', 'By you') }}</span>
								<span v-else-if="poll.status === 'open' && !poll.hasVoted" class="sv-chip sv-chip--info"><SvIcon name="ballot" /> {{ t('himitsu', 'Open for you') }}</span>
							</div>
						</router-link>
					</li>
				</ul>
				<p v-else class="sv-section__empty">{{ t('himitsu', 'No open polls.') }}</p>
				<div v-if="openRemaining" class="sv-more">
					<button type="button" class="sv-btn sv-btn--secondary" @click="moreOpen">
						{{ t('himitsu', 'Show {count} more', { count: openNextChunk }) }}
					</button>
					<button v-if="openRemaining > openNextChunk" type="button" class="sv-btn sv-btn--tertiary" @click="allOpen">
						{{ t('himitsu', 'Show all {count}', { count: openPolls.length }) }}
					</button>
				</div>
			</section>

			<!--
				Abgeschlossen: einklappbar, standardmäßig zugeklappt.
				Bewusst als natives <details>/<summary>: der Browser liefert den
				aufgeklappt/zugeklappt-Zustand für Screenreader, Tastaturbedienung
				(Enter/Leertaste) und den Fokus von Haus aus. Deshalb wird KEIN
				manuelles aria-expanded gesetzt – auf <summary> wäre es redundant
				und kann mit der nativen Semantik kollidieren. Wird nur gerendert,
				wenn es abgeschlossene Abstimmungen gibt (kein leeres Ausklappelement).
			-->
			<details v-if="closedPolls.length"
				class="sv-section sv-collapse"
				:open="closedExpanded"
				@toggle="onClosedToggle">
				<summary class="sv-collapse__summary">
					<h3 class="sv-section__title">
						<svg class="sv-collapse__chevron"
							width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
							<path fill="currentColor" d="M8.59 16.59 13.17 12 8.59 7.41 10 6l6 6-6 6z" />
						</svg>
						{{ t('himitsu', 'Closed polls') }}
						<span class="sv-chip sv-chip--count">{{ closedPolls.length }}</span>
					</h3>
				</summary>
				<ul class="sv-list sv-collapse__body">
					<li v-for="poll in visibleClosed" :key="poll.id">
						<router-link :to="`/poll/${poll.id}`" class="sv-vote-card">
							<p class="sv-vc-title">{{ poll.title }}</p>
							<div class="sv-vc-row">
								<span class="sv-chip sv-chip--mode"><SvIcon name="ballot" /> {{ modeLabel(poll.mode) }}</span>
								<span class="sv-chip" :class="`sv-chip--${fristOf(poll).tone}`">
									<SvIcon :name="fristOf(poll).icon" /> {{ fristOf(poll).label }}
								</span>
								<span v-if="poll.hasVoted" class="sv-chip sv-chip--ok"><SvIcon name="check" /> {{ t('himitsu', 'Voted') }}</span>
								<span v-if="poll.isOwner" class="sv-chip sv-chip--accent"><SvIcon name="users" /> {{ t('himitsu', 'By you') }}</span>
							</div>
						</router-link>
					</li>
				</ul>
				<div v-if="closedRemaining" class="sv-more sv-more--closed">
					<button type="button" class="sv-btn sv-btn--secondary" @click="moreClosed">
						{{ t('himitsu', 'Show {count} more', { count: closedNextChunk }) }}
					</button>
					<button v-if="closedRemaining > closedNextChunk" type="button" class="sv-btn sv-btn--tertiary" @click="allClosed">
						{{ t('himitsu', 'Show all {count}', { count: closedPolls.length }) }}
					</button>
				</div>
			</details>
		</template>

		<NcModal v-if="dialog === 'create'" v-model:show="dialogShown" size="large" label-id="sv-create-title" @close="onDialogClose">
			<CreatePoll @created="onCreated" @cancel="hideDialog" />
		</NcModal>
	</div>
</template>

<script>
import NcButton from '@nextcloud/vue/components/NcButton'
import NcModal from '@nextcloud/vue/components/NcModal'
import NcEmptyContent from '@nextcloud/vue/components/NcEmptyContent'
import CreatePoll from '../components/CreatePoll.vue'
import SvIcon from '../components/SvIcon.vue'
import { formatDeadline } from '../format.js'
import api from '../api.js'
import { dialogMixin } from '../dialog.js'
import { MODES } from '../pollRules.js'

const COLLAPSE_KEY = 'himitsu:closedExpanded'

// Startanzahl je Sektion = zugleich Schrittweite fürs Nachladen. Rein
// clientseitig: die Daten sind bereits vollständig geladen, wir rendern nur
// weniger DOM, damit Liste und Scrollbereich nicht ins Endlose wachsen.
const OPEN_CHUNK = 8
const CLOSED_CHUNK = 5

export default {
	name: 'PollList',
	components: { NcButton, NcModal, NcEmptyContent, CreatePoll, SvIcon },
	mixins: [dialogMixin],
	data() {
		// Default: eingeklappt. localStorage kann in Privat-Modus/gesperrt
		// werfen -> im Fehlerfall bleibt es beim Standard (zugeklappt).
		let closedExpanded = false
		try {
			closedExpanded = window.localStorage.getItem(COLLAPSE_KEY) === '1'
		} catch (e) {
			closedExpanded = false
		}
		// loading = true bis loadPolls() aufgelöst ist -> Skeleton statt Leer-Blitz.
		return { polls: [], closedExpanded, loading: true, filter: 'all', query: '', openCap: OPEN_CHUNK, closedCap: CLOSED_CHUNK }
	},
	computed: {
		// Rein clientseitiger Vorfilter (keine API-Änderung): Segment + Titelsuche.
		// todo = offen & noch nicht abgestimmt · mine = von dir angelegt.
		filteredPolls() {
			const q = this.query.trim().toLowerCase()
			return this.polls.filter(p => {
				if (this.filter === 'todo' && !(p.status === 'open' && !p.hasVoted)) {
					return false
				}
				if (this.filter === 'mine' && !p.isOwner) {
					return false
				}
				if (q && !(p.title || '').toLowerCase().includes(q)) {
					return false
				}
				return true
			})
		},
		// Partition über status: jede (gefilterte) Abstimmung landet in genau
		// einer Gruppe. 'open' = offen, alles andere (inkl. 'closed') =
		// abgeschlossen, damit keine Abstimmung bei unerwartetem Status verschwindet.
		openPolls() {
			return this.filteredPolls.filter(p => p.status === 'open')
		},
		closedPolls() {
			return this.filteredPolls.filter(p => p.status !== 'open')
		},
		// Aktive Suche hebt die Deckelung auf: der Nutzer hat dann selbst schon
		// eingegrenzt, also zeigen wir alle Treffer statt einen Ausschnitt.
		queryActive() {
			return this.query.trim().length > 0
		},
		visibleOpen() {
			return this.queryActive ? this.openPolls : this.openPolls.slice(0, this.openCap)
		},
		visibleClosed() {
			return this.queryActive ? this.closedPolls : this.closedPolls.slice(0, this.closedCap)
		},
		openRemaining() {
			return this.queryActive ? 0 : Math.max(0, this.openPolls.length - this.openCap)
		},
		closedRemaining() {
			return this.queryActive ? 0 : Math.max(0, this.closedPolls.length - this.closedCap)
		},
		// Beschriftung des „Weitere N"-Buttons: nie mehr als tatsächlich übrig.
		openNextChunk() {
			return Math.min(OPEN_CHUNK, this.openRemaining)
		},
		closedNextChunk() {
			return Math.min(CLOSED_CHUNK, this.closedRemaining)
		},
	},
	watch: {
		// Filter-/Suchwechsel startet die Deckelung neu, damit man nach dem
		// Umschalten wieder oben bei N beginnt statt einen alten Cap zu erben.
		filter() { this.resetCaps() },
		query() { this.resetCaps() },
	},
	async created() {
		await this.loadPolls()
	},
	methods: {
		async loadPolls() {
			this.loading = true
			try {
				const { data } = await api.listPolls()
				this.polls = data
			} finally {
				this.loading = false
			}
		},
		async onCreated() {
			this.hideDialog()
			await this.loadPolls()
		},
		onClosedToggle(event) {
			// Der Browser besitzt den Zustand; wir lesen ihn zurück und
			// spiegeln ihn in die Komponente + localStorage.
			const open = event.target.open
			this.closedExpanded = open
			try {
				window.localStorage.setItem(COLLAPSE_KEY, open ? '1' : '0')
			} catch (e) {
				// Speicher nicht verfügbar -> Zustand nur zur Laufzeit.
			}
		},
		modeLabel(mode) {
			return MODES.find(m => m.id === mode)?.label || mode
		},
		// Frist-Chip: relativ + kurz-absolut (z. B. „Schließt in 2 Tagen · 30.7.")
		// bzw. „Geschlossen am …". tone ('warn'/'neutral') steuert die Chip-Farbe.
		fristOf(poll) {
			return formatDeadline(poll.closesAt, poll.status)
		},
		// --- Sektions-Deckelung: schrittweise mehr / alles anzeigen ---
		resetCaps() {
			this.openCap = OPEN_CHUNK
			this.closedCap = CLOSED_CHUNK
		},
		moreOpen() {
			this.openCap += OPEN_CHUNK
		},
		allOpen() {
			this.openCap = this.openPolls.length
		},
		moreClosed() {
			this.closedCap += CLOSED_CHUNK
		},
		allClosed() {
			this.closedCap = this.closedPolls.length
		},
	},
}
</script>

<style scoped>
.sv-page {
	max-width: 720px;
	margin: 0 auto;
	padding: 24px 16px 64px;
}
.sv-header {
	display: flex;
	justify-content: space-between;
	align-items: center;
	gap: 16px;
	margin-bottom: 20px;
}
/* Nur component-spezifischer Abstand + Sticky — die Foundation-Klasse
   .sv-filterbar (Layout) bleibt unangetastet, sonst würde sie redefiniert
   (Leitplanke 7/8). Sticky hält Segment + Suche beim Scrollen erreichbar,
   egal wie lang die Liste darunter wird. Hintergrund + Trennlinie decken
   die durchscrollenden Karten sauber ab. */
.sv-poll-filters {
	position: sticky;
	top: 0;
	z-index: 5;
	margin-bottom: 16px;
	padding: 12px 0;
	background: var(--sv-bg);
	border-bottom: 1px solid var(--sv-border);
}

/* „Weitere N anzeigen" / „Alle anzeigen" unter einer gedeckelten Sektion. */
.sv-more {
	display: flex;
	align-items: center;
	flex-wrap: wrap;
	gap: 10px;
	margin-top: 12px;
}
.sv-list {
	display: flex;
	flex-direction: column;
	gap: 8px;
}

/* --- Gruppen (Offen / Abgeschlossen) --- */
.sv-section {
	margin-bottom: 24px;
}
.sv-section:last-child {
	margin-bottom: 0;
}
.sv-section__title {
	display: flex;
	align-items: center;
	gap: 8px;
	margin: 0 0 10px;
	font-size: 16px;
	font-weight: 700;
	color: var(--sv-text);
}
.sv-section__empty {
	margin: 0;
	padding: 8px 2px;
	font-size: 14px;
	color: var(--sv-muted);
}

/* --- Einklappbarer Abschnitt (natives <details>) --- */
.sv-collapse__summary {
	padding: 6px 4px;
	cursor: pointer;
	user-select: none;
	list-style: none; /* Firefox: Standard-Dreieck entfernen */
	border-radius: var(--sv-radius, 8px);
}
.sv-collapse__summary::-webkit-details-marker {
	display: none; /* Safari/Chrome: Standard-Dreieck entfernen */
}
.sv-collapse__summary:hover {
	background: var(--sv-hover);
}
.sv-collapse__summary:focus-visible {
	outline: 2px solid var(--sv-primary);
	outline-offset: 2px;
}
.sv-collapse__summary .sv-section__title {
	margin: 0;
}
.sv-collapse__chevron {
	flex-shrink: 0;
	color: var(--sv-muted);
	transform: rotate(0deg); /* zugeklappt: zeigt nach rechts */
	transition: transform 0.15s ease;
}
.sv-collapse[open] .sv-collapse__chevron {
	transform: rotate(90deg); /* aufgeklappt: zeigt nach unten */
}
.sv-collapse__body {
	margin-top: 10px;
}
@media (prefers-reduced-motion: reduce) {
	.sv-collapse__chevron {
		transition: none;
	}
}
</style>
