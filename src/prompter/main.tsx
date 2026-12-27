import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '../styles/tokens.css';
import '../styles/prompter.css';
import { startHints } from '../lib/hints';
import { Prompter } from './Prompter';

startHints();

createRoot(document.getElementById('root')!).render(<StrictMode><Prompter /></StrictMode>);
