<template>
	<!-- A field for groups and people: the eligible voters in the create wizard and the two on the admin page. The list
		offers only what is not picked yet and stays open after a pick, so that one search can give several entries. -->
	<NcSelect ref="select"
		:model-value="modelValue"
		:input-id="inputId"
		:input-label="inputLabel"
		label="label"
		:options="offered"
		:multiple="true"
		:keep-open="true"
		:get-option-key="entryKey"
		:filter-by="filterBy"
		:calculate-position="place"
		:map-keydown="keys"
		:loading="loading"
		:placeholder="placeholder"
		@search="onSearch"
		@open="$emit('open')"
		@close="onClose"
		@option:selected="onPicked"
		@option:deselected="onRemoved"
		@pointerdown.capture="onPress"
		@keydown.capture="onKey"
		@update:model-value="$emit('update:modelValue', $event)">
		<!-- Whole name, wrapped inside the chip (NcSelect cuts it with … in the middle) -->
		<template #selected-option="option">
			<span class="sv-picker__label">{{ option.label }}</span>
		</template>
		<template #option="option">
			<span class="sv-picker__option">{{ option.label }}</span>
		</template>
		<!-- Without a text of ours the list says NcSelect's "No results" -->
		<template v-if="error || noneText" #no-options>
			<span class="sv-picker__none">{{ noneText }}</span>
		</template>
		<template #list-footer="{ filteredOptions }">
			<SearchFailed v-if="error" :text="error" @retry="$emit('retry')" />
			<!-- without entries noneText says it -->
			<li v-if="missing && (error || filteredOptions.length)" class="sv-picker__missing" role="none">{{ missing }}</li>
		</template>
	</NcSelect>
</template>

<script>
import NcSelect from '@nextcloud/vue/components/NcSelect'
import SearchFailed from './SearchFailed.vue'
import { ignoreSecondClick, placeFoundList } from '../pickerList.js'
import { entryKey, nameHas, pickedText, stillToPick } from '../pickerOptions.js'

