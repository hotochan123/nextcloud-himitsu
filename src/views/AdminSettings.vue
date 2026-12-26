<template>
	<NcSettingsSection :name="t('himitsu', 'Himitsu – Access')"
		:description="t('himitsu', 'Choose who may use Himitsu. When the restriction is off, the app is available to all users.')">
		<!-- This page has no App.vue, so it brings the icon sprite itself (0×0). -->
		<SvIconSprite />

		<LoadFailed v-if="loadFailed"
			:text="t('himitsu', 'The settings could not be loaded.')"
			:detail="loadFailed.reason"
			:busy="loading"
			@retry="load"
			@focus-lost="focusField('switch')" />

		<!-- No switch before its real state is known -->
		<div v-else-if="!loaded" class="sv-sk sv-admin__loading" aria-hidden="true"></div>

		<div v-else ref="switch" tabindex="-1" class="sv-admin__switch">
			<NcCheckboxRadioSwitch type="switch"
				class="sv-touch"
				v-model="restricted"
				@update:model-value="save('switch')">
				{{ t('himitsu', 'Restrict access to selected groups/users') }}
			</NcCheckboxRadioSwitch>
		</div>
		<SaveStatus v-if="loaded" class="sv-admin__at-switch" v-bind="statusFor('switch')" @retry="save(saveFailed.at)" @focus-lost="focusChanged" />

		<div v-if="loaded && restricted" class="sv-admin" @focusin="clearOfMessage">
			<div ref="groups" tabindex="-1" class="sv-admin__field sv-touch sv-picker" :class="{ 'sv-picker--bad': hints.groups }" @focusout="onLeft('groups', $event)">
				<EntryPicker v-model="allowedGroups"
					:input-label="t('himitsu', 'Allowed groups')"
					:options="groups"
					:empty-text="groupsHint"
					:placeholder="t('himitsu', 'Choose groups …')"
					@search="groupTerm = $event"
					@open="measureHint('groups')"
					@update:model-value="save('groups')" />
				<p class="hidden-visually" role="status">{{ hints.groups }}</p>
				<!-- no <p>: Nextcloud's ".section p" would take its colour and margins -->
				<div v-if="hints.groups" id="sv-admin-groups-hint" class="sv-hint sv-hint--warn">
					<SvIcon name="alert" /> {{ hints.groups }}
				</div>
			</div>
			<SaveStatus class="sv-admin__at-field" :style="{ '--sv-hint-height': hintHeight.groups + 'px' }" v-bind="statusFor('groups')" @retry="save(saveFailed.at)" @focus-lost="focusChanged" />

			<div ref="users" tabindex="-1" class="sv-admin__field sv-touch sv-picker" :class="{ 'sv-picker--bad': hints.users }" @keydown.enter="retryOnEnter" @focusout="onLeft('users', $event)">
				<EntryPicker v-model="allowedUsers"
					:input-label="t('himitsu', 'Additionally allowed single users')"
					:options="peopleOptions"
					:matches="matchesUser"
					:loading="searchingPeople"
					:pending="peoplePending()"
					:outdated="peopleOutdated()"
					:error="searchError ? searchError.text : ''"
					:empty-text="peopleHint"
					:placeholder="t('himitsu', 'Search users …')"
					@search="onPeopleSearch"
					@open="onPeopleListOpened(); measureHint('users')"
					@close="onPeopleListClosed"
					@retry="searchPeople(searchError.term)"
					@update:model-value="save('users')" />
				<p class="hidden-visually" role="status">{{ searchError ? searchError.text : hints.users }}</p>
				<div v-if="hints.users" id="sv-admin-users-hint" class="sv-hint sv-hint--warn">
					<SvIcon name="alert" /> {{ hints.users }}
				</div>
			</div>
			<SaveStatus class="sv-admin__at-field" :style="{ '--sv-hint-height': hintHeight.users + 'px' }" v-bind="statusFor('users')" @retry="save(saveFailed.at)" @focus-lost="focusChanged" />

			<div class="sv-notice sv-notice--info">
				<SvIcon name="info" extra-class="sv-ico" />
				<div><b>{{ t('himitsu', 'Administrators always keep access') }}</b>{{ t('himitsu', 'They cannot lock themselves out.') }}</div>
			</div>
		</div>
	</NcSettingsSection>

	<OrphanedPolls />
</template>

