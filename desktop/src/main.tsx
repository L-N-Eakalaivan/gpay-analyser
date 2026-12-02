import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './index.css';
import { applyTheme, readThemeMode } from './lib/theme';

// Paint the right palette before React mounts: explicit choice, else the OS setting.
applyTheme(readThemeMode());

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
