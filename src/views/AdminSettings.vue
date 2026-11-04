<template>
	<NcSettingsSection :name="t('himitsu', 'Himitsu – Access')"
		:description="t('himitsu', 'Choose who may use Himitsu. When the restriction is off, the app is available to all users.')">
		<!-- Diese Seite hat keine App.vue → Sprite muss hier selbst gerendert werden (0×0). -->
		<SvIconSprite />

		<NcCheckboxRadioSwitch type="switch"
			v-model="restricted"
			@update:model-value="save">
			{{ t('himitsu', 'Restrict access to selected groups/users') }}
		</NcCheckboxRadioSwitch>

		<div v-if="restricted" class="sv-admin">
			<div class="sv-admin__field">
				<NcSelect v-model="allowedGroups"
					:input-label="t('himitsu', 'Allowed groups')"
					label="label"
					:options="groups"
					:multiple="true"
					:close-on-select="false"
					:placeholder="t('himitsu', 'Choose groups …')"
					@update:model-value="save" />
			</div>

			<div class="sv-admin__field">
				<NcSelect v-model="allowedUsers"
					:input-label="t('himitsu', 'Additionally allowed single users')"
					label="label"
					:options="userOptions"
					:multiple="true"
					:close-on-select="false"
					:loading="loadingUsers"
					:placeholder="t('himitsu', 'Search users …')"
					@search="onUserSearch"
					@update:model-value="save" />
			</div>

			<div class="sv-notice sv-notice--info">
				<SvIcon name="info" extra-class="sv-ico" />
				<div><b>{{ t('himitsu', 'Administrators always keep access') }}</b>{{ t('himitsu', 'They cannot lock themselves out.') }}</div>
			</div>
		</div>

		<div v-if="saveState !== 'idle'" class="sv-admin__status" aria-live="polite">
			<span v-if="saveState === 'saving'" class="sv-chip sv-chip--neutral">
				<SvIcon name="spinner" extra-class="sv-spin" /> {{ t('himitsu', 'Saving…') }}
			</span>
			<span v-else-if="saveState === 'saved'" class="sv-chip sv-chip--ok">
				<SvIcon name="check" /> {{ t('himitsu', 'Saved') }}
			</span>
			<span v-else-if="saveState === 'error'" class="sv-chip sv-chip--bad">
				<SvIcon name="alert" /> {{ t('himitsu', 'Error — try again') }}
			</span>
		</div>
	</NcSettingsSection>
</template>

<script>
import NcSettingsSection from '@nextcloud/vue/components/NcSettingsSection'
import NcCheckboxRadioSwitch from '@nextcloud/vue/components/NcCheckboxRadioSwitch'
import NcSelect from '@nextcloud/vue/components/NcSelect'
import axios from '@nextcloud/axios'
import { generateUrl } from '@nextcloud/router'
import SvIcon from '../components/SvIcon.vue'
import SvIconSprite from '../components/SvIconSprite.vue'

const url = (p) => generateUrl('/apps/himitsu/api/1.0/admin' + p)

export default {
	name: 'AdminSettings',
	components: { NcSettingsSection, NcCheckboxRadioSwitch, NcSelect, SvIcon, SvIconSprite },
	data() {
		return {
			restricted: false,
			groups: [],
			allowedGroups: [],
			allowedUsers: [],
			userOptions: [],
			loadingUsers: false,
			// 'idle' | 'saving' | 'saved' | 'error' — transientes Speicher-Feedback
			saveState: 'idle',
			savedTimer: null,
			searchTimer: null,
			loaded: false,
		}
	},
	async created() {
		const { data } = await axios.get(url('/settings'))
		this.restricted = data.restricted
		this.groups = data.groups
		// Vorausgewählte Gruppen auf dieselben Options-Instanzen mappen (saubere Deduplizierung im Picker)
		this.allowedGroups = data.allowedGroups.map(a => this.groups.find(g => g.id === a.id) || a)
		this.allowedUsers = data.allowedUsers
		// Bereits ausgewählte Benutzer als initiale Optionen, damit ihre Labels angezeigt werden
		this.userOptions = [...data.allowedUsers]
		this.loaded = true
	},
	methods: {
		async save() {
			// created() löst kein Speichern aus (nur echte Nutzeraktionen)
			if (!this.loaded) {
				return
			}
			clearTimeout(this.savedTimer)
			this.saveState = 'saving'
			try {
				await axios.post(url('/settings'), {
					restricted: this.restricted,
					groups: this.allowedGroups.map(g => g.id),
					users: this.allowedUsers.map(u => u.id),
				})
				this.saveState = 'saved'
				// „Gespeichert" blendet nach ~2 s aus (siehe reduced-motion im <style>)
				this.savedTimer = setTimeout(() => { this.saveState = 'idle' }, 2000)
			} catch (e) {
				this.saveState = 'error'
			}
		},
		onUserSearch(query) {
			clearTimeout(this.searchTimer)
			if (!query || query.length < 2) {
				return
			}
			this.searchTimer = setTimeout(async () => {
				this.loadingUsers = true
				try {
					const { data } = await axios.get(url('/users'), { params: { search: query } })
					this.userOptions = data
				} finally {
					this.loadingUsers = false
				}
			}, 300)
		},
	},
}
</script>

<style scoped>
.sv-admin {
	margin-top: 16px;
	max-width: 480px;
}
.sv-admin__field {
	margin-bottom: 16px;
}
.sv-admin__status {
	margin-top: 12px;
}

/* Transienter Spinner im „Wird gespeichert…"-Chip. */
.sv-spin {
	transform-origin: center;
	animation: sv-admin-spin 1s linear infinite;
}
@keyframes sv-admin-spin {
	to { transform: rotate(360deg); }
}
@media (prefers-reduced-motion: reduce) {
	.sv-spin { animation: none; }
}
</style>
