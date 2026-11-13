import React, { Component, ErrorInfo, ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  error: Error | null;
}

class ErrorBoundary extends Component<Props, State> {
  public state: State = {
    hasError: false,
    error: null,
  };

  public static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error };
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.warn('App captured error in boundary:', error, errorInfo);
  }

  public render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#0d0f17] text-white flex flex-col items-center justify-center p-6 text-center">
          <div className="w-16 h-16 rounded-full overflow-hidden border-2 border-pink-500/40 shadow-lg mb-4 bg-white">
            <img
              src="./assets/aistudio/NABZ_VPN_LOGO_UPDTD_787e0458.png"
              alt="NABZ Logo"
              className="w-full h-full object-cover"
            />
          </div>
          <h2 className="text-xl font-bold mb-2">NABZ TUNNEL VPN</h2>
          <p className="text-sm text-slate-400 max-w-sm mb-5">
            The application encountered a reload event. Tap below to resume the tunnel.
          </p>
          <button
            onClick={() => {
              this.setState({ hasError: false, error: null });
              window.location.reload();
            }}
            className="px-5 py-2.5 rounded-xl bg-pink-600 hover:bg-pink-700 text-white font-bold text-xs shadow-lg transition"
          >
            Reload App
          </button>
        </div>
      );
    }

    return this.props.children;
  }
}

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <App />
  </ErrorBoundary>
);
