import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './ui/App';
import { app } from './ui/contexte';
import './ui/styles.css';

void app.demarrer();
createRoot(document.getElementById('racine')!).render(<StrictMode><App /></StrictMode>);
