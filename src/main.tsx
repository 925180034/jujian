import { createRoot } from 'react-dom/client';
import '../design-systems/jujian/tokens.css';
import './style.css';
import App from './App';

createRoot(document.getElementById('root')!).render(<App />);

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {
      // Local records are available even if the platform disallows offline loading.
    });
  });
}
