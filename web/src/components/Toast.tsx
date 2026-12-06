import { createContext, useCallback, useContext, useState, type ReactNode } from 'react';
import { Icon } from '@/components/ui';

interface ToastItem { id: number; text: string; action?: { label: string; run: () => void } }
const Ctx = createContext<(text: string, action?: ToastItem['action']) => void>(() => {});

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const push = useCallback((text: string, action?: ToastItem['action']) => {
    const id = Date.now() + Math.random();
    setItems((xs) => [...xs.slice(-2), { id, text, action }]);
    setTimeout(() => setItems((xs) => xs.filter((x) => x.id !== id)), 6000);
  }, []);
  return (
    <Ctx.Provider value={push}>
      {children}
      <div aria-live="polite" className="pointer-events-none fixed inset-x-0 top-20 z-[60] flex flex-col items-center gap-2 px-3">
        {items.map((t) => (
          <div key={t.id} role="status" className="pointer-events-auto flex items-center gap-3 rounded-ds-md border border-ds-border bg-ds-card px-4 py-2.5 text-sm text-ds-text animate-fade-in">
            <Icon name="info" size={18} className="text-ds-muted" />
            <span>{t.text}</span>
            {t.action && (
              <button type="button" onClick={t.action.run} className="font-medium text-ds-accent-text hover:underline">{t.action.label}</button>
            )}
            <button type="button" aria-label="Dismiss" onClick={() => setItems((xs) => xs.filter((x) => x.id !== t.id))} className="text-ds-muted hover:text-ds-text">
              <Icon name="close" size={16} />
            </button>
          </div>
        ))}
      </div>
    </Ctx.Provider>
  );
}

export const useToast = () => useContext(Ctx);
