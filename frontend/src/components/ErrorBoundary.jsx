import { Component } from 'react'

// Without a boundary a render error unmounts the whole app and leaves a blank page. This keeps the
// shell and says what happened. `resetKey` (the path) clears the error when the user navigates away.
// It must work outside the router too, so the way out is a plain link and a reload.
class ErrorBoundary extends Component {
  state = { error: null, resetKey: this.props.resetKey }

  static getDerivedStateFromError(error) {
    return { error }
  }

  // Navigating to another path clears the error.
  static getDerivedStateFromProps(props, state) {
    if (props.resetKey !== state.resetKey) {
      return { error: null, resetKey: props.resetKey }
    }
    return null
  }

  componentDidCatch(error, info) {
    console.error('Render error:', error, info.componentStack)
  }

  render() {
    if (!this.state.error) {
      return this.props.children
    }
    return (
      <div className="mx-auto max-w-xl space-y-4 px-4 py-16" role="alert">
        <h1 className="text-xl font-semibold">Terjadi galat pada halaman ini</h1>
        <p className="text-muted">
          Halaman tidak bisa ditampilkan. Data Anda tidak berubah. Muat ulang halaman, atau kembali ke
          beranda.
        </p>
        <p className="flex flex-wrap gap-2">
          <button
            className="rounded-md bg-primary px-3.5 text-sm font-medium text-on-primary hover:bg-primary-hover"
            onClick={() => window.location.reload()}
            type="button"
          >
            Muat ulang halaman
          </button>
          <a
            className="inline-flex items-center rounded-md border border-line-strong px-3.5 text-sm font-medium hover:bg-inset"
            href="/"
          >
            Ke beranda
          </a>
        </p>
      </div>
    )
  }
}

export default ErrorBoundary
