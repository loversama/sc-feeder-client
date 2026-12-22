import { createApp } from 'vue'
import EventDetailsPage from './pages/EventDetailsPage.vue'
import { loadLearnedPlaces } from './utils/learned-places'

await loadLearnedPlaces()
createApp(EventDetailsPage).mount('#app')
