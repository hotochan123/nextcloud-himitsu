<template>
	<div class="sv-page" @focusin="clearOfFilters">
		<div class="sv-header">
			<h2 ref="title" tabindex="-1" class="sv-t-page">{{ t('himitsu', 'Polls') }}</h2>
			<button type="button" class="sv-btn sv-btn--primary" @click="openDialog('create', $event)">
				<SvIcon name="plus" /> {{ t('himitsu', 'Start poll') }}
			</button>
		</div>

		<!--
			Three quiet skeleton cards while loadPolls() runs, so that "No polls yet"
			never flashes up: it comes only once there is really nothing
			(!loading && polls.length === 0).
			A list that is there already stays while it is loaded again.
		-->
		<LoadFailed v-if="failed"
			class="sv-list-failed"
			:text="t('himitsu', 'The polls could not be loaded.')"
			:detail="failed.reason || (polls.length ? t('himitsu', 'The list below may be out of date.') : '')"
			:busy="loading"
			@retry="loadPolls"
			@focus-lost="$nextTick(focusTitleIfLost)" />

		<div v-if="loading && !failed && polls.length === 0" class="sv-list" aria-hidden="true">
			<div v-for="k in 3" :key="`sk-${k}`" class="sv-vote-card">
				<div class="sv-sk" style="height:15px;width:55%;margin-bottom:10px"></div>
				<div class="sv-vc-row">
					<div class="sv-sk" style="height:22px;width:120px;border-radius:999px"></div>
					<div class="sv-sk" style="height:22px;width:90px;border-radius:999px"></div>
				</div>
			</div>
		</div>

		<NcEmptyContent v-else-if="!failed && polls.length === 0"
			:name="t('himitsu', 'No polls yet')"
			:description="t('himitsu', 'Create the first secret poll for your team.')">
			<template #action>
				<button type="button" class="sv-btn sv-btn--primary" @click="openDialog('create', $event)">
					<SvIcon name="plus" /> {{ t('himitsu', 'Start poll') }}
				</button>
			</template>
		</NcEmptyContent>

		<template v-else-if="polls.length">
			<!-- Filter row: "Where do I still have to vote?" and the search in titles, both in the client only. -->
			<div ref="filters" class="sv-filterbar sv-poll-filters">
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
					<input ref="search"
						v-model="query"
						class="sv-input"
						type="text"
						:placeholder="t('himitsu', 'Search…')"
						:aria-label="t('himitsu', 'Search polls')">
					<button v-if="query" type="button" class="sv-iconbtn sv-iconbtn--plain sv-search__clear"
						:aria-label="t('himitsu', 'Clear search')" :title="t('himitsu', 'Clear search')" @click="clearSearch">
						<SvIcon name="close" />
					</button>
				</div>
			</div>

			<!-- Open: always there, as it matters most, unless a search finds only closed polls -->
			<section v-if="!onlyClosedFound" class="sv-section">
				<h3 class="sv-section__title">
					{{ t('himitsu', 'Open') }}
					<span class="sv-chip sv-chip--count">{{ openPolls.length }}</span>
				</h3>
				<ul v-if="openPolls.length" class="sv-list">
					<li v-for="poll in visibleOpen" :key="poll.id">
						<router-link :to="`/poll/${poll.id}`" class="sv-vote-card" :data-poll="poll.id">
							<p class="sv-vc-title">{{ poll.title }}</p>
							<div class="sv-vc-row">
								<span class="sv-chip sv-chip--mode"><SvIcon name="ballot" /> {{ modeLabel(poll.mode) }}</span>
								<span class="sv-chip" :class="`sv-chip--${fristOf(poll).tone}`">
									<SvIcon :name="fristOf(poll).icon" /> {{ fristOf(poll).label }}
								</span>
								<span v-if="poll.hasVoted" class="sv-chip sv-chip--ok"><SvIcon name="check" /> {{ t('himitsu', 'Voted') }}</span>
								<span v-if="poll.isOwner" class="sv-chip sv-chip--accent"><SvIcon name="users" /> {{ t('himitsu', 'By you') }}</span>
								<span v-else-if="poll.status === 'open' && !poll.hasVoted" class="sv-chip sv-chip--info"><SvIcon name="ballot" /> {{ t('himitsu', 'Open for you') }}</span>
							</div>
						</router-link>
					</li>
				</ul>
				<p v-else class="sv-section__empty">{{ queryActive ? t('himitsu', 'No matching polls.') : t('himitsu', 'No open polls.') }}</p>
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
				Closed: folds, and is folded at first. A native <details>/<summary>
				on purpose: the browser itself tells screen readers the state and
				brings the keys (Enter, Space) and the focus. So no aria-expanded
				by hand: on <summary> it is redundant and can clash with the native
				semantics. Only there when there are closed polls.
			-->
			<details v-if="closedPolls.length"
				class="sv-section sv-collapse"
				:open="closedShown"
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
						<router-link :to="`/poll/${poll.id}`" class="sv-vote-card" :data-poll="poll.id">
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

		<!-- The wizard decides whether its close button and Escape close it; while it creates a poll it has no close button -->
		<NcModal v-if="dialog === 'create'"
			:key="dialogKey"
			:show="dialogShown"
			:no-close="creating"
			class="sv-touch sv-wizard"
			size="large"
			label-id="sv-create-title"
			:set-return-focus="false"
			@update:show="$refs.wizard.leave()"
			@close="onDialogClose">
			<CreatePoll ref="wizard" @created="onCreated" @cancel="hideDialog" @busy="creating = $event" />
		</NcModal>
	</div>
