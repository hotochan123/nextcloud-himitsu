import { createApp } from 'vue'
import { createRouter, createWebHistory } from 'vue-router'
import { generateUrl } from '@nextcloud/router'
import App from './App.vue'
import { installL10n } from './l10n.js'
import './css/designsystem.css'

const router = createRouter({
	history: createWebHistory(generateUrl('/apps/himitsu')),
	routes: [
		{ path: '/', component: () => import('./views/PollList.vue') },
		{ path: '/poll/:id', component: () => import('./views/PollDetail.vue'), props: true },
	],
})

installL10n(createApp(App)).use(router).mount('#himitsu-app')
