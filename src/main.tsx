import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import { I18nProvider, useI18n } from './lib/i18n';

interface ErrorBoundaryState {
  error: Error | null;
}

const ErrorFallback: React.FC<{ message: string }> = ({ message }) => {
  const { t } = useI18n();
  return (
    <div className="min-h-screen bg-[#0B0D12] text-slate-100 flex items-center justify-center p-6">
      <div className="max-w-lg w-full bg-[#131722] border border-rose-500/40 rounded-xl p-6 space-y-3">
        <h1 className="text-base font-semibold text-white">{t.appErrorTitle}</h1>
        <p className="text-xs text-rose-200 break-words">{message}</p>
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="px-4 py-2 rounded-md bg-blue-600 hover:bg-blue-500 text-xs font-medium text-white"
        >
          {t.reloadStudio}
        </button>
      </div>
    </div>
  );
};

class ErrorBoundary extends React.Component<{ children: React.ReactNode }, ErrorBoundaryState> {
  state: ErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  render() {
    if (this.state.error) {
      return <ErrorFallback message={this.state.error.message} />;
    }
    return this.props.children;
  }
}

createRoot(document.getElementById('root')!).render(
  <I18nProvider>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </I18nProvider>
);
