import React from 'react';
import ReaderShell from './pages/ReaderShell.jsx';
import { ToastProvider } from './components/Toast.jsx';

export default function App() {
  return (
    <ToastProvider>
      <ReaderShell />
    </ToastProvider>
  );
}

