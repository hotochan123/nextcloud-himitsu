<!-- The page templates/noaccess.php, shown when the access was taken away while the app was open: same texts, same look. -->
<template>
	<div class="sv-noaccess">
		<div id="himitsu-noaccess" class="sv-noaccess__card">
			<h2 ref="title" tabindex="-1">{{ t('himitsu', 'No access to Himitsu') }}</h2>
			<p>{{ t('himitsu', 'This app is not enabled for your account. Please contact an administrator if you need access.') }}</p>
		</div>
	</div>
</template>

<script>
import { t } from '../l10n.js'

export default {
	name: 'NoAccess',
	mounted() {
		// what had the keyboard focus is gone
		this.$refs.title.focus({ preventScroll: true })
	},
	methods: { t },
}
</script>

<style scoped>
/* the element the app hangs in is only as wide as its content */
:global(#himitsu-app:has(> .sv-noaccess)) {
	width: 100%;
}
.sv-noaccess {
	box-sizing: border-box;
	width: 100%;
	padding: 15vh 16px 16px;
}
.sv-noaccess__card {
	box-sizing: border-box;
	max-width: 600px;
	margin: 0 auto;
	padding: 32px 24px;
	text-align: center;
	background-color: var(--color-main-background);
	color: var(--color-main-text);
	border-radius: var(--border-radius-container-large, 16px);
	box-shadow: 0 2px 8px var(--color-box-shadow, rgba(0, 0, 0, .2));
}
.sv-noaccess h2 {
	font-size: 20px;
	font-weight: 700;
	margin: 0 0 12px;
}
.sv-noaccess p {
	color: var(--color-text-maxcontrast);
}
</style>
