<template>
	<div class="sv-page">
		<router-link ref="back" to="/" class="sv-btn sv-btn--tertiary sv-backbtn">
			<SvIcon name="chevron" style="transform:rotate(90deg)" /> {{ t('himitsu', 'All polls') }}
		</router-link>

		<div v-if="loading" class="sv-center">
			<NcLoadingIcon :size="44" />
		</div>

		<div v-else-if="notFound" class="sv-notice sv-notice--neutral">
			<SvIcon name="info" extra-class="sv-ico" />
			<div><b>{{ t('himitsu', 'Poll not found') }}</b>{{ t('himitsu', 'This poll does not exist, or you have no access to it.') }}</div>
		</div>

		<LoadFailed v-else-if="failed"
			:text="t('himitsu', 'The poll could not be loaded.')"
			:detail="failed.reason"
			:busy="retrying"
			@retry="retry"
			@focus-lost="focusHead" />

		<template v-else-if="poll">
			<div class="sv-head">
				<h2 ref="title" tabindex="-1" class="sv-t-page sv-head__title" :lang="lang">{{ poll.title }}</h2>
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

			<!-- Who the poll is for (groups, teams, people), never who has voted. -->
			<p v-if="voterNames" class="sv-t-sm sv-voters-line">
				<SvIcon name="users" /> <span>{{ t('himitsu', 'For: {names}', { names: voterNames }) }}</span>
			</p>

			<!-- While the poll is open nobody gets a result: an interim one would give away single votes. -->
			<div v-if="poll.status === 'open'" ref="untilEnd" tabindex="-1" class="sv-notice sv-notice--neutral sv-until-end">
				<SvIcon :name="poll.hasVoted ? 'check-circle' : 'clock'" extra-class="sv-ico" />
				<div v-if="poll.hasVoted"><b>{{ t('himitsu', 'You have already voted.') }}</b>{{ t('himitsu', 'The result appears here once the poll has ended. Until then nobody sees an interim result, not even the creator.') }}</div>
				<div v-else><b>{{ t('himitsu', 'Results only after the end') }}</b>{{ t('himitsu', 'Until then nobody sees an interim result, not even the creator.') }}</div>
			</div>

			<!-- No empty panel: whoever has voted in an open poll reads only the notice above. -->
			<div v-if="canSeeResults || !poll.isEligible || !poll.hasVoted" class="sv-panel">
				<div v-if="canSeeResults">
					<!-- The poll closed while this page held an answer that was not sent: it must not look counted. -->
					<div v-if="notCast" class="sv-notice sv-notice--warn sv-notcast" role="alert">
						<SvIcon name="info" extra-class="sv-ico" />
						<div><b>{{ t('himitsu', 'Your vote was not cast') }}</b>{{ t('himitsu', 'The poll closed before your binding vote.') }}</div>
					</div>
					<p class="sv-status-line">
						{{ poll.endedWithAccount ? t('himitsu', 'The poll ended early because the account of its creator was deleted.') : t('himitsu', 'The poll is closed.') }}
					</p>
					<LoadFailed v-if="resultsFailed"
						:text="t('himitsu', 'The result could not be loaded.')"
						:detail="resultsFailed.reason"
						:busy="retrying"
						@retry="retry" />
					<ResultsView v-else ref="results" :results="results" :mode="poll.mode" />
					<!-- a link, so a new tab works too; a plain click fetches the file and stays on the page whatever comes back -->
					<a v-if="results" :href="exportUrl" class="sv-export" :aria-busy="exporting ? 'true' : undefined" @click.exact.prevent="exportCsv">
						{{ t('himitsu', 'Export result as CSV') }} <SvIcon v-if="exporting" name="spinner" extra-class="sv-spin" />
					</a>
				</div>

				<div v-else-if="!poll.isEligible" class="sv-notice sv-notice--neutral">
					<SvIcon name="info" extra-class="sv-ico" />
					<div><b>{{ t('himitsu', 'You are not eligible to vote here') }}</b>{{ t('himitsu', 'This is not an error — this poll is for another team.') }}</div>
				</div>

				<VoteForm v-else
					ref="voteForm"
					:mode="poll.mode"
					:options="poll.options"
					:max-selections="poll.maxSelections || 0"
					:max-resistance="poll.thresholdPercent / 10"
					:submitting="submitting"
					@submit="submitVote" />
			</div>

			<div v-if="poll.isOwner" class="sv-owner">
				<p class="sv-t-sm sv-owner__label">
					<SvIcon name="users" /> {{ t('himitsu', 'As the creator') }}
				</p>
				<div class="sv-owner__actions">
					<button v-if="poll.status === 'open'" type="button" class="sv-btn sv-btn--danger" @click="openDialog('close', $event)">
						<SvIcon name="lock" /> {{ t('himitsu', 'Close poll') }}
					</button>
					<button v-if="poll.canDelete" type="button" class="sv-btn sv-btn--danger" :aria-busy="counting ? 'true' : undefined" @click="askDelete">
						<SvIcon v-if="counting" name="spinner" extra-class="sv-spin" /><SvIcon v-else name="trash" /> {{ t('himitsu', 'Delete poll') }}
					</button>
				</div>
				<p v-if="poll.deleteDistributesResult" class="sv-hint sv-owner__note">
					<SvIcon name="info" /> {{ t('himitsu', 'Before deleting, all eligible voters get the result, by email with CSV or, without an email address, in short as a notification.') }}
				</p>
			</div>

			<SmallDialog v-if="dialog === 'close'" :show="dialogShown" :busy="closing" class="sv-confirm" label-id="sv-close-title" :title="t('himitsu', 'Close poll')" @cancel="hideDialog">
				<p class="sv-confirm__text">
					{{ t('himitsu', 'After closing,') }} <strong>{{ t('himitsu', 'nobody can vote any more') }}</strong>
					{{ t('himitsu', 'and the poll cannot be reopened.') }}
				</p>
				<template #actions>
					<button type="button" class="sv-btn sv-btn--secondary" :disabled="closing" @click="hideDialog">{{ t('himitsu', 'Cancel') }}</button>
					<button type="button" class="sv-btn sv-btn--primary" :disabled="closing" @click="doClose">
						<SvIcon v-if="closing" name="spinner" extra-class="sv-spin" />
						{{ closing ? t('himitsu', 'Closing …') : t('himitsu', 'Close') }}
					</button>
				</template>
			</SmallDialog>

			<SmallDialog v-if="dialog === 'delete'" :show="dialogShown" :busy="deleting" class="sv-confirm" label-id="sv-delete-title" :title="t('himitsu', 'Delete poll')" :stack="!!poll.deleteDistributesResult" @cancel="hideDialog">
				<p class="sv-confirm__text">
					<template v-if="poll.deleteDistributesResult">
						{{ t('himitsu', 'First the result is') }} <strong>{{ t('himitsu', 'sent to all eligible voters') }}</strong>
						{{ t('himitsu', '— by email (overview + CSV) and as a notification. Then the poll is') }}
						<strong>{{ t('himitsu', 'permanently') }}</strong> {{ t('himitsu', 'deleted.') }}
					</template>
					<template v-else-if="poll.status === 'open'">
						{{ t('himitsu', 'This poll is still running.') }} <strong>{{ lostVotes }}</strong>
						{{ t('himitsu', 'There will be no result, and the eligible voters are told that the poll was deleted.') }}
					</template>
					<template v-else>
						{{ t('himitsu', 'This closed poll has no votes and is') }}
						<strong>{{ t('himitsu', 'permanently') }}</strong> {{ t('himitsu', 'deleted.') }}
					</template>
				</p>
				<p v-if="poll.deleteDistributesResult" class="sv-confirm__more">
					{{ t('himitsu', 'Anyone without an email address only gets the short result as a notification.') }}
				</p>
				<template #actions>
					<button type="button" class="sv-btn sv-btn--secondary" :disabled="deleting" @click="hideDialog">{{ t('himitsu', 'Cancel') }}</button>
					<button type="button" class="sv-btn sv-btn--danger-solid" :disabled="deleting" @click="doDelete">
						<SvIcon v-if="deleting" name="spinner" extra-class="sv-spin" />
						{{ deleting ? t('himitsu', 'Working …') : (poll.deleteDistributesResult ? t('himitsu', 'Send result and delete') : t('himitsu', 'Delete')) }}
					</button>
				</template>
			</SmallDialog>
		</template>
	</div>