<script>
import NcSettingsSection from '@nextcloud/vue/components/NcSettingsSection'
import NcCheckboxRadioSwitch from '@nextcloud/vue/components/NcCheckboxRadioSwitch'
import OrphanedPolls from '../components/OrphanedPolls.vue'
import adminApi from '../adminApi.js'
import { clearOfBar, whenKeyboardFocused } from '../keyboardFocus.js'
import { t } from '../l10n.js'
import { describeInput, notAddedText, whenLeft } from '../leftText.js'
import { peopleSearch } from '../peopleSearch.js'
import EntryPicker from '../components/EntryPicker.vue'
import LoadFailed from '../components/LoadFailed.vue'
import SaveStatus from '../components/SaveStatus.vue'
import SvIcon from '../components/SvIcon.vue'
import SvIconSprite from '../components/SvIconSprite.vue'
import { failureOf } from '../toast.js'

const MIN_LETTERS = 2 // the server searches from two letters on

const people = peopleSearch(async (term) => (await adminApi.searchUsers(term)).data, MIN_LETTERS)

export default {
	name: 'AdminSettings',
	components: { NcSettingsSection, NcCheckboxRadioSwitch, EntryPicker, LoadFailed, OrphanedPolls, SaveStatus, SvIcon, SvIconSprite },
	mixins: [people],
	data() {
		return {
			restricted: false,
			groups: [],
			groupTerm: '', // what stands in the field for groups
			allowedGroups: [],
			allowedUsers: [],
			left: { groups: false, users: false }, // the field was left with text in it that is no entry yet
			hintHeight: { groups: 0, users: 0 }, // px the field is higher by for saying so
			loading: false,
			loaded: false,
			loadFailed: null, // { reason } while the settings could not be loaded
			// 'idle' | 'saving' | 'saved' | 'error': what the page says about saving
			saveState: 'idle',
			savedTimer: null,
			// { at, reason } while the page holds changes the server has not taken; at = the 'switch', 'groups' or 'users' that
			// failed first: the message stays there, so nothing moves under the pointer, and in view while one scrolls
			saveFailed: null,
			savedAt: 'switch', // what was changed last: "Saving…" and "Saved" stand there
		}
	},
	computed: {
		// Where the state of saving stands, '' = nowhere. The two fields are hidden while the restriction is off.
		statusAt() {
			if (this.saveState === 'idle' && !this.saveFailed) {
				return ''
			}
			const at = this.saveFailed?.at ?? this.savedAt
			return this.restricted ? at : 'switch'
		},
		// What is wrong with each field, '' = nothing.
		hints() {
			return {
				groups: this.left.groups ? notAddedText(this.groupTerm) : '',
				users: this.left.users ? notAddedText(this.peopleTerm) : '',
			}
		},
		// What the empty list of groups says.
		groupsHint() {
			return this.groupTerm.trim() === '' && this.groups.length
				? t('himitsu', 'All groups are already selected.')
				: t('himitsu', 'No group found.')
		},
		// What the empty list of people says.
		peopleHint() {
			const term = this.peopleTerm.trim()
			if (term.length < MIN_LETTERS) {
				return t('himitsu', 'Type a name to search for people.')
			}
			return term === this.peopleSearched ? t('himitsu', 'Nobody found.') : t('himitsu', 'Searching …')
		},
	},
	watch: {
		// picked or cleared
		groupTerm(text) {
			this.left.groups &&= text.trim() !== ''
		},
		peopleTerm(text) {
			this.left.users &&= text.trim() !== ''
		},
		// The fields go, and what stood in them.
		restricted(on) {
			if (!on) {
				this.groupTerm = ''
				this.onPeopleSearch('')
			}
		},
		hints: {
			flush: 'post',
			handler(hints) {
				for (const [place, hint] of Object.entries(hints)) {
					describeInput(this.$refs[place]?.querySelector('.vs__search input'), hint, `sv-admin-${place}-hint`)
					this.measureHint(place)
				}
			},
		},
	},
	created() {
		this.load()
	},
	methods: {
		// The state of saving for one of the three places; the other two stay empty.
		statusFor(place) {
			const here = this.statusAt === place
			return { state: here ? this.saveState : 'idle', failed: here ? this.saveFailed : null }
		},
		onLeft(place, event) {
			whenLeft(event, () => {
				this.left[place] = (place === 'groups' ? this.groupTerm : this.peopleTerm).trim() !== ''
			})
		},
		// While a list is open below its field, the state of saving stands in the row one types in: that much further up.
		measureHint(place) {
			const field = this.$refs[place]
			const hint = field?.querySelector('.sv-hint')
			this.hintHeight[place] = hint ? hint.getBoundingClientRect().bottom - field.querySelector('.v-select').getBoundingClientRect().bottom : 0
		},
		matchesUser(user, term) {
			return this.peopleFoundFor(term)
		},
		async load() {
			this.loading = true
			try {
				const { data } = await adminApi.getSettings()
				this.restricted = data.restricted
				this.groups = data.groups
				// the same objects as in the options, so the picker knows which ones are taken
				this.allowedGroups = data.allowedGroups.map(a => this.groups.find(g => g.id === a.id) || a)
				this.allowedUsers = data.allowedUsers
				this.loaded = true
				this.loadFailed = null
			} catch (e) {
				this.loadFailed = failureOf(e)
			} finally {
				this.loading = false
			}
		},
		/** Saves everything on the page. at = what was changed last. Only the answer to the latest saving counts. */
		async save(at) {
			clearTimeout(this.savedTimer)
			const seq = this.saveSeq = (this.saveSeq || 0) + 1
			this.savedAt = at
			this.saveState = 'saving'
			try {
				await adminApi.saveSettings({
					restricted: this.restricted,
					groups: this.allowedGroups.map(g => g.id),
					users: this.allowedUsers.map(u => u.id),
				})
				if (seq !== this.saveSeq) {
					return
				}
				this.saveFailed = null
				this.saveState = 'saved'
				// "Saved" goes after 2 s
				this.savedTimer = setTimeout(() => { this.saveState = 'idle' }, 2000)
			} catch (e) {
				if (seq === this.saveSeq) {
					this.saveFailed = { at: this.saveFailed?.at ?? at, ...failureOf(e) }
					this.saveState = 'error'
				}
			}
		},
		// What gets the keyboard focus must not lie behind "Not saved", which stays in view over the fields.
		clearOfMessage({ target }) {
			whenKeyboardFocused(target, () => clearOfBar(target, document.querySelector('.sv-save-failed'), {
				covered: (box, over) => box.height < over.height && box.top < over.bottom && box.bottom > over.top,
				block: 'center',
			}))
		},
		async focusField(at) {
			await this.$nextTick()
			this.$refs[at]?.focus({ preventScroll: true })
		},
		// "Try again" went away with the keyboard focus: back to what was changed (the box around it, so no list opens).
		focusChanged() {
			this.focusField(this.restricted ? this.saveFailed?.at ?? this.savedAt : 'switch')
		},
	},
}
</script>

