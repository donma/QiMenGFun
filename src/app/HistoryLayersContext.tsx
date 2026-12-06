/**
 * 讓「彈出的層」與「非預設分頁」都對應瀏覽器 history 記錄，
 * 手機按返回鍵會先關掉最上層，而不是直接離開整個 App。
 *
 * 為什麼需要：`useState` 開的彈層對瀏覽器完全不可見。按上一頁時瀏覽器只會
 * 照它自己的歷史前進（通常是離開頁面），使用者感受就是「我只是想關掉這張卡，
 * 結果整個網站被關掉了」。
 *
 * 為什麼集中管理，而不是每個彈層各自 push：
 * - 同時開兩層（在「紀錄」分頁上再開照片詳情）時，各自管理會讓返回順序錯亂。
 * - 從「紀錄」直接點回「羅盤」會一次關掉兩層；各自管理無法一次收掉兩筆記錄，
 *   使用者就得多按幾次返回。
 *
 * 做法：維護一個層堆疊，分兩段：
 *   base   — App 直屬的層（分頁、紀錄詳情、顏色說明、校正…），由 `useSetBaseLayers` 設定
 *   nested — 深層元件自己註冊的層（資訊列展開、人物編輯、AI 複製…），用 `useNestedHistoryLayer`
 * 疊起來後，history 記錄數主動對齊「開著的層數」。
 *
 * 不使用 hash：網址會變醜，也會在 PWA 的 start_url 留下殘留。
 * 不使用 replaceState：會蓋掉前一筆，返回時反而跳到更前面的頁面。
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';

export interface HistoryLayer {
  id: string;
  open: boolean;
  close: () => void;
}

interface Ctx {
  setBase: (layers: readonly HistoryLayer[]) => void;
  register: (entry: HistoryLayer) => () => void;
  update: (id: string, patch: Partial<Pick<HistoryLayer, 'open' | 'close'>>) => void;
}

const HistoryLayersContext = createContext<Ctx | null>(null);

interface LayerState {
  __qmLayers?: number;
}
const MARK = '__qmLayers';

export function HistoryLayersProvider({ children }: { children: React.ReactNode }) {
  const [base, setBaseState] = useState<readonly HistoryLayer[]>([]);
  const [nested, setNested] = useState<HistoryLayer[]>([]);

  /** 只有內容真的不同才更新，避免每次 render 都觸發一輪 effect */
  const setBase = useCallback((layers: readonly HistoryLayer[]) => {
    setBaseState((prev) => {
      if (prev.length !== layers.length) return layers;
      for (let i = 0; i < layers.length; i += 1) {
        const a = prev[i]!;
        const b = layers[i]!;
        if (a.id !== b.id || a.open !== b.open) return layers;
      }
      return prev;
    });
  }, []);

  const register = useCallback((entry: HistoryLayer) => {
    setNested((prev) => (prev.some((e) => e.id === entry.id) ? prev.map((e) => (e.id === entry.id ? entry : e)) : [...prev, entry]));
    return () => setNested((prev) => prev.filter((e) => e.id !== entry.id));
  }, []);

  const update = useCallback((id: string, patch: Partial<Pick<HistoryLayer, 'open' | 'close'>>) => {
    setNested((prev) => prev.map((e) => (e.id === id ? { ...e, ...patch } : e)));
  }, []);

  const ctx = useMemo(() => ({ setBase, register, update }), [setBase, register, update]);

  // 完整堆疊：base 由底到頂，nested 接在後面（後註冊者在上）
  const layers: HistoryLayer[] = [...base, ...nested];
  const depth = layers.filter((l) => l.open).length;

  const pushedRef = useRef(0);
  const absorbRef = useRef(0);
  const layersRef = useRef(layers);
  layersRef.current = layers;

  // 讓 history 記錄數對齊 depth
  useEffect(() => {
    if (typeof window === 'undefined') return;
    while (pushedRef.current < depth) {
      window.history.pushState({ [MARK]: pushedRef.current + 1 } satisfies LayerState, '');
      pushedRef.current += 1;
    }
    while (pushedRef.current > depth) {
      const st = window.history.state as LayerState | null;
      // 只有最上面那一筆確實是我們的，才用 back() 收掉；
      // 否則代表已離開本 App 的歷史範圍，不要亂動使用者的瀏覽紀錄。
      if (typeof st?.[MARK] !== 'number') {
        pushedRef.current = depth;
        break;
      }
      pushedRef.current -= 1;
      absorbRef.current += 1;
      window.history.back();
    }
  }, [depth]);

  // 使用者按返回鍵
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onPop = (): void => {
      if (absorbRef.current > 0) {
        absorbRef.current -= 1;
        return;
      }
      pushedRef.current = Math.max(0, pushedRef.current - 1);
      const top = [...layersRef.current].reverse().find((l) => l.open);
      top?.close();
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  return <HistoryLayersContext.Provider value={ctx}>{children}</HistoryLayersContext.Provider>;
}

/** App 用：宣告自己直屬的層（順序由底到頂） */
export function useSetBaseLayers(layers: readonly HistoryLayer[]): void {
  const ctx = useContext(HistoryLayersContext);
  useEffect(() => { ctx?.setBase(layers); });
}

/**
 * 深層元件用：註冊一個會顯示/隱藏的層。
 * 沒有 Provider 時（單獨測試元件）自動退化成 no-op。
 */
export function useNestedHistoryLayer(id: string, open: boolean, close: () => void): void {
  const ctx = useContext(HistoryLayersContext);
  const closeRef = useRef(close);
  closeRef.current = close;
  const openRef = useRef(open);
  openRef.current = open;

  useEffect(() => {
    if (!ctx) return;
    return ctx.register({ id, open: openRef.current, close: () => closeRef.current() });
  }, [ctx, id]);

  useEffect(() => {
    if (!ctx) return;
    ctx.update(id, { open, close: () => closeRef.current() });
  }, [ctx, id, open]);
}