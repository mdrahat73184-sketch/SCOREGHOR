import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error.message || 'অপ্রত্যাশিত ত্রুটি ঘটেছে।',
    };
  }

  componentDidCatch(error: Error): void {
    console.error('Application ErrorBoundary:', error);
  }

  render() {
    if (this.state.hasError) {
      let friendly = this.state.message;
      if (this.state.message.startsWith('{')) {
        try {
          const parsed = JSON.parse(this.state.message) as { error?: string; operationType?: string; path?: string };
          friendly = `ডেটা অ্যাক্সেসে সমস্যা (${parsed.operationType || 'read'} · ${parsed.path || 'database'}): ${parsed.error || 'Permission denied'}`;
        } catch {
          // keep raw message
        }
      }

      return (
        <div className="flex min-h-screen items-center justify-center bg-[#070F1E] p-4 text-slate-100">
          <div className="broadcast-surface w-full max-w-md rounded-2xl p-6 text-center">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-rose-500/15 text-rose-400">
              <AlertTriangle className="h-6 w-6" />
            </div>
            <h2 className="mt-4 text-lg font-bold text-slate-100">একটি সমস্যা হয়েছে</h2>
            <p className="mt-2 break-words text-sm text-slate-300">{friendly}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-5 inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-teal-600 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-teal-500"
            >
              <RotateCcw className="h-4 w-4" />
              <span>পুনরায় লোড করুন</span>
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
