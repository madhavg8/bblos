/**
 * Popup Entry Point
 * 
 * This is the first file that runs when the user clicks the extension icon.
 * It mounts the React app into the popup's HTML page.
 */

import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './styles.css'; // Tailwind CSS + custom styles

// Mount the React app into the #root div defined in index.html
ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
