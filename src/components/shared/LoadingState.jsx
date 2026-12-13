import React from 'react';
import { Loader2 } from 'lucide-react';

/**
 * LoadingState — consistent loading placeholder.
 *
 * <LoadingState />                    // centered spinner
 * <LoadingState message="Loading…" /> // spinner + message
 * <LoadingState height={300} />       // custom min-height
 */
export default function LoadingState({ message, height = 200, className = '' }) {
  return (
    <div
      className={`flex flex-col items-center justify-center gap-3 ${className}`}
      style={{ minHeight: height }}
    >
      <Loader2 className="w-6 h-6 text-muted-foreground animate-spin" />
      {message && <p className="text-sm text-muted-foreground">{message}</p>}
    </div>
  );
}