</template>

<script>
import NcLoadingIcon from '@nextcloud/vue/components/NcLoadingIcon'
import VoteForm from '../components/VoteForm.vue'
import ResultsView from '../components/ResultsView.vue'
import LoadFailed from '../components/LoadFailed.vue'
import SmallDialog from '../components/SmallDialog.vue'
import SvIcon from '../components/SvIcon.vue'
import access from '../access.js'
import api from '../api.js'
import { formatDeadline } from '../format.js'
import { msUntilReload, voterLabel } from '../pollRules.js'
import { focusIsLost, noteArrival } from '../keyboardFocus.js'
import { showSuccess, showError, apiError, failureOf } from '../toast.js'
import { fileNameOf, readBlobError, saveBlob } from '../csvDownload.js'
import { MODAL_LEAVE_MS, dialogMixin } from '../dialog.js'
import { languageTag, n, t } from '../l10n.js'

// The page changes from one poll straight to another (browser history)
let fromPoll = false

export default {
	name: 'PollDetail',
	components: { NcLoadingIcon, VoteForm, ResultsView, LoadFailed, SmallDialog, SvIcon },
	mixins: [dialogMixin],
	props: { id: { type: [String, Number], required: true } },
	data() {
		return {
			poll: null,
			results: null,
			loading: true,
			notFound: false,
			// { reason } while the poll or only its result could not be loaded; reason is the server's, '' without one
			failed: null,
			resultsFailed: null,
			// "Try again" runs
			retrying: false,
			// the poll closed over an answered ballot that was not sent
			notCast: false,
			submitting: false,
			closing: false,
			deleting: false,
			exporting: false,
			// asking how many votes would be lost, before the delete dialog opens
			counting: false,
			// the answer; null = unknown (the request failed)
			votesToLose: null,
			// the account language: the browser hyphenates the title in it
			lang: languageTag(),
		}
	},
	computed: {
		noAccess: () => access.lost,
		voterNames() {
			return (this.poll?.voters || []).map(voterLabel).join(', ')
		},
		// Exactly what the server allows in denyResultsAccess(): somebody who is
		// part of the poll (eligible or its creator), and the poll is closed.
		canSeeResults() {
			if (!this.poll) {
				return false
			}
			if (!(this.poll.isEligible || this.poll.isOwner)) {
				return false
			}
			return this.poll.status === 'closed'
		},
		lostVotes() {
			if (this.votesToLose === null) {
				return t('himitsu', 'All votes already cast will be lost for good.')
			}
			return this.votesToLose === 0
				? t('himitsu', 'Nobody has voted yet; the poll will be deleted for good.')
				: n('himitsu', '%n vote already cast will be lost for good.', '%n votes already cast will be lost for good.', this.votesToLose)
		},
		exportUrl() {
			return api.resultsExportUrl(this.id)
		},
		// The deadline or the end in the head of the page, worded as in the list.
		deadlineLabel() {
			if (!this.poll) {
				return ''
			}
			return formatDeadline(this.poll.closesAt, this.poll.status, this.poll.closedAt).label
		},
	},
	watch: {
		// "No access" takes the place of the page as soon as an open dialog has faded out (App.vue)
		noAccess() {
			if (this.dialog) {
				this.hideDialog()
			}
		},
	},
	beforeRouteEnter: noteArrival,
	// App.vue makes a new page for the other poll, but vue-router calls no beforeRouteEnter for it.
	beforeRouteUpdate(to, from) {
		fromPoll = to.path !== from.path
	},
	async created() {
		this.arrived = fromPoll
		fromPoll = false
		await this.load(true)
	},
	beforeUnmount() {
		this.left = true
		clearTimeout(this.deadlineTimer)
	},
	methods: {
		// A page left open past the deadline: load the poll again then, so the ballot gives way to the results.
		watchDeadline() {
			clearTimeout(this.deadlineTimer)
			const ms = this.left ? null : msUntilReload(this.poll, Date.now())
			if (ms !== null) {
				this.deadlineTimer = setTimeout(() => this.load(false, true), ms)
			}
		},
		// quiet = asked by the timer, not by the user: while the poll is still open a failed try says nothing and is repeated.
		// keep = a failure leaves the page as it is (answers on a ballot that was refused) and is said in a message.
		async load(withSpinner = false, quiet = false, keep = false) {
			if (withSpinner) {
				this.loading = true
			}
			this.notFound = false
			const held = !focusIsLost()
			try {
				const { data } = await api.getPoll(this.id)
				if (data.hasVoted) {
					// the vote was still on its way when the page asked at the deadline
					this.notCast = false
				} else if (data.status === 'closed' && this.$refs.voteForm?.started) {
					this.notCast = true
				}
				this.poll = data
				this.failed = null
				if (data.status === 'closed' && this.dialog === 'close') {
					// nothing left to close
					this.hideDialog()
				}
				// ask for the results only when the server would give them
				if (this.canSeeResults) {
					await this.loadResults()
				}
			} catch (e) {
				if (this.noAccess) {
					return
				}
				if (e?.response?.status === 404) {
					this.notFound = true
					this.failed = null
					this.poll = null
				} else if (keep) {
					showError(apiError(e, t('himitsu', 'The poll could not be loaded.')))
				} else if (!quiet) {
					// what stood here is out of date: after a vote that was cast the old ballot must not come back
					await this.dialogGone()
					this.failed = failureOf(e)
					this.poll = null
				}
			} finally {
				this.loading = false
				this.watchDeadline()
				if (this.arrived) {
					this.arrived = false
					// unless Tab has moved on while the page was loading
					if (focusIsLost()) {
						this.focusHead()
					}
				} else if (held) {
					this.focusIfLost()
				}
			}
		},
		// The ballot or a button went away with the keyboard focus: on to what took its place.
		async focusIfLost() {
			await this.$nextTick()
			// a dialog that fades out takes the focus with it
			if (focusIsLost(this.dialogShown ? null : '.sv-small-dialog') && !this.left) {
				const voted = this.poll?.hasVoted ? this.$refs.untilEnd : null
				;(this.$refs.results?.$refs.title ?? voted ?? this.$refs.title ?? this.$refs.back?.$el)?.focus()
			}
		},
		// A failure keeps the page and is said in the place of the result; only a poll that is gone ends it (load()).
		async loadResults() {
			try {
				const { data } = await api.results(this.id)
				this.results = data
				this.resultsFailed = null
			} catch (e) {
				if (e?.response?.status === 404 || this.noAccess) {
					throw e
				}
				this.resultsFailed = failureOf(e)
			}
		},
		async retry() {
			this.retrying = true
			await this.load()
			this.retrying = false
		},
		// The button "Try again" went away with the keyboard focus.
		async focusHead() {
			await this.$nextTick()
			;(this.$refs.title ?? this.$refs.back?.$el)?.focus({ preventScroll: true })
		},
		// What the message of a failed action says: the server's reason, or what failed when the page says the reason itself.
		failure(error, text) {
			return this.noAccess ? text : apiError(error, text)
		},
		// NcModal must not be unmounted before it has faded out (dialog.js).
		async dialogGone() {
			if (this.dialog) {
				this.hideDialog()
				await new Promise(resolve => setTimeout(resolve, MODAL_LEAVE_MS))
			}
		},
		// An action was answered with 404: "Poll not found" takes the place of the poll, and the message says what failed.
		async showGone(message) {
			showError(message)
			await this.dialogGone()
			if (this.left) {
				return
			}
			this.notFound = true
			// nothing left to ask for at the deadline, or the old ballot would come back for a moment each time
			this.poll = null
			this.watchDeadline()
			// the control that had the keyboard focus is gone
			await this.$nextTick()
			this.$refs.back?.$el.focus()
		},
		async exportCsv() {
			if (this.exporting) {
				return
			}
			this.exporting = true
			try {
				const { data, headers } = await api.exportResults(this.id)
				if (!this.left) {
					saveBlob(data, fileNameOf(headers['content-disposition'], `poll-${this.id}.csv`))
				}
			} catch (e) {
				const failed = t('himitsu', 'The result could not be exported.')
				if (e?.response?.status === 404) {
					// deleted meanwhile, or this account is no longer part of it
					await this.showGone(failed)
				} else {
					showError(this.failure(await readBlobError(e), failed))
				}
			} finally {
				this.exporting = false
			}
		},
		async submitVote(payload) {
			this.submitting = true
			try {
				await api.vote(this.id, payload)
				showSuccess(t('himitsu', 'Your vote was saved.'))
				await this.load()
			} catch (e) {
				if (e?.response?.status === 404) {
					// the poll was deleted meanwhile, or this account is no longer part of it: no ballot to give here
					await this.showGone(t('himitsu', 'Your vote could not be saved.'))
					return
				}
				showError(this.failure(e, t('himitsu', 'Your vote could not be saved.')))
				if (e?.response?.status === 403 && !this.noAccess) {
					// no vote to give here any more (closed, voted elsewhere): show where the poll stands
					await this.load(false, false, true)
				}
			} finally {
				this.submitting = false
			}
		},
		// Its creator always finds a poll that exists, so a 404 on closing or deleting means that it is gone.
		deletedText() {
			return t('himitsu', 'This poll was already deleted.')
		},
		async doClose() {
			this.closing = true
			try {
				await api.close(this.id)
				this.hideDialog()
				showSuccess(t('himitsu', 'The poll was closed.'))
				await this.load()
			} catch (e) {
				if (e?.response?.status === 404) {
					await this.showGone(this.deletedText())
					return
				}
				showError(this.failure(e, t('himitsu', 'The poll could not be closed.')))
			} finally {
				this.closing = false
			}
		},
		// The dialog opens once it can say how many votes are lost, so no sentence in it changes afterwards.
		async askDelete(event) {
			const opener = event.currentTarget // empty after the first await
			if (this.counting) {
				return
			}
			if (this.poll.status === 'open') {
				this.counting = true
				try {
					const { data } = await api.votesToLose(this.id)
					this.votesToLose = data.votes
				} catch (e) {
					if (e?.response?.status === 404 && !this.left) {
						await this.showGone(this.deletedText())
						return
					}
					// offline, too slow or asked too often: deleting works all the same, the dialog then says "all votes"
					this.votesToLose = null
				} finally {
					this.counting = false
				}
				if (this.noAccess) {
					showError(t('himitsu', 'The poll could not be deleted.'))
					return
				}
				if (this.left || !this.poll || this.dialogShown) {
					return
				}
			}
			this.openDialog('delete', { currentTarget: opener })
		},
		async doDelete() {
			this.deleting = true
			try {
				await api.remove(this.id)
				this.hideDialog()
				showSuccess(t('himitsu', 'The poll was deleted.'))
				// the poll is gone: back to the list
				this.$router.push('/')
			} catch (e) {
				if (e?.response?.status === 404) {
					await this.showGone(this.deletedText())
					return
				}
				showError(this.failure(e, t('himitsu', 'The poll could not be deleted.')))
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
	--sv-b-margin: 0 0 8px;
	--sv-b-pad: 8px 12px 8px 0;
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
.sv-voters-line {
	display: flex;
	align-items: flex-start;
	gap: 6px;
	margin: -8px 0 16px;
	overflow-wrap: anywhere;
}
.sv-voters-line :deep(svg) {
	flex: none;
	margin-top: 2px;
}
.sv-panel {
	border: 1px solid var(--sv-border);
	border-radius: var(--sv-radius-lg, 12px);
	background: var(--sv-bg);
	padding: 20px;
	margin-bottom: 16px;
}
.sv-notcast,
.sv-until-end {
	margin-bottom: 16px;
}
.sv-status-line {
	margin: 0 0 12px;
	font-weight: 500;
}
.sv-export {
	display: inline-flex;
	align-items: center;
	gap: 6px;
	min-height: 44px;
	margin-top: 8px;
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
.sv-confirm__text {
	margin: 0;
}
.sv-confirm__more {
	margin: 12px 0 0;
}
</style>
