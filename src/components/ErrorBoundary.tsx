import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';

export interface ErrorBoundaryNavAction {
  label: string;
  onClick: () => void;
}

interface ErrorBoundaryProps {
  children: ReactNode;
  title?: string;
  sectionName?: string;
  resetKey?: string | number;
  fullScreen?: boolean;
  minimal?: boolean;
  onRetry?: () => void;
  navigationActions?: ErrorBoundaryNavAction[];
}

interface ErrorBoundaryState {
  hasError: boolean;
  error: Error | null;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = {
    hasError: false,
    error: null,
  };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error(
      `[ErrorBoundary${this.props.sectionName ? `: ${this.props.sectionName}` : ''}]`,
      error,
      info.componentStack
    );
  }

  componentDidUpdate(prevProps: ErrorBoundaryProps): void {
    if (this.state.hasError && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ hasError: false, error: null });
    }
  }

  private handleRetry = () => {
    this.setState({ hasError: false, error: null });
    this.props.onRetry?.();
  };

  render(): ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    if (this.props.minimal) {
      return null;
    }

    const message =
      this.state.error?.message?.trim() ||
      'An unexpected rendering issue occurred while displaying this section.';

    const title =
      this.props.title ||
      (this.props.sectionName
        ? `Unable to display ${this.props.sectionName}`
        : 'Something went wrong');

    const card = (
      <div
        role="alert"
        data-testid="error-boundary-fallback"
        className="w-full max-w-xl rounded-xl border border-red-200 dark:border-red-900 bg-white dark:bg-slate-900 p-6 shadow-sm space-y-4 text-slate-900 dark:text-slate-100"
      >
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-lg bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-900 flex items-center justify-center text-red-600 dark:text-red-400 shrink-0">
            <AlertTriangle className="w-5 h-5" />
          </div>
          <div className="min-w-0 flex-1">
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
              {title}
            </h2>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-300 break-words">
              {message}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 pt-1">
          <button
            type="button"
            onClick={this.handleRetry}
            className="inline-flex items-center gap-1.5 px-4 py-2 min-h-[38px] rounded-lg bg-[#00A651] hover:bg-[#008f45] text-white text-xs font-semibold transition-colors cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Retry</span>
          </button>

          {this.props.fullScreen && typeof window !== 'undefined' && (
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-4 py-2 min-h-[38px] rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            >
              Reload Page
            </button>
          )}
        </div>

        {this.props.navigationActions && this.props.navigationActions.length > 0 && (
          <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Switch to another section:
            </p>
            <div className="flex flex-wrap gap-2">
              {this.props.navigationActions.map((nav) => (
                <button
                  key={nav.label}
                  type="button"
                  onClick={() => {
                    this.setState({ hasError: false, error: null });
                    nav.onClick();
                  }}
                  className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 transition-colors cursor-pointer"
                >
                  {nav.label}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    );

    if (this.props.fullScreen) {
      return (
        <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex items-center justify-center p-4">
          {card}
        </div>
      );
    }

    return <div className="py-6 flex justify-center">{card}</div>;
  }
}