<style scoped>
/* Starts beside the place of the message at the switch: "Not saved" below the first field may rise that far in a low window. */
.sv-admin {
	display: flow-root; /* the upper margin of the first field stays inside */
	margin-top: -12px;
	max-width: 480px;
}
.sv-admin__field:first-child {
	margin-top: 28px;
}
/* NcSelect lifts its parts with z-index: they stay inside the field and pass below the message. */
.sv-admin__field {
	margin-bottom: 16px;
	isolation: isolate;
}
.sv-admin__field .sv-hint {
	overflow-wrap: anywhere;
}
.sv-admin__switch:focus:not(:focus-visible),
.sv-admin__field:focus:not(:focus-visible) {
	outline: none;
}
.sv-admin__loading {
	width: 320px;
	max-width: 100%;
	height: 44px;
}
/* The place of "Saving…", "Saved" and "Not saved" is always there, right below what they are about: nothing moves when "Saved"
   comes and goes. Out of sight below many entries it stays at the edge of the window until its place is reached. */
.sv-admin__at-switch,
.sv-admin__at-field {
	position: sticky;
	top: 12px;
	bottom: calc(12px + env(safe-area-inset-bottom));
	z-index: 5;
	width: fit-content;
	max-width: 480px;
}
.sv-admin__at-switch {
	margin-top: 4px;
}
/* 12 px below the field: clear of its frame when it has the keyboard focus */
.sv-admin__at-field {
	margin: -4px 0 8px;
}
/* An open list below the field would hide it: it stands in the row one types in, between the text and the arrow. */
.sv-admin__field:has(.vs--open[data-list="bottom"]) + .sv-admin__at-field:not(.sv-save-failed) {
	position: relative; /* not held at the edge of the window: the way up is counted from its place */
	top: auto;
	bottom: auto;
	margin-inline: auto calc(var(--default-clickable-area) + 12px);
	transform: translateY(calc(-51px - var(--sv-hint-height)));
}
.sv-save-failed {
	width: auto;
	background: linear-gradient(var(--sv-bad-bg), var(--sv-bad-bg)), var(--sv-bg);
	box-shadow: var(--sv-shadow);
}
.sv-save-failed.sv-admin__at-switch {
	margin-top: 12px;
}
.sv-save-failed.sv-admin__at-field {
	margin-block: 0 16px; /* no margin above: in a low window it would hold the message below the edge */
}
</style>
