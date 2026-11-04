<template>
	<div class="sv-page">
		<router-link to="/" class="sv-btn sv-btn--tertiary sv-backbtn">
			<SvIcon name="chevron" style="transform:rotate(90deg)" /> {{ t('himitsu', 'All polls') }}
		</router-link>

		<div v-if="loading" class="sv-center">
			<NcLoadingIcon :size="44" />
		</div>

		<div v-else-if="notFound" class="sv-notice sv-notice--neutral">
			<SvIcon name="info" extra-class="sv-ico" />
			<div><b>{{ t('himitsu', 'Poll not found') }}</b>{{ t('himitsu', 'This poll does not exist, or you have no access to it.') }}</div>
		</div>

		<template v-else-if="poll">
			<div class="sv-head">
				<h2 class="sv-t-page sv-head__title">{{ poll.title }}</h2>
				<span class="sv-chip"
					:class="poll.status === 'open' ? 'sv-chip--ok' : 'sv-chip--neutral'"
					style="margin-top:3px">
					<SvIcon name="check-circle" /> {{ poll.status === 'open' ? t('himitsu', 'Open') : t('himitsu', 'Closed') }}
				</span>
			</div>

			<p v-if="poll.description" class="sv-t-body sv-desc">{{ poll.description }}</p>

			<p class="sv-t-sm sv-frist">
				<SvIcon name="clock" /> {{ deadlineLabel }}
			</p>

			<!--
				GENAU EIN „Ergebnisse verborgen"-Hinweis: fasst die frühere
				sv-locked-Zeile und die separate „Du hast bereits abgestimmt…"-Notiz
				zu einer Notice zusammen. Anzeigebedingung übernommen von der
				bisherigen sv-locked-Zeile (hideResults & offen) — die alte
				Panel-Notiz war eine Teilmenge davon, wird also mit abgedeckt.
			-->
			<div v-if="poll.hideResults && poll.status === 'open'"
				class="sv-notice sv-notice--warn"
				style="margin-bottom:16px">
				<SvIcon name="clock" extra-class="sv-ico" />
				<div><b>{{ t('himitsu', 'Results hidden') }}</b>{{ t('himitsu', 'You will see the results only after you have voted yourself.') }}</div>
			</div>

			<!--
				Panel nur rendern, wenn es echten Inhalt gibt. Der Fall
				„eingeloggt, schon abgestimmt, Ergebnisse aber noch verborgen"
				(= !canSeeResults & isEligible & hasVoted) rendert bewusst nichts:
				der Hinweis oben trägt die Erklärung, VoteForm bleibt verborgen.
			-->
			<div v-if="canSeeResults || !poll.isEligible || !poll.hasVoted" class="sv-panel">
				<div v-if="canSeeResults">
					<p class="sv-status-line">
						{{ poll.status === 'closed' ? t('himitsu', 'The poll is closed.') : t('himitsu', 'You have already voted.') }}
					</p>
					<ResultsView :results="results" :mode="poll.mode" />
					<a v-if="results" :href="exportUrl" class="sv-export">{{ t('himitsu', 'Export result as CSV') }}</a>
				</div>

				<div v-else-if="!poll.isEligible" class="sv-notice sv-notice--neutral">
					<SvIcon name="info" extra-class="sv-ico" />
					<div><b>{{ t('himitsu', 'You are not eligible to vote here') }}</b>{{ t('himitsu', 'This is not an error — this poll is for another team.') }}</div>
				</div>

				<VoteForm v-else
					:mode="poll.mode"
					:options="poll.options"
					:max-selections="poll.maxSelections || 0"
					:submitting="submitting"
					@submit="submitVote" />
			</div>

			<div v-if="poll.isOwner" class="sv-owner">
				<p class="sv-t-sm sv-owner__label">
					<SvIcon name="users" /> {{ t('himitsu', 'As the creator') }}
				</p>
				<div class="sv-owner__actions">
					<button v-if="poll.status === 'open'" type="button" class="sv-btn sv-btn--danger" @click="openDialog('close')">
						<SvIcon name="lock" /> {{ t('himitsu', 'Close poll') }}
					</button>
					<button v-if="poll.canDelete" type="button" class="sv-btn sv-btn--danger" @click="openDialog('delete')">
						<SvIcon name="trash" /> {{ t('himitsu', 'Delete poll') }}
					</button>
				</div>
				<p v-if="poll.deleteDistributesResult" class="sv-hint sv-owner__note">
					<SvIcon name="info" /> {{ t('himitsu', 'Before deleting, the result is sent to all eligible voters (email with CSV + notification).') }}
				</p>
			</div>

			<NcModal v-if="dialog === 'close'" v-model:show="dialogShown" size="small" label-id="sv-close-title" @close="onDialogClose">
				<div class="sv-confirm">
					<h3 id="sv-close-title" class="sv-confirm__title">{{ t('himitsu', 'Close poll') }}</h3>
					<p class="sv-confirm__text">
						{{ t('himitsu', 'After closing,') }} <strong>{{ t('himitsu', 'nobody can vote any more') }}</strong>
						{{ t('himitsu', 'and the poll cannot be reopened.') }}
					</p>
					<div class="sv-confirm__actions">
						<NcButton :disabled="closing" @click="hideDialog">{{ t('himitsu', 'Cancel') }}</NcButton>
						<NcButton variant="primary" :disabled="closing" @click="doClose">
							<template v-if="closing" #icon>
								<NcLoadingIcon :size="20" />
							</template>
							{{ closing ? t('himitsu', 'Closing …') : t('himitsu', 'Close') }}
						</NcButton>
					</div>
				</div>
			</NcModal>

			<NcModal v-if="dialog === 'delete'" v-model:show="dialogShown" size="small" label-id="sv-delete-title" @close="onDialogClose">
				<div class="sv-confirm">
					<h3 id="sv-delete-title" class="sv-confirm__title">{{ t('himitsu', 'Delete poll') }}</h3>
					<p class="sv-confirm__text">
						<template v-if="poll.deleteDistributesResult">
							{{ t('himitsu', 'First the result is') }} <strong>{{ t('himitsu', 'sent to all eligible voters') }}</strong>
							{{ t('himitsu', '— by email (overview + CSV) and as a notification. Then the poll is') }}
							<strong>{{ t('himitsu', 'permanently') }}</strong> {{ t('himitsu', 'deleted.') }}
						</template>
						<template v-else-if="poll.status === 'open'">
							{{ t('himitsu', 'This poll is still running. When it is deleted, it and all') }}
							<strong>{{ t('himitsu', 'votes already cast anonymously are lost') }}</strong> {{ t('himitsu', 'for good.') }}
						</template>
						<template v-else>
							{{ t('himitsu', 'This closed poll has no votes and is') }}
							<strong>{{ t('himitsu', 'permanently') }}</strong> {{ t('himitsu', 'deleted.') }}
						</template>
					</p>
					<div class="sv-confirm__actions">
						<NcButton :disabled="deleting" @click="hideDialog">{{ t('himitsu', 'Cancel') }}</NcButton>
						<NcButton variant="error" :disabled="deleting" @click="doDelete">
							<template v-if="deleting" #icon>
								<NcLoadingIcon :size="20" />
							</template>
							{{ deleting ? t('himitsu', 'Working …') : (poll.deleteDistributesResult ? t('himitsu', 'Send result and delete') : t('himitsu', 'Delete')) }}
						</NcButton>
					</div>
				</div>
			</NcModal>
		</template>
	</div>
