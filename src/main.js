import { createApp } from 'vue'
import { createRouter, createWebHistory } from 'vue-router'
import { generateUrl } from '@nextcloud/router'
import App from './App.vue'
import { installL10n } from './l10n.js'
import { routerBase } from './routerBase.js'
import './css/designsystem.css'

const router = createRouter({
	// The base as the page was opened: Nextcloud serves the app as /apps/himitsu/ and /index.php/apps/himitsu/
	history: createWebHistory(routerBase(window.location.pathname, generateUrl('/apps/himitsu'))),
	routes: [
		{ path: '/', component: () => import('./views/PollList.vue') },
		{ path: '/poll/:id', component: () => import('./views/PollDetail.vue'), props: true },
		// a path the app does not know shows the list, never an empty page
		{ path: '/:pathMatch(.*)*', redirect: '/' },
	],
})

installL10n(createApp(App)).use(router).mount('#himitsu-app')
