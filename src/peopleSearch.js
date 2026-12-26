// The people search of a picker, the same in the create wizard and on the admin page: asks the server a
// moment after the last letter, drops answers to an older term, and keeps a failure so that the list can say it
// (components/SearchFailed.vue) and offer another try. The people found are forgotten once the name is deleted or the
// list closes, not when one of them was picked. Goes with components/EntryPicker.vue.
import { peopleSearchError } from './pollRules.js'

const PAUSE = 300 // ms after the last letter

/** Mixin. find(term) returns a promise of the entries found; min = letters needed before the server is asked. */
export function peopleSearch(find, min = 1) {
	return {
		data() {
			return {
				peopleTerm: '', // what stands in the field, as typed
				peopleOptions: [], // last result of the search
				searchingPeople: false,
				peopleSearched: '', // the term peopleOptions answer, '' = none
				searchError: null, // {term, text} of a search that failed
			}
		},
		beforeUnmount() {
			clearTimeout(this.searchTimer)
		},
		methods: {
			// Is the answer to what stands in the field still to come (also in the pause before the server is asked)?
			peoplePending() {
				const term = this.peopleTerm.trim()
				return term !== '' && term !== this.peopleSearched && !this.searchFailedFor(term)
			},
			// Do the people found belong to this text? The server also finds people by account name or address, which the name
			// shown need not hold, so only the term it answered tells.
			peopleFoundFor(text) {
				return text.trim() === this.peopleSearched
			},
			// People of an earlier search are still there, but no longer on offer: the answer is to come.
			peopleOutdated() {
				return this.peopleOptions.length > 0 && this.peoplePending()
			},
			// Did the search for what stands in the field fail?
			searchFailedFor(search) {
				return this.searchError !== null && this.searchError.term === (search || '').trim()
			},
			// picked: the field is empty because an entry was picked; the others found with it stay on offer, those of an older
			// search (the answer was still to come) do not
			onPeopleSearch(query, picked = false) {
				const answered = this.peopleTerm.trim() === this.peopleSearched
				this.peopleTerm = query || ''
				this.dropSearch()
				const term = this.peopleTerm.trim()
				if (term.length >= min) {
					if (term === this.peopleSearched) {
						return // back at the text already answered
					}
					this.searchTimer = setTimeout(() => this.searchPeople(term), PAUSE)
				} else if (term === '' && (!picked || !answered)) {
					this.forgetPeople()
				}
			},
			onPeopleListClosed() {
				this.dropSearch()
				this.forgetPeople()
			},
			// Text left in the field: its matches were forgotten when the list closed.
			onPeopleListOpened() {
				const term = this.peopleTerm.trim()
				if (term.length >= min && !this.searchTimer && !this.searchingPeople && term !== this.peopleSearched) {
					this.searchPeople(term)
				}
			},
			// An answer still on its way belongs to another term.
			dropSearch() {
				clearTimeout(this.searchTimer)
				this.searchTimer = null
				this.searchSeq = (this.searchSeq || 0) + 1
				this.searchingPeople = false
				this.searchError = null
			},
			forgetPeople() {
				this.peopleOptions = []
				this.peopleSearched = ''
			},
			async searchPeople(term) {
				this.searchTimer = null
				const seq = (this.searchSeq = (this.searchSeq || 0) + 1)
				this.searchingPeople = true
				this.searchError = null
				let people = []
				let error = null
				try {
					people = await find(term)
				} catch (e) {
					error = { term, text: peopleSearchError(e) }
				}
				if (seq === this.searchSeq) {
					// after a failure no people: those of an earlier search match another term
					this.peopleOptions = people
					this.searchError = error
					this.peopleSearched = error ? '' : term
					this.searchingPeople = false
				}
			},
			// The keyboard's way to "Try again": Enter in the field while no entry is highlighted (else it picks that one).
			retryOnEnter(event) {
				if (this.searchError && !event.isComposing && !event.target.getAttribute('aria-activedescendant')) {
					this.searchPeople(this.searchError.term)
				}
			},
		},
	}
}
