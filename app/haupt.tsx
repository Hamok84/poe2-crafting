import { createRoot } from 'react-dom/client';
import '@fontsource/barlow/latin-400.css';
import '@fontsource/barlow/latin-600.css';
import './stil.css';
import { App } from './App.tsx';

createRoot(document.getElementById('wurzel')!).render(<App />);
