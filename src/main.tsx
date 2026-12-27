import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './styles/tokens.css';
import './styles/app.css';
import { startHints } from './lib/hints';
import App from './App';

startHints();

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
