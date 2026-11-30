import React from 'react';

interface State {
  error: Error | null;
}

/** Shows a way out instead of a blank screen if a component crashes while rendering. */
export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error('OmniScan UI error:', error, info.componentStack);
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="flex min-h-full flex-col items-center justify-center gap-4 bg-[#080c14] px-6 text-center text-slate-100 pt-safe pb-safe">
        <div className="text-xl font-bold">Something went wrong</div>
        <p className="max-w-sm text-sm text-slate-400">
          OmniScan hit an unexpected error. Your saved drives are safe. Reloading usually fixes it.
        </p>
        <pre className="max-h-32 max-w-full overflow-auto rounded-xl bg-black/40 p-3 text-left text-xs text-slate-400">{this.state.error.message}</pre>
        <button onClick={() => window.location.reload()} className="h-11 rounded-xl bg-cyan-500 px-6 font-semibold text-slate-950">
          Reload
        </button>
      </div>
    );
  }
}
