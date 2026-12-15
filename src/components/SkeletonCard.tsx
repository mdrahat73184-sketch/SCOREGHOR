import React from 'react';

export const SkeletonCard: React.FC<{ lines?: number }> = ({ lines = 3 }) => {
  return (
    <div className="broadcast-surface rounded-2xl p-5" aria-busy="true">
      <div className="h-4 w-1/3 animate-pulse rounded bg-slate-800" />
      <div className="mt-4 space-y-2.5">
        {Array.from({ length: lines }).map((_, idx) => (
          <div
            key={idx}
            className="h-3.5 animate-pulse rounded bg-slate-800/80"
            style={{ width: `${90 - idx * 14}%` }}
          />
        ))}
      </div>
    </div>
  );
};
