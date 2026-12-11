import { createApp } from 'vue';
import { createPinia } from 'pinia';
import PrimeVue from 'primevue/config';
import ToastService from 'primevue/toastservice';
import App from './App.vue';
import router from './router';
import { BqlAuraPreset } from './theme/bqlAura';
import { useThemeStore } from './stores/theme';
import './styles/tokens.css';
import './styles/base.css';

const app = createApp(App);
const pinia = createPinia();

app.use(pinia);
app.use(router);
app.use(PrimeVue, {
  theme: {
    preset: BqlAuraPreset,
    options: {
      darkModeSelector: '.app-dark'
    }
  }
});
app.use(ToastService);

useThemeStore(pinia).init();

app.mount('#app');
