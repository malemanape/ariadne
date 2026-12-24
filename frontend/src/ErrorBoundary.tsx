import { Component, type ReactNode } from 'react'

// The last resort: a crash while drawing shows this page instead of a blank one. React only offers this to classes.
export default class ErrorBoundary extends Component<{ children: ReactNode }, { broken: boolean }> {
  state = { broken: false }
  static getDerivedStateFromError = () => ({ broken: true })

  render() {
    if (!this.state.broken) return this.props.children
    return (
      <main className="grid min-h-dvh place-items-center p-4">
        <div role="alert" className="panel max-w-md space-y-4 p-5">
          <h1 className="flex items-center gap-3 text-2xl"><img src="/favicon.svg" alt="" className="size-12" />Ariadne lost the thread</h1>
          <p className="text-soft">Something broke while drawing this page. Your cities are safe: reload to try again.</p>
          <div className="flex flex-wrap gap-2">
            <button className="btn-primary min-h-11" onClick={() => location.reload()}>Reload</button>
            {/* Reload opens the city in the address again, which may be what broke. */}
            <a className="btn inline-flex min-h-11 items-center" href="/">Back to the start</a>
          </div>
        </div>
      </main>
    )
  }
}
