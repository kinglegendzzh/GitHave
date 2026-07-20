import { createApp } from 'vue'
import App from './App.vue'
import router from './router'
import './assets/design-system.css'
import './styles/global.css'

const app = createApp(App)
app.use(router)
app.mount('#app')

console.log('[GitHave Light] Frontend mounted')
