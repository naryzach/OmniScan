import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { ErrorBoundary } from './shell/ErrorBoundary';
import './index.css';
import { initTheme } from './ui/theme';
import { applyFeel } from './ui/feel';
import { SessionStorage } from './services/storage/sessionStorage';
import { obd } from './state/obdController';

initTheme();
applyFeel();

SessionStorage.onSaveError = () => obd.toast('error', 'Could not save the drive. Check the phone has free space.');

// saved drives are read before the first screen asks for them; never wait on them for long
const drives = SessionStorage.init();
void Promise.race([drives, new Promise(done => setTimeout(done, 4000))]).then(() => {
  ReactDOM.createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
      <ErrorBoundary>
        <App />
      </ErrorBoundary>
    </React.StrictMode>
  );
});
