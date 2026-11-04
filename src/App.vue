<template>
	<NcContent app-name="himitsu">
		<NcAppContent>
			<SvIconSprite />
			<router-view />
		</NcAppContent>
	</NcContent>
</template>

<script>
import NcContent from '@nextcloud/vue/components/NcContent'
import NcAppContent from '@nextcloud/vue/components/NcAppContent'
import SvIconSprite from './components/SvIconSprite.vue'

export default {
	name: 'App',
	components: { NcContent, NcAppContent, SvIconSprite },
}
</script>
