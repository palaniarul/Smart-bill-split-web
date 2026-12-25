import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import type { RouteKey } from './routes';

export const MAX_ROUTE_RETRIES = 2;

export interface RouteErrorBoundaryProps {
  readonly routeKey: RouteKey | 'shared_trip';
  readonly routeLabel: string;
  readonly children: ReactNode;
  readonly onRetry?: () => void;
  readonly onReload?: () => void;
  readonly reloadDisabled?: boolean;
  readonly reloadBlockedMessage?: string | null;
}

interface RouteErrorBoundaryState {
  readonly hasError: boolean;
  readonly message: string;
  readonly retryCount: number;
}

/**
 * Route-level ErrorBoundary isolating lazy-loaded view and chunk-load failures
 * inside `<main>` so the application navigation shell stays usable.
 *
 * - Logs errors explicitly (never swallows).
 * - Resets automatically when navigating to a different route.
 * - Caps manual retries (`MAX_ROUTE_RETRIES`) and never triggers automatic retry loops.
 */
export class RouteErrorBoundary extends Component<
  RouteErrorBoundaryProps,
  RouteErrorBoundaryState
> {
  state: RouteErrorBoundaryState = {
    hasError: false,
    message: '',
    retryCount: 0,
  };

  static getDerivedStateFromError(error: Error): Partial<RouteErrorBoundaryState> {
    return {
      hasError: true,
      message: error.message || 'Unable to load this view.',
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error(
      `Route view error (${this.props.routeKey}):`,
      error,
      info.componentStack,
    );
  }

  componentDidUpdate(prevProps: RouteErrorBoundaryProps): void {
    if (prevProps.routeKey !== this.props.routeKey && (this.state.hasError || this.state.retryCount > 0)) {
      this.setState({
        hasError: false,
        message: '',
        retryCount: 0,
      });
    }
  }

  private handleRetry = (): void => {
    if (this.state.retryCount >= MAX_ROUTE_RETRIES) {
      return;
    }
    this.setState((prev) => ({
      hasError: false,
      message: '',
      retryCount: prev.retryCount + 1,
    }));
    this.props.onRetry?.();
  };

  private handleReload = (): void => {
    if (this.props.reloadDisabled) {
      return;
    }
    if (this.props.onReload) {
      this.props.onReload();
    } else {
      window.location.reload();
    }
  };

  override render(): ReactNode {
    if (this.state.hasError) {
      const canRetry = this.state.retryCount < MAX_ROUTE_RETRIES;
      const reloadDisabled = Boolean(this.props.reloadDisabled);

      return (
        <section
          role="alert"
          className="rounded-2xl border border-rose-200 bg-white p-6 shadow-xs"
        >
          <div className="flex items-start gap-3">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-rose-700" aria-hidden="true" />
            <div className="min-w-0 flex-1">
              <h2 className="text-lg font-semibold text-slate-900">
                Unable to load {this.props.routeLabel}
              </h2>
              <p className="mt-1.5 text-sm leading-relaxed text-slate-600">
                This section failed to load. If you are offline or a newer version was recently
                deployed, retry loading or reload the page. You can keep using other sections from
                the navigation menu.
              </p>
              <p className="mt-3 rounded-lg bg-slate-50 p-3 font-mono text-xs text-slate-700">
                {this.state.message}
              </p>
              {!canRetry && (
                <p className="mt-3 text-xs font-medium text-rose-800">
                  Retry limit reached ({MAX_ROUTE_RETRIES} attempts). Reload the page to fetch the
                  latest app files.
                </p>
              )}
              {reloadDisabled && this.props.reloadBlockedMessage && (
                <p className="mt-3 text-xs font-medium text-amber-900">
                  {this.props.reloadBlockedMessage}
                </p>
              )}
              <div className="mt-4 flex flex-wrap gap-3">
                <button
                  type="button"
                  disabled={!canRetry}
                  onClick={this.handleRetry}
                  className="inline-flex min-h-[48px] items-center gap-2 rounded-xl bg-brand-700 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-brand-800 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <RefreshCw className="h-4 w-4" aria-hidden="true" />
                  Retry{canRetry ? ` (${MAX_ROUTE_RETRIES - this.state.retryCount} left)` : ''}
                </button>
                <button
                  type="button"
                  disabled={reloadDisabled}
                  onClick={this.handleReload}
                  className="min-h-[48px] rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-800 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  Reload Page
                </button>
              </div>
              <p className="mt-4 text-xs text-slate-500">
                Your local IndexedDB records have not been deleted by this screen.
              </p>
            </div>
          </div>
        </section>
      );
    }

    return this.props.children;
  }
}
