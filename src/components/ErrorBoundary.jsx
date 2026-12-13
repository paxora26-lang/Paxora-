import React from 'react';
import { logError } from '@/lib/systemLogger';
import { Button } from '@/components/ui/button';
import { AlertTriangle } from 'lucide-react';

/**
 * Global React Error Boundary — catches render/lifecycle errors,
 * logs them to SystemLog, and shows a friendly fallback instead of a blank screen.
 */
export default class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, errorMessage: error?.message || 'Unknown error' };
  }

  componentDidCatch(error, info) {
    logError(
      this.props.source || 'ErrorBoundary',
      error?.message || 'Render error',
      info?.componentStack?.slice(0, 800) || ''
    );
  }

  handleReset() {
    // Full page reload is the most reliable recovery — it re-fetches
    // all JS chunks fresh, clearing any stale/corrupted module cache that
    // caused the render error (especially Vite dynamic-import failures).
    window.location.reload();
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex flex-col items-center justify-center min-h-[300px] p-8 text-center">
          <div className="w-14 h-14 rounded-full bg-red-50 flex items-center justify-center mb-4">
            <AlertTriangle className="w-7 h-7 text-red-500" />
          </div>
          <h2 className="text-lg font-semibold text-foreground mb-1">Something went wrong</h2>
          <p className="text-sm text-muted-foreground mb-4 max-w-sm">
            {this.props.fallbackMessage || 'Unable to load this section. Please try again.'}
          </p>
          <Button variant="outline" size="sm" onClick={() => this.handleReset()}>
            Try Again
          </Button>
        </div>
      );
    }
    return this.props.children;
  }
}