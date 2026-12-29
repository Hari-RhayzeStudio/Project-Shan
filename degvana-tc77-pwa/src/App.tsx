import React, { useEffect, useState } from 'react';
import { CaptureHistory } from './pages/CaptureHistory';
import { CapturePhotos } from './pages/CapturePhotos';
import { Login } from './pages/Login';
import { ScanBarcode } from './pages/ScanBarcode';
import { syncAllPending } from './services/syncService';
import type { ProductCatalogItem } from './types';

type View = 'scan' | 'capture' | 'history';

export const App: React.FC = () => {
  const [operatorId, setOperatorId] = useState<string | null>(null);
  const [view, setView] = useState<View>('scan');
  const [activeProduct, setActiveProduct] = useState<ProductCatalogItem | null>(null);
  const [isOnline, setIsOnline] = useState<boolean>(navigator.onLine);

  useEffect(() => {
    const handleOnline = () => {
      setIsOnline(true);
      void syncAllPending();
    };
    const handleOffline = () => setIsOnline(false);
    const handleVisibility = () => {
      if (document.visibilityState === 'visible' && navigator.onLine) {
        void syncAllPending();
      }
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, []);

  if (!operatorId) {
    return (
      <main className="container">
        <Login onLogin={setOperatorId} />
      </main>
    );
  }

  return (
    <div className="app-shell">
      <header className="topbar">
        <div>
          <strong>Degvana TC77</strong>
          <span className={`net-dot ${isOnline ? 'online' : 'offline'}`}>
            {isOnline ? 'Online' : 'Offline'}
          </span>
        </div>
        <div className="row gap">
          <span className="small-text">{operatorId}</span>
          <button
            type="button"
            className="btn secondary small"
            onClick={() => {
              setOperatorId(null);
              setActiveProduct(null);
              setView('scan');
            }}
          >
            Logout
          </button>
        </div>
      </header>

      <nav className="nav-tabs">
        <button
          type="button"
          className={view === 'scan' || view === 'capture' ? 'active' : ''}
          onClick={() => {
            setActiveProduct(null);
            setView('scan');
          }}
        >
          Scan & Capture
        </button>
        <button
          type="button"
          className={view === 'history' ? 'active' : ''}
          onClick={() => setView('history')}
        >
          History & Sync
        </button>
      </nav>

      <main className="container">
        {view === 'scan' && (
          <ScanBarcode
            onProceedToCapture={(product) => {
              setActiveProduct(product);
              setView('capture');
            }}
            onViewHistory={() => setView('history')}
          />
        )}

        {view === 'capture' && activeProduct && (
          <CapturePhotos
            operatorId={operatorId}
            product={activeProduct}
            onComplete={() => {
              setActiveProduct(null);
              setView('history');
            }}
            onCancel={() => {
              setActiveProduct(null);
              setView('scan');
            }}
          />
        )}
        {view === 'history' && (
          <CaptureHistory
            onResumeDraft={(product) => {
              setActiveProduct(product);
              setView('capture');
            }}
          />
        )}
      </main>
    </div>
  );
};

export default App;