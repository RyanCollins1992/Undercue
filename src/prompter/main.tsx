import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '../styles/tokens.css';
import '../styles/prompter.css';
import { Prompter } from './Prompter';

createRoot(document.getElementById('root')!).render(<StrictMode><Prompter /></StrictMode>);
