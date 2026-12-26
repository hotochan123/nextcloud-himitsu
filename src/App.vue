<template>
	<NoAccess v-if="access.pageGone" />
	<NcContent v-else app-name="himitsu">
		<NcAppContent>
			<SvIconSprite />
			<!-- One instance per address: a jump in the browser's history from one poll to another must not leave the first one on
				the page while its buttons already mean the second -->
			<router-view v-slot="{ Component, route }">
				<component :is="Component" :key="route.path" />
			</router-view>
		</NcAppContent>
	</NcContent>
</template>

<script>
import NcContent from '@nextcloud/vue/components/NcContent'
import NcAppContent from '@nextcloud/vue/components/NcAppContent'
import NoAccess from './components/NoAccess.vue'
import SvIconSprite from './components/SvIconSprite.vue'
import access from './access.js'

export default {
	name: 'App',
	components: { NcContent, NcAppContent, NoAccess, SvIconSprite },
	computed: {
		access: () => access,
	},
}
</script>
