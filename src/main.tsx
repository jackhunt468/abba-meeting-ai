import { Component, StrictMode, type ErrorInfo, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    void navigator.serviceWorker.register('/sw.js')
      .catch((error: unknown) => {
        console.error('Service Worker registration failed:', error);
      });
  }, { once: true });
}

interface AppErrorBoundaryState {
  error: Error | null
}

// Jaring pengaman terakhir: kesalahan render tidak pernah membiarkan layar putih.
class AppErrorBoundary extends Component<{ children: ReactNode }, AppErrorBoundaryState> {
  state: AppErrorBoundaryState = { error: null }

  static getDerivedStateFromError(error: Error): AppErrorBoundaryState {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('[ABBA] Kesalahan antarmuka tertangkap:', error, info.componentStack)
  }

  render() {
    const { error } = this.state
    if (!error) return this.props.children
    return (
      <main
        style={{
          minHeight: '100vh',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          gap: '0.85rem',
          padding: '2rem',
          background: '#05080d',
          color: '#e2e8f0',
          fontFamily: 'system-ui, -apple-system, Segoe UI, sans-serif',
          textAlign: 'center'
        }}
      >
        <h1 style={{ fontSize: '1.15rem', margin: 0 }}>Terjadi gangguan tampilan</h1>
        <p style={{ maxWidth: 460, fontSize: '0.85rem', color: '#94a3b8', margin: 0 }}>
          Data rapat Anda tetap tersimpan di perangkat. Muat ulang aplikasi untuk melanjutkan.
        </p>
        <code style={{ maxWidth: 460, fontSize: '0.72rem', color: '#fca5a5', wordBreak: 'break-word' }}>
          {error.message}
        </code>
        <button
          type="button"
          onClick={() => window.location.reload()}
          style={{
            padding: '0.6rem 1.3rem',
            borderRadius: 9,
            border: '1px solid rgba(56,189,248,0.5)',
            background: 'rgba(14,165,233,0.16)',
            color: '#e0f2fe',
            cursor: 'pointer'
          }}
        >
          Muat Ulang Aplikasi
        </button>
      </main>
    )
  }
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AppErrorBoundary>
      <App />
    </AppErrorBoundary>
  </StrictMode>,
)
