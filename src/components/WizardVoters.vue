<template>
	<div ref="voters" tabindex="-1" class="sv-field sv-voters sv-picker" :class="{ 'sv-picker--bad': hint }" @keydown.enter="lost || retryOnEnter($event)" @focusout="onLeft">
		<EntryPicker v-model="draft.selectedVoters"
			input-id="sv-voters"
			:input-label="t('himitsu', 'Eligible voters') + ' *'"
			:options="offered"
			:matches="matches"
			:loading="searchingPeople"
			:pending="peoplePending()"
			:outdated="peopleOutdated()"
			:missing="missing"
			:waiting="draft.sourcesLoading && !lost"
			:error="searchFault"
			:empty-text="emptyText"
			:placeholder="t('himitsu', 'Groups, teams or people …')"
			@search="onPeopleSearch"
			@open="onPeopleListOpened"
			@close="onPeopleListClosed"
			@retry="searchPeople(searchError.term)" />
		<p class="hidden-visually" role="status">{{ searchFault || hint }}</p>
		<p v-if="hint" id="sv-voters-hint" class="sv-hint sv-hint--warn">
			<SvIcon name="alert" /> {{ hint }}
		</p>
		<p v-if="!hint || tooMany" class="sv-hint">{{ t('himitsu', 'Only these people may vote and see the poll. Search for people by name.') }}</p>
		<!-- Enter on the buttons must not reach the field's own "Try again" of the people search -->
		<div v-if="draft.sourcesFailed" class="sv-voters-failed sv-sources-failed" role="alert" @keydown.enter.stop>
			<p class="sv-hint sv-hint--warn"><SvIcon name="alert" /> {{ sourcesFailedText() }}</p>
			<button ref="reload" type="button" class="sv-btn sv-btn--secondary" :aria-busy="draft.sourcesLoading ? 'true' : undefined" @click="draft.sourcesLoading || $emit('reload')">
				<SvIcon v-if="draft.sourcesLoading" name="spinner" extra-class="sv-spin" /> {{ t('himitsu', 'Try again') }}
			</button>
		</div>
		<div v-if="draft.countFailed" class="sv-voters-failed sv-count-failed" role="alert" @keydown.enter.stop>
			<p class="sv-hint sv-hint--warn"><SvIcon name="alert" /> {{ draft.countFailed }}</p>
			<button ref="recount" type="button" class="sv-btn sv-btn--secondary" :aria-busy="draft.counting ? 'true' : undefined" @click="draft.counting || $emit('recount')">
				<SvIcon v-if="draft.counting" name="spinner" extra-class="sv-spin" /> {{ t('himitsu', 'Try again') }}
			</button>
		</div>
		<p v-else-if="draft.selectedVoters.length && !tooMany && (draft.counting || draft.voterCount !== null)" class="sv-hint sv-voter-count" aria-live="polite">
			<SvIcon name="users" />
			<span v-if="draft.voterCount === null">{{ t('himitsu', 'Counting eligible voters …') }}</span>
			<span v-else>{{ n('himitsu', '%n eligible voter', '%n eligible voters', draft.voterCount) }}</span>
		</p>
		<p v-if="draft.excludedCount > 0" class="sv-hint sv-voter-excluded">
			{{ n('himitsu', '%n account does not count: disabled or without access to Himitsu.', '%n accounts do not count: disabled or without access to Himitsu.', draft.excludedCount) }}
		</p>
	</div>
</template>

<script>
import EntryPicker from './EntryPicker.vue'
import SvIcon from './SvIcon.vue'
import access from '../access.js'
import api from '../api.js'
import { n, t } from '../l10n.js'
import { describeInput, whenLeft } from '../leftText.js'
import { peopleSearch } from '../peopleSearch.js'
import { nameHas } from '../pickerOptions.js'
import { emptyListText, sourcesFailedText, sourcesMissing, voterOptions } from '../voterList.js'
import { votersExcess } from '../wizardHints.js'

const people = peopleSearch(async (term) => {
	const { data } = await api.searchPeople(term)
	return data.map(p => ({ id: p.id, type: 'user', name: p.label, label: p.label }))
})

/**
 * The field "Eligible voters" of the create wizard: picks groups, Circles and people, and says how many may vote, what
 * failed and what is wrong. CreatePoll.vue loads and counts (voterList.js), because the answers may come in another step.
 */
export default {
	name: 'WizardVoters',
	components: { EntryPicker, SvIcon },
	mixins: [people],
	props: {
		draft: { type: Object, required: true }, // wizardDraft.js; the field writes into it
		hint: { type: String, required: true }, // what is wrong with the field, '' = nothing
	},
	// left: the field was really left; reload, recount: "Try again"
	emits: ['left', 'reload', 'recount'],
	data() {
		return {
			peopleFirst: false, // the own groups came while people found stood in the list: these keep their place above them
		}
	},
	computed: {
		lost: () => access.lost,
		tooMany() {
			return votersExcess(this.draft) > 0
		},
		searchFault() {
			return this.searchError && !this.lost ? this.searchError.text : ''
		},
		missing() {
			return sourcesMissing(this.draft, this.lost)
		},
		offered() {
			return voterOptions(this.draft.sourceOptions, this.peopleOptions, this.peopleFirst)
		},
		emptyText() {
			return emptyListText(this.draft, { lost: this.lost, pending: this.peoplePending() })
		},
	},
	watch: {
		// The draft outlives this field: it asks before text left here is lost (after the access went away the step can be left with it).
		peopleTerm: {
			flush: 'sync',
			handler(text) {
				this.draft.peopleTerm = text
				// picked or cleared
				if (!text.trim()) {
					this.draft.votersLeft = false
				}
			},
		},
		'draft.sourceOptions': {
			flush: 'sync',
			handler() {
				this.peopleFirst = this.peopleOptions.length > 0
			},
		},
		// another search, or the list was closed
		peopleOptions() {
			this.peopleFirst = false
		},
		hint(hint) {
			describeInput(this.$el.querySelector('#sv-voters'), hint, 'sv-voters-hint')
		},
		// A button "Try again" goes away: its focus goes to the field, without opening the list. A watcher runs before the
		// page changes; later NcModal's focus trap would already have taken the focus to the top of the dialog and scrolled there.
		'draft.countFailed'(text) {
			if (!text) {
				this.keepFocusOf(this.$refs.recount)
			}
		},
		'draft.sourcesFailed'(failed) {
			if (!failed) {
				this.keepFocusOf(this.$refs.reload)
			}
		},
	},
	methods: {
		sourcesFailedText,
		onLeft(event) {
			whenLeft(event, () => this.$emit('left'))
		},
		keepFocusOf(button) {
			if (button && button === document.activeElement) {
				this.$refs.voters?.focus({ preventScroll: true })
			}
		},
		// Groups, Circles and the own entry are filtered here; people are matched by the server search.
		matches(option, term) {
			return option.type === 'user' && !option.self ? this.peopleFoundFor(term) : nameHas(option, term)
		},
	},
}
</script>

<style scoped>
/* NcSelect lifts its parts with z-index: they stay inside the field and pass below the head of the wizard. */
.sv-voters {
	isolation: isolate;
}
.sv-voters .sv-hint {
	overflow-wrap: anywhere;
}
.sv-voters:focus:not(:focus-visible) {
	outline: none;
}
.sv-voters-failed .sv-hint {
	margin-bottom: 8px;
}
/* its button is not taken for that of the message below it */
.sv-sources-failed {
	margin-bottom: 14px;
}
.sv-voter-count {
	display: flex;
	align-items: center;
	gap: 6px;
}
</style>
