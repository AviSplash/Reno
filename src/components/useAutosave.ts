'use client';

import { useCallback, useEffect, useRef } from 'react';
import type { AnyProject } from '@/lib/model';
import { ConflictError, loadProject, saveProject } from '@/lib/client/storage';

export type SaveState = 'idle' | 'dirty' | 'saving' | 'saved' | 'error' | 'conflict';

export interface Saveable {
  project: AnyProject | null;
  etag: string | null;
  version: number;
  saveState: SaveState;
  saveError: string;
}

export interface SaveStoreApi {
  getState(): Saveable;
  setState(p: Partial<Saveable>): void;
}

const DEBOUNCE = 1200;
const RETRY = 8000;

/**
 * Saves the project a moment after every change. Uses the etag so two devices
 * editing the same project never silently overwrite each other.
 */
export function useAutosave(store: SaveStoreApi, version: number, onReload: (p: AnyProject, etag: string) => void) {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const busy = useRef(false);

  const save = useCallback(
    async (mode: 'auto' | 'now' | 'force' = 'auto') => {
      const s = store.getState();
      const force = mode === 'force';
      if (!s.project) return;
      if (s.saveState === 'conflict' && !force) return;
      if (busy.current) {
        schedule(DEBOUNCE);
        return;
      }
      if (mode === 'auto' && (s.saveState === 'saved' || s.saveState === 'idle')) return;
      busy.current = true;
      const v = s.version;
      const p = { ...s.project, updatedAt: new Date().toISOString() } as AnyProject;
      store.setState({ saveState: 'saving' });
      try {
        const etag = await saveProject(p, s.etag, force);
        const now = store.getState();
        store.setState({ etag, saveState: now.version === v ? 'saved' : 'dirty', saveError: '' });
      } catch (e) {
        if (e instanceof ConflictError) store.setState({ saveState: 'conflict', saveError: e.message });
        else {
          store.setState({ saveState: 'error', saveError: (e as Error).message || 'Save failed' });
          schedule(RETRY);
        }
      } finally {
        busy.current = false;
        if (store.getState().saveState === 'dirty') schedule(DEBOUNCE);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [store],
  );

  function schedule(ms: number) {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void save(), ms);
  }

  useEffect(() => {
    if (version === 0) return;
    if (store.getState().saveState === 'conflict') return;
    schedule(DEBOUNCE);
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [version]);

  useEffect(() => {
    const unsaved = () => ['dirty', 'saving', 'error'].includes(store.getState().saveState);
    const before = (e: BeforeUnloadEvent) => {
      if (unsaved()) {
        void save();
        e.preventDefault();
      }
    };
    const hide = () => {
      if (document.visibilityState === 'hidden' && unsaved()) void save();
    };
    window.addEventListener('beforeunload', before);
    document.addEventListener('visibilitychange', hide);
    return () => {
      window.removeEventListener('beforeunload', before);
      document.removeEventListener('visibilitychange', hide);
    };
  }, [save, store]);

  const reloadTheirs = useCallback(async () => {
    const id = store.getState().project?.id;
    if (!id) return;
    const r = await loadProject(id);
    onReload(r.project, r.etag);
  }, [store, onReload]);

  return {
    saveNow: () => save('now'),
    overwrite: () => save('force'),
    reloadTheirs,
  };
}
