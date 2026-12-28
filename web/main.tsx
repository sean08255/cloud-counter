import '@fontsource-variable/red-hat-display';
import '@fontsource-variable/red-hat-text';
import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
import './style.css';

createRoot(document.getElementById('root')!).render(<App />);
