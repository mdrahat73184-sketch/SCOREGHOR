import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';

createRoot(document.getElementById('root')!).render(<App />);
(window as unknown as {__SCOREGHOR_BOOTED__?: boolean}).__SCOREGHOR_BOOTED__ = true;
