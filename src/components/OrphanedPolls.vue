<template>
	<!-- No section at all while every poll has its creator -->
	<NcSettingsSection v-if="failed || polls.length > 0 || emptied"
		class="sv-orphans"
		:name="t('himitsu', 'Himitsu – Polls without a creator')"
		:description="polls.length > 0 ? t('himitsu', 'The accounts that created these polls no longer exist, so only administrators can delete them. Until then the eligible voters keep their access. Title and content stay secret from you; the number is also in the address of the poll.') : ''">
		<LoadFailed v-if="failed" :text="t('himitsu', 'The polls without a creator could not be loaded.')" :busy="loading" @retry="load" />

		<ul v-else-if="polls.length > 0" class="sv-orphans__list">
			<li v-for="poll in polls" :key="poll.id" class="sv-orphans__row">
				<div class="sv-orphans__text">
					<b>{{ t('himitsu', 'Poll {number}', { number: poll.id }) }}</b>
					<span class="sv-t-sm">{{ t('himitsu', 'Created on {date}', { date: formatDay(poll.createdAt) }) }}</span>
				</div>
				<button :ref="(el) => setButton(poll.id, el)"
					type="button"
					class="sv-btn sv-btn--danger"
					:aria-label="t('himitsu', 'Delete poll {number}', { number: poll.id })"
					@click="ask(poll, $event)">
					<SvIcon name="trash" /> {{ t('himitsu', 'Delete') }}
				</button>
			</li>
		</ul>

		<p v-else ref="empty" class="sv-orphans__empty" tabindex="-1">
			{{ t('himitsu', 'There are no polls without a creator any more.') }}
		</p>

		<SmallDialog v-if="dialog === 'delete'" :show="dialogShown" :busy="deleting" class="sv-orphans__confirm" label-id="sv-orphan-title" :title="t('himitsu', 'Delete poll {number}', { number: chosen.id })" @cancel="hideDialog">
			<p class="sv-orphans__question">
				{{ t('himitsu', 'If anybody has voted, the result is first sent to all eligible voters (email with CSV + notification). Then the poll is deleted for good.') }}
			</p>
			<p class="sv-orphans__more">
				{{ t('himitsu', 'Anyone without an email address only gets the short result as a notification.') }}
			</p>
			<template #actions>
				<button type="button" class="sv-btn sv-btn--secondary" :disabled="deleting" @click="hideDialog">{{ t('himitsu', 'Cancel') }}</button>
				<button type="button" class="sv-btn sv-btn--danger-solid" :disabled="deleting" @click="remove">
					<SvIcon v-if="deleting" name="spinner" extra-class="sv-spin" />
					{{ deleting ? t('himitsu', 'Working …') : t('himitsu', 'Delete') }}
				</button>
			</template>
		</SmallDialog>
	</NcSettingsSection>
</template>

<script>
import NcSettingsSection from '@nextcloud/vue/components/NcSettingsSection'
import LoadFailed from './LoadFailed.vue'
import SmallDialog from './SmallDialog.vue'
import SvIcon from './SvIcon.vue'
import adminApi from '../adminApi.js'
import { dialogMixin } from '../dialog.js'
import { formatDay } from '../format.js'
import { showSuccess, showError, apiError } from '../toast.js'
import { t } from '../l10n.js'

export default {
	name: 'OrphanedPolls',
	components: { NcSettingsSection, LoadFailed, SmallDialog, SvIcon },
	mixins: [dialogMixin],
	data() {
		return {
			// [{ id, createdAt }], all the server tells an administrator
			polls: [],
			loading: false,
			failed: false,
			// the last one was deleted here: say so instead of dropping the section under the pointer
			emptied: false,
			chosen: null,
			deleting: false,
			// what gets the focus once the dialog is gone: a poll id, 0 = the line of the empty list, null = nothing special
			focusNext: null,
		}
	},
	watch: {
		dialog(name) {
			if (name === null && this.focusNext !== null) {
				const target = this.focusNext
				this.focusNext = null
				// the button that opened the dialog is gone, so dialog.js gave the focus to nobody
				this.$nextTick(() => (target === 0 ? this.$refs.empty : this.buttons[target])?.focus())
			}
		},
	},
	created() {
		this.buttons = {}
		this.load()
	},
	methods: {
		formatDay,
		setButton(id, el) {
			if (el) {
				this.buttons[id] = el
			} else {
				delete this.buttons[id]
			}
		},
		async load() {
			this.loading = true
			try {
				const { data } = await adminApi.listOrphans()
				this.polls = data
				this.failed = false
			} catch (e) {
				this.failed = true
			} finally {
				this.loading = false
			}
		},
		ask(poll, event) {
			this.chosen = poll
			this.openDialog('delete', event)
		},
		drop(id) {
			const at = this.polls.findIndex((p) => p.id === id)
			this.polls = this.polls.filter((p) => p.id !== id)
			this.emptied = this.polls.length === 0
			this.focusNext = (this.polls[at] ?? this.polls[at - 1])?.id ?? 0
		},
		async remove() {
			const id = this.chosen.id
			this.deleting = true
			try {
				await adminApi.removeOrphan(id)
				showSuccess(t('himitsu', 'The poll was deleted.'))
				this.drop(id)
				this.hideDialog()
			} catch (e) {
				if (e?.response?.status === 404) {
					// deleted meanwhile, in another tab or by another administrator, or the account is known again (LDAP)
					showError(t('himitsu', 'Poll {number} is already deleted or has a creator again.', { number: id }))
					this.drop(id)
					this.hideDialog()
				} else {
					showError(apiError(e, t('himitsu', 'The poll could not be deleted.')))
				}
			} finally {
				this.deleting = false
			}
		},
	},
}
</script>

<style scoped>
.sv-orphans__list {
	max-width: 480px;
	margin: 0;
	padding: 0;
	list-style: none;
}
.sv-orphans__row {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 12px;
	padding: 8px 0;
	border-top: 1px solid var(--sv-border);
}
.sv-orphans__text {
	display: flex;
	flex-direction: column;
	min-width: 0;
}
.sv-orphans__text b {
	font-weight: 600;
}
.sv-orphans__row .sv-btn {
	flex: none;
}
.sv-orphans__empty {
	margin: 0;
	color: var(--sv-muted);
}
.sv-orphans__question {
	margin: 0;
}
.sv-orphans__more {
	margin: 12px 0 0;
}
</style>
