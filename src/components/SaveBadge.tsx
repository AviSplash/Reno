'use client';

import { Check, CloudOff, LoaderCircle, TriangleAlert } from 'lucide-react';
import type { SaveState } from './useAutosave';

export function SaveBadge({ state, error, onRetry }: { state: SaveState; error: string; onRetry: () => void }) {
  switch (state) {
    case 'saving':
      return (
        <span className="flex items-center gap-1 px-1 text-[11px] text-zinc-500">
          <LoaderCircle size={12} className="animate-spin" /> Saving…
        </span>
      );
    case 'dirty':
      return <span className="px-1 text-[11px] text-zinc-500">Unsaved</span>;
    case 'saved':
      return (
        <span className="flex items-center gap-1 px-1 text-[11px] text-emerald-700" title="All changes saved">
          <Check size={12} /> Saved
        </span>
      );
    case 'error':
      return (
        <button className="flex items-center gap-1 rounded px-1 text-[11px] text-red-700 hover:bg-red-50" onClick={onRetry} title={error}>
          <CloudOff size={12} /> Not saved, retry
        </button>
      );
    case 'conflict':
      return (
        <span className="flex items-center gap-1 px-1 text-[11px] text-amber-700">
          <TriangleAlert size={12} /> Conflict
        </span>
      );
    default:
      return null;
  }
}

export function ConflictBanner({ onReload, onOverwrite }: { onReload: () => void; onOverwrite: () => void }) {
  return (
    <div className="no-print flex flex-wrap items-center gap-2 border-b border-amber-300 bg-amber-50 px-3 py-1.5 text-[12px] text-amber-900">
      <TriangleAlert size={14} />
      This project was changed on another device or tab since you opened it. Your edits here are not saved yet.
      <button
        className="btn h-6 text-[12px]"
        onClick={() => {
          if (confirm('Load the other version? Your unsaved edits on this screen will be lost.')) onReload();
        }}
      >
        Load the other version
      </button>
      <button
        className="btn h-6 text-[12px]"
        onClick={() => {
          if (confirm('Overwrite the other version with what you see here?')) onOverwrite();
        }}
      >
        Keep mine (overwrite)
      </button>
    </div>
  );
}
