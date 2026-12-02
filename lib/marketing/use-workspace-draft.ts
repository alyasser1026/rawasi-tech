'use client';
import { useCallback, useEffect, useRef, useState, type SetStateAction } from 'react';
import { emptyMarketingDraft, restoreMarketingDraft, type MarketingDraft } from './workspace-draft';

/** Per-tab storage survives a reload without exposing another user's/company's draft in the UI. */
export function useWorkspaceDraft(key: string | null) {
  const [state, setState] = useState<{ key: string | null; value: MarketingDraft }>({ key: null, value: emptyMarketingDraft() });
  const [storageError, setStorageError] = useState(false);
  const latest = useRef(state);
  latest.current = state;
  useEffect(() => {
    let value = emptyMarketingDraft();
    try { if (key) value = restoreMarketingDraft(sessionStorage.getItem(key)); }
    catch { setStorageError(true); }
    setState({ key, value });
  }, [key]);
  const flush = useCallback(() => {
    const current = latest.current;
    if (!key || current.key !== key) return;
    try {
      const encoded = JSON.stringify({ version: 1, value: current.value });
      if (encoded.length > 512_000) throw new Error('Draft storage limit');
      sessionStorage.setItem(key, encoded);
      setStorageError(false);
    } catch { setStorageError(true); }
  }, [key]);
  useEffect(() => { flush(); }, [state, flush]);
  useEffect(() => {
    const hide = () => { if (document.visibilityState === 'hidden') flush(); };
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', hide);
    return () => { flush(); window.removeEventListener('pagehide', flush); document.removeEventListener('visibilitychange', hide); };
  }, [flush]);
  const value = state.key === key && key ? state.value : emptyMarketingDraft();
  const setField = <K extends keyof MarketingDraft>(field: K, update: SetStateAction<MarketingDraft[K]>) => {
    setState(previous => {
      if (!key || previous.key !== key) return previous;
      return { key, value: { ...previous.value, [field]: typeof update === 'function' ? (update as (v: MarketingDraft[K]) => MarketingDraft[K])(previous.value[field]) : update } };
    });
  };
  return { value, setField, ready: !!key && state.key === key, storageError };
}
