import { createApp } from 'vue'
import AdminSettings from './views/AdminSettings.vue'
import { installL10n } from './l10n.js'
import './css/designsystem.css'

installL10n(createApp(AdminSettings)).mount('#himitsu-admin-settings')