export default {
	name: 'EntryPicker',
	components: { NcSelect, SearchFailed },
	props: {
		modelValue: { type: Array, required: true }, // the entries picked: {id, label, type?}
		options: { type: Array, required: true }, // all entries, also those picked
		inputId: { type: String, default: undefined },
		inputLabel: { type: String, required: true },
		placeholder: { type: String, default: '' },
		// Does an entry match the text typed (never empty)?
		matches: { type: Function, default: nameHas },
		loading: { type: Boolean, default: false },
		pending: { type: Boolean, default: false }, // the answer to what stands in the field is still to come
		outdated: { type: Boolean, default: false }, // and entries of the search before have left the list meanwhile
		missing: { type: String, default: '' }, // which entries are not there and why: the list says it, below the entries it has
		waiting: { type: Boolean, default: false }, // the missing ones are still being loaded
		error: { type: String, default: '' }, // why the search failed
		emptyText: { type: String, default: '' }, // what a list without entries says otherwise
	},
	// search: (text, picked), picked = the field was emptied because an entry was picked
	emits: ['update:modelValue', 'search', 'open', 'close', 'retry'],
	data() {
		return {
			term: '', // what stands in the field
			pickedFrom: '', // the search the last pick came from: its other matches stay on top while the list is open
		}
	},
	computed: {
		offered() {
			return stillToPick(this.options, this.modelValue, this.pickedFrom ? this.isHit(this.pickedFrom) : null)
		},
		noneText() {
			if (this.error) {
				return '' // SearchFailed says it
			}
			const term = this.term.trim()
			if (term && this.waiting) {
				return this.missing // whether nothing matches is not known yet
			}
			const picked = term && !this.pending && pickedText(this.options, this.modelValue, this.isHit(term))
			return [this.missing, picked || this.emptyText].filter(Boolean).join(' ')
		},
	},
	watch: {
		// The missing entries come by themselves, or not at all: the others keep their place, or a finger would land on someone
		// else. NcSelect marks the first entry whenever its entries change; the mark stays where the arrow keys put it, too.
		async waiting(on) {
			const field = this.field
			const marked = field?.open && field.filteredOptions[field.typeAheadPointer]
			if (on || !marked) {
				return
			}
			const restore = this.placed.keep()
			await this.$nextTick()
			field.typeAheadPointer = field.filteredOptions.findIndex((entry) => entryKey(entry) === entryKey(marked))
			await this.$nextTick()
			restore()
		},
	},
	methods: {
		entryKey,
		isHit(term) {
			return (entry) => this.matches(entry, term)
		},
		filterBy(entry, label, search) {
			const term = search.trim()
			return term === '' || this.matches(entry, term)
		},
		onSearch(text) {
			const picked = !!this.emptying && text === ''
			this.emptying = false
			this.term = text
			if (!picked) {
				this.pickedFrom = ''
			}
			this.$emit('search', text, picked)
		},
		onPress(event) {
			this.touched = event.pointerType !== 'mouse'
			this.pointed = true
			this.keyboardOnScreen(true)
		},
		// The cross hears Enter, but not the space bar as other buttons do.
		onKey(event) {
			this.pointed = this.touched = false
			this.keyboardOnScreen(true)
			const cross = event.key === ' ' && event.target.closest('.vs__deselect')
			if (cross) {
				event.preventDefault()
				cross.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }))
			}
		},
		// Whether the on-screen keyboard comes up while the cursor is in the field.
		keyboardOnScreen(on) {
			const input = this.$refs.select.$el.querySelector('.vs__search input')
			if (on) {
				input.removeAttribute('inputmode')
			} else {
				input.inputMode = 'none'
			}
			return input
		},
		// The cross went away with the keyboard focus: on to the row one types in, which does not open the list. After the
		// press is over, or the browser would take the focus away again. A finger or pen that removes several names gets no
		// on-screen keyboard over them, only once it taps the field; the page does not move away under a pointer.
		onRemoved() {
			setTimeout(() => {
				if (this.$refs.select) {
					this.keyboardOnScreen(!this.touched).focus({ preventScroll: !!this.pointed })
				}
			})
		},
		onClose() {
			this.pickedFrom = ''
			this.$emit('close')
		},
		// NcSelect empties the field now and then marks the first entry, which scrolls a long list to its top. The mark
		// stays where it was instead; without another match nothing is marked, or a second Enter would pick just anything.
		async onPicked(entries) {
			const field = this.field
			const menu = field?.$refs.dropdownMenu
			if (this.term !== '') {
				this.emptying = true
				this.pickedFrom = this.term.trim()
			}
			if (!menu) {
				return
			}
			// the entry picked last; one from below the matches leaves them alone
			const entry = [].concat(entries).at(-1)
			const isHit = this.pickedFrom && this.isHit(this.pickedFrom)
			const among = isHit && isHit(entry) ? isHit : () => true
			const { typeAheadPointer: at } = field
			const { scrollTop } = menu
			await this.$nextTick()
			const left = this.offered.filter(among).length
			field.typeAheadPointer = Math.min(at, left - 1)
			await this.$nextTick()
			menu.scrollTop = left ? scrollTop : 0
		},
		place(menu, field) {
			this.field = field
			field.typeAheadPointer = 0 // the first entry is marked, in every field
			ignoreSecondClick(menu)
			return (this.placed = placeFoundList(menu, field, () => this.pending, () => this.outdated))
		},
		keys: (keys, field) => ({
			...keys,
			// Escape empties the field and closes its list in one go; only the next one reaches the dialog around it.
			27: (event) => {
				if (!field.open && !field.search) {
					return
				}
				event.stopPropagation()
				if (!event.isComposing) {
					field.search = ''
					field.open = false
				}
			},
			// Enter held down picks one entry, not one after the other
			13: (event) => (event.repeat ? event.preventDefault() : keys[13](event)),
		}),
	},
}
</script>
