import { createRoot } from 'react-dom/client';
import Tracker from '../app/tracker';
import '../app/globals.css';
import '../app/guide.css';
createRoot(document.getElementById('root')!).render(<Tracker />);