</template>

<script>
import NcButton from '@nextcloud/vue/components/NcButton'
import NcModal from '@nextcloud/vue/components/NcModal'
import NcLoadingIcon from '@nextcloud/vue/components/NcLoadingIcon'
import VoteForm from '../components/VoteForm.vue'
import ResultsView from '../components/ResultsView.vue'
import SvIcon from '../components/SvIcon.vue'
import api from '../api.js'
import { formatDeadline } from '../format.js'
import { showSuccess, showError, apiError } from '../toast.js'
import { dialogMixin } from '../dialog.js'
import { t } from '../l10n.js'

export default {
	name: 'PollDetail',
	components: { NcButton, NcModal, NcLoadingIcon, VoteForm, ResultsView, SvIcon },
	mixins: [dialogMixin],
	props: { id: { type: [String, Number], required: true } },
	data() {
		return {
			poll: null,
			results: null,
			loading: true,
			notFound: false,
			submitting: false,
			closing: false,
			deleting: false,
		}
	},
	computed: {
		// Spiegelt exakt die Server-Freigabe in denyResultsAccess():
		// Beteiligte:r (wahlberechtigt oder Ersteller:in) und
		//  - bei "Ergebnisse verbergen": erst wenn geschlossen,
		//  - sonst: geschlossen ODER selbst abgestimmt.
		canSeeResults() {
			if (!this.poll) {
				return false
			}
			if (!(this.poll.isEligible || this.poll.isOwner)) {
				return false
			}
			if (this.poll.status === 'closed') {
				return true
			}
			if (this.poll.hideResults) {
				return false
			}
			return this.poll.hasVoted
		},
		exportUrl() {
			return api.resultsExportUrl(this.id)
		},
		// Nur-Anzeige: einheitliche Frist-/Status-Beschriftung (Kopfzeile).
		deadlineLabel() {
			if (!this.poll) {
				return ''
			}
			return formatDeadline(this.poll.closesAt, this.poll.status).label
		},
	},
	async created() {
		await this.load(true)
	},
	methods: {
		async load(withSpinner = false) {
			if (withSpinner) {
				this.loading = true
			}
			this.notFound = false
			try {
				const { data } = await api.getPoll(this.id)
				this.poll = data
				// Ergebnisse nur laden, wenn der Server sie auch freigeben würde.
				if (this.canSeeResults) {
					await this.loadResults()
				}
			} catch (e) {
				if (e?.response?.status === 404) {
					this.notFound = true
				} else {
					showError(apiError(e, t('himitsu', 'The poll could not be loaded.')))
				}
			} finally {
				this.loading = false
			}
		},
		async loadResults() {
			const { data } = await api.results(this.id)
			this.results = data
		},
		async submitVote(payload) {
			this.submitting = true
			try {
				await api.vote(this.id, payload)
				showSuccess(t('himitsu', 'Your vote was saved.'))
				await this.load()
			} catch (e) {
				showError(apiError(e, t('himitsu', 'Your vote could not be saved.')))
			} finally {
				this.submitting = false
			}
		},
		async doClose() {
			this.closing = true
			try {
				await api.close(this.id)
				this.hideDialog()
				showSuccess(t('himitsu', 'The poll was closed.'))
				await this.load()
			} catch (e) {
				showError(apiError(e, t('himitsu', 'The poll could not be closed.')))
			} finally {
				this.closing = false
			}
		},
		async doDelete() {
			this.deleting = true
			try {
				await api.remove(this.id)
				this.hideDialog()
				showSuccess(t('himitsu', 'The poll was deleted.'))
				// Die Abstimmung existiert nicht mehr → zurück zur Übersicht.
				this.$router.push('/')
			} catch (e) {
				showError(apiError(e, t('himitsu', 'The poll could not be deleted.')))
			} finally {
				this.deleting = false
			}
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
.sv-backbtn {
	margin-bottom: 8px;
	padding-left: 0;
}
.sv-head {
	display: flex;
	align-items: flex-start;
	gap: 10px;
	flex-wrap: wrap;
	margin-bottom: 4px;
}
.sv-head__title {
	flex: 1 1 200px;
}
.sv-desc {
	margin: 0 0 12px;
	white-space: pre-wrap;
	color: var(--sv-muted);
}
.sv-frist {
	display: flex;
	align-items: center;
	gap: 6px;
	margin: 0 0 16px;
}
.sv-panel {
	border: 1px solid var(--sv-border);
	border-radius: var(--sv-radius-lg, 12px);
	background: var(--sv-bg);
	padding: 20px;
	margin-bottom: 16px;
}
.sv-status-line {
	margin: 0 0 12px;
	font-weight: 500;
}
.sv-export {
	display: inline-block;
	margin-top: 16px;
	font-size: 14px;
	color: var(--sv-primary);
	text-decoration: none;
}
.sv-export:hover {
	text-decoration: underline;
}
.sv-owner {
	border-top: 1px solid var(--sv-border);
	padding-top: 12px;
	margin-top: 4px;
}
.sv-owner__label {
	display: flex;
	align-items: center;
	gap: 6px;
	margin: 0 0 8px;
}
.sv-owner__actions {
	display: flex;
	gap: 8px;
	flex-wrap: wrap;
}
.sv-owner__note {
	display: flex;
	align-items: flex-start;
	gap: 6px;
	margin: 10px 0 0;
}
.sv-owner__note svg {
	flex: none;
	margin-top: 1px;
}
.sv-center {
	display: flex;
	justify-content: center;
	padding: 64px 0;
}
.sv-confirm {
	padding: 24px 28px 28px;
}
.sv-confirm__title {
	margin: 0 0 12px;
	font-size: 18px;
	font-weight: 700;
}
.sv-confirm__text {
	margin: 0 0 24px;
	color: var(--sv-text);
}
.sv-confirm__actions {
	display: flex;
	justify-content: flex-end;
	gap: 8px;
}
</style>
