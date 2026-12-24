import React from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

interface ErrorBoundaryProps {
  children: React.ReactNode;
  compact?: boolean;
  onReset?: () => void;
}

export class ErrorBoundary extends React.Component<
  ErrorBoundaryProps,
  ErrorBoundaryState
> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || 'Unexpected application error.',
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('MUZAMMIL COLLECTION ErrorBoundary:', error, info);
  }

  render(): React.ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    let friendly = this.state.message;
    try {
      const parsed = JSON.parse(this.state.message) as { error?: string; operationType?: string; path?: string };
      if (parsed?.error) {
        friendly = `Database access error (${parsed.operationType || 'read'} on ${parsed.path || 'record'}): ${parsed.error}`;
      }
    } catch {
      // plain string error
    }

    return (
      <div className={`${this.props.compact ? 'py-12' : 'min-h-screen bg-[#090B10]'} text-white flex items-center justify-center p-6`}>
        <div className="max-w-md w-full bg-[#111622] border border-[#D4AF37]/30 rounded-2xl p-6 space-y-4 shadow-xl">
          <div className="flex items-center gap-3 text-[#D4AF37]">
            <AlertTriangle className="w-6 h-6 shrink-0" />
            <h2 className="font-display text-lg font-bold">MUZAMMIL COLLECTION</h2>
          </div>
          <p className="text-xs text-slate-300 leading-relaxed break-words">{friendly}</p>
          <p className="text-[11px] font-medium text-[#E8D595]">Created by Malik Hassan Ayub</p>
          <div className="flex flex-wrap gap-2">
            {this.props.compact && (
              <button
                type="button"
                onClick={() => {
                  this.setState({ hasError: false, message: '' });
                  this.props.onReset?.();
                }}
                className="flex-1 h-10 rounded-lg bg-white/10 hover:bg-white/15 text-white font-semibold text-xs flex items-center justify-center gap-2 cursor-pointer"
              >
                <RefreshCw className="w-4 h-4 text-[#D4AF37]" />
                Retry View
              </button>
            )}
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="flex-1 h-10 rounded-lg bg-[#D4AF37] text-[#090B10] font-semibold text-xs flex items-center justify-center gap-2 cursor-pointer"
            >
              <RefreshCw className="w-4 h-4" />
              Reload Application
            </button>
          </div>
        </div>
      </div>
    );
  }
}