</template>

<script>
import NcModal from '@nextcloud/vue/components/NcModal'
import NcEmptyContent from '@nextcloud/vue/components/NcEmptyContent'
import CreatePoll from '../components/CreatePoll.vue'
import LoadFailed from '../components/LoadFailed.vue'
import SvIcon from '../components/SvIcon.vue'
import { formatDeadline } from '../format.js'
import access from '../access.js'
import api from '../api.js'
import { dialogMixin } from '../dialog.js'
import { clearOfBar, focusIfLost, focusIsLost, noteArrival, whenKeyboardFocused } from '../keyboardFocus.js'
import { failureOf } from '../toast.js'
import { MODES, msUntilListReload } from '../pollRules.js'

const COLLAPSE_KEY = 'himitsu:closedExpanded'

// How many polls each section starts with, and how many more a button shows. In
// the client only: all of them are loaded already, just fewer are rendered, so
// that the list does not grow without end.
const OPEN_CHUNK = 8
const CLOSED_CHUNK = 5

// How the list was left for a poll: search, filter, unfolded parts, scroll position and the poll opened. Kept only in
// this page's memory, so a reload starts anew: a search that hides polls must not outlive the day.
let remembered = null

export default {
	name: 'PollList',
	components: { NcModal, NcEmptyContent, CreatePoll, LoadFailed, SvIcon },
	mixins: [dialogMixin],
	data() {
		// Folded by default, also when localStorage throws (private mode, blocked).
		let closedExpanded = false
		try {
			closedExpanded = window.localStorage.getItem(COLLAPSE_KEY) === '1'
		} catch (e) {
			closedExpanded = false
		}
		// loading = true until loadPolls() is done: the skeleton instead of a flash of the empty list.
		return {
			polls: [],
			creating: false,
			closedExpanded,
			loading: true,
			failed: null,
			filter: 'all',
			query: '',
			foldedInSearch: false,
			openCap: OPEN_CHUNK,
			closedCap: CLOSED_CHUNK,
			...remembered?.view,
		}
	},
	computed: {
		// Filter and search in titles, in the client only.
		// todo = open, not voted yet and allowed to vote (a creator need not be) · mine = created by you.
		filteredPolls() {
			const q = this.query.trim().toLowerCase()
			return this.polls.filter(p => {
				if (this.filter === 'todo' && !(p.status === 'open' && !p.hasVoted && p.isEligible)) {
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
		// Every poll the filter leaves is in exactly one group: whatever is not
		// 'open' counts as closed, so none gets lost over an unexpected status.
		openPolls() {
			return this.filteredPolls.filter(p => p.status === 'open')
		},
		closedPolls() {
			return this.filteredPolls.filter(p => p.status !== 'open')
		},
		// A search shows all it finds, not only the first ones: it has narrowed
		// the list down already.
		queryActive() {
			return this.query.trim().length > 0
		},
		// A search that finds only closed polls shows them at once, whatever the remembered fold says.
		onlyClosedFound() {
			return this.queryActive && this.openPolls.length === 0 && this.closedPolls.length > 0
		},
		closedShown() {
			return this.onlyClosedFound ? !this.foldedInSearch : this.closedExpanded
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
		// The number on the button "Show N more": never more than are left.
		openNextChunk() {
			return Math.min(OPEN_CHUNK, this.openRemaining)
		},
		closedNextChunk() {
			return Math.min(CLOSED_CHUNK, this.closedRemaining)
		},
	},
	watch: {
		// Another filter or search starts with the first N polls again.
		filter() { this.resetCaps() },
		dialogKey() { this.creating = false },
		query() {
			this.resetCaps()
			this.foldedInSearch = false
		},
	},
	beforeRouteEnter: noteArrival,
	// The browser's back button (on a phone the back gesture) with a begun draft asks as Escape does.
	beforeRouteLeave() {
		const wizard = this.$refs.wizard
		if (wizard?.holdsDraft()) {
			wizard.leave()
			return false
		}
	},
	async created() {
		// where to go back to once the list is there; null = nowhere (any more)
		this.place = remembered?.place ?? null
		await this.loadPolls()
	},
	beforeUnmount() {
		this.left = true
		const { filter, query, foldedInSearch, openCap, closedCap, closedExpanded } = this
		remembered = {
			view: { filter, query, foldedInSearch, openCap, closedCap, closedExpanded },
			place: this.place ?? { top: this.scroller().scrollTop, id: String(this.$route.params.id ?? '') },
		}
		clearTimeout(this.deadlineTimer)
	},
	methods: {
		// What the keyboard focus reaches in the list, below the filter bar, scrolls out from under it.
		clearOfFilters({ target }) {
			whenKeyboardFocused(target, () => {
				const bar = this.$refs.filters
				if (bar && bar.compareDocumentPosition(target) & Node.DOCUMENT_POSITION_FOLLOWING) {
					clearOfBar(target, bar, { covered: (box, over) => box.top < over.bottom, block: 'start', gap: 12 })
				}
			})
		},
		// Asked by the user (opening the page, a new poll, "Try again"): a failure is said.
		async loadPolls() {
			const load = this.latestLoad = Symbol('load')
			this.loading = true
			try {
				await this.fetchPolls()
			} catch (e) {
				// without access there is no list to try again for, also not behind the open wizard
				if (load === this.latestLoad && !access.lost) {
					this.failed = failureOf(e)
					if (this.arrived) {
						this.focusTitleIfLost()
					}
				}
			} finally {
				if (load === this.latestLoad) {
					this.loading = false
				}
			}
		},
		// Only the answer to the latest request counts, so a slow older one never takes back a poll just created.
		async fetchPolls() {
			clearTimeout(this.deadlineTimer)
			const request = this.latestRequest = Symbol('request')
			try {
				const { data } = await api.listPolls()
				if (request === this.latestRequest) {
					this.polls = data
					this.failed = null
					this.$nextTick(this.goBackToPlace)
				}
			} finally {
				if (request === this.latestRequest) {
					this.watchDeadlines()
				}
			}
		},
		// What scrolls the list: Nextcloud's content area, or the page itself.
		scroller() {
			for (let el = this.$el.parentElement; el; el = el.parentElement) {
				if (/auto|scroll/.test(getComputedStyle(el).overflowY)) {
					return el
				}
			}
			return document.scrollingElement
		},
		// Back from a poll: the list stands where it was left, with the keyboard focus on the poll that was opened.
		goBackToPlace() {
			const place = this.place
			this.place = null
			if (!place || this.left) {
				if (this.arrived) {
					this.focusTitleIfLost()
				}
				this.arrived = false
				return
			}
			this.arrived = false
			this.scroller().scrollTop = place.top
			focusIfLost(this.cardOf(place.id) ?? this.$refs.title)
		},
		cardOf(id) {
			return [...this.$el.querySelectorAll('[data-poll]')].find(el => el.dataset.poll === String(id))
		},
		// "Try again" went away with the focus. Runs after goBackToPlace, whose choice of a poll stays.
		focusTitleIfLost() {
			focusIfLost(this.$refs.title)
		},
		clearSearch() {
			this.query = ''
			this.$refs.search.focus()
		},
		// A list left open past a deadline: load it again then, so the poll moves to "Closed". Asked by the timer, not by
		// the user: nothing flickers, and a failed try says nothing and is repeated.
		watchDeadlines() {
			const ms = this.left ? null : msUntilListReload(this.polls, Date.now())
			if (ms !== null) {
				this.deadlineTimer = setTimeout(() => this.fetchPolls().catch(() => {}), ms)
			}
		},
		async onCreated() {
			this.hideDialog()
			await this.loadPolls()
			await this.$nextTick()
			// The button of the empty list went away with the first poll: on to that poll.
			if (!this.left && focusIsLost('.sv-wizard')) {
				;(this.$el.querySelector('[data-poll]') ?? this.$refs.title)?.focus()
			}
		},
		onClosedToggle(event) {
			// The state is the browser's; it is read back into the component
			// and localStorage.
			const open = event.target.open
			if (open === this.closedShown) {
				// opened or folded by the page itself, no choice to remember
				return
			}
			if (this.onlyClosedFound) {
				this.foldedInSearch = !open
				return
			}
			this.closedExpanded = open
			try {
				window.localStorage.setItem(COLLAPSE_KEY, open ? '1' : '0')
			} catch (e) {
				// no storage: the state lasts as long as the page
			}
		},
		modeLabel(mode) {
			return MODES.find(m => m.id === mode)?.label || mode
		},
		// The chip with the deadline: relative and a short date ("Closes in 2 days ·
		// 30/7") or "Closed on …". tone ('warn'/'neutral') is the colour of the chip.
		fristOf(poll) {
			return formatDeadline(poll.closesAt, poll.status, poll.closedAt)
		},
		// --- How much of a section is shown: more step by step, or all ---
		resetCaps() {
			this.openCap = OPEN_CHUNK
			this.closedCap = CLOSED_CHUNK
		},
		moreOpen(event) {
			this.showUpTo('openCap', this.openCap + OPEN_CHUNK, event)
		},
		allOpen(event) {
			this.showUpTo('openCap', Infinity, event)
		},
		moreClosed(event) {
			this.showUpTo('closedCap', this.closedCap + CLOSED_CHUNK, event)
		},
		allClosed(event) {
			this.showUpTo('closedCap', Infinity, event)
		},
		// The buttons move down or go away: the keyboard goes on at the first poll that was not there before.
		async showUpTo(cap, count, event) {
			const next = (cap === 'openCap' ? this.openPolls : this.closedPolls)[this[cap]]
			this[cap] = count
			await this.$nextTick()
			this.cardOf(next?.id)?.focus({ preventScroll: event.detail > 0 })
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
.sv-list-failed {
	margin-bottom: 16px;
}
/* Only the spacing and the sticky place of this page: the layout is that of
   .sv-filterbar in designsystem.css, which is not redefined here. Filter and
   search stay in reach however long the list below gets; background and line
   cover the cards that scroll through. */
.sv-poll-filters {
	position: sticky;
	top: 0;
	z-index: 5;
	margin-bottom: 16px;
	padding: 12px 0;
	background: var(--sv-bg);
	border-bottom: 1px solid var(--sv-border);
}

/* "Show N more" and "Show all N" below a section that shows only its first polls. */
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

/* --- Groups (open, closed) --- */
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

/* --- The section that folds (native <details>) --- */
.sv-collapse__summary {
	padding: 6px 4px;
	cursor: pointer;
	user-select: none;
	list-style: none; /* Firefox: no triangle of its own */
	border-radius: var(--sv-radius, 8px);
}
.sv-collapse__summary::-webkit-details-marker {
	display: none; /* Safari/Chrome: no triangle of their own */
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
	transform: rotate(0deg); /* folded: points to the right */
	transition: transform 0.15s ease;
}
.sv-collapse[open] .sv-collapse__chevron {
	transform: rotate(90deg); /* unfolded: points down */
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
