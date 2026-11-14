import { createPortal } from 'react-dom';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Item, Position, PositionStatus } from '../lib/types';
import { variantText, worstStatus } from '../lib/stock';

// ---------------------------------------------------------------------------
// Status pills. The words carry the meaning, never colour alone. A solid outline means a
// real count; a dashed outline means an estimate or something not checked.
// ---------------------------------------------------------------------------

export function Pill({ tone, dashed, children }: { tone: 'ok' | 'low' | 'out' | 'info'; dashed?: boolean; children: ReactNode }) {
  return <span className={`pill p-${tone} ${dashed ? 'approx' : 'exact'}`}>{children}</span>;
}

// Most numbers come straight from what was received and given out, and that is normal, so
// it gets no badge at all. A badge only appears when there is something worth knowing:
// the shelf was counted, nothing is left, or the numbers look wrong.
export function StatusPill({ status }: { status: PositionStatus }) {
  if (status === 'fresh') return <Pill tone="ok">Counted</Pill>;
  if (status === 'recount_needed') return <Pill tone="out">Recount needed</Pill>;
  return null;
}

export function StockPill({ positions }: { positions: Position[] }) {
  if (positions.length === 0) return null;
  const total = positions.reduce((sum, p) => sum + p.balance, 0);
  if (total < 0 || positions.some((p) => p.status === 'recount_needed')) return <Pill tone="out">Recount needed</Pill>;
  if (total === 0) return <Pill tone="out">Out</Pill>;
  return <StatusPill status={worstStatus(positions)} />;
}

// Levels are always dashed: an observation is never presented as a count.
export function LevelPill({ level, stale }: { level: string; stale?: boolean }) {
  const label = level === 'unknown' ? 'Unknown' : level.charAt(0).toUpperCase() + level.slice(1);
  if (level === 'unknown') {
    return (
      <Pill tone="low" dashed>
        Unknown
      </Pill>
    );
  }
  const tone = level === 'out' ? 'out' : level === 'low' ? 'low' : 'ok';
  return (
    <Pill tone={tone} dashed>
      {label}
      {stale ? ', check again' : ''}
    </Pill>
  );
}

// ---------------------------------------------------------------------------
// Toasts with an optional action (used for Undo)
// ---------------------------------------------------------------------------

interface ToastItem {
  id: number;
  message: string;
  actionLabel?: string;
  onAction?: () => void;
}
type ToastFn = (message: string, action?: { label: string; run: () => void }) => void;
const ToastCtx = createContext<ToastFn>(() => undefined);
export const useToast = () => useContext(ToastCtx);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const next = useRef(1);
  const toast = useCallback<ToastFn>((message, action) => {
    const id = next.current++;
    setItems((cur) => [...cur.slice(-2), { id, message, actionLabel: action?.label, onAction: action?.run }]);
    // Messages with an action (Undo) stay long enough to reach by keyboard, and can be dismissed.
    // Long enough to read; Undo stays a little longer, and any message can be dismissed.
    window.setTimeout(() => setItems((cur) => cur.filter((t) => t.id !== id)), action ? 12000 : 4000);
  }, []);
  return (
    <ToastCtx.Provider value={toast}>
      {children}
      <div className="toasts" role="status" aria-live="polite">
        {items.map((t) => (
          <div key={t.id} className="toast">
            <span>{t.message}</span>
            {t.actionLabel && (
              <button
                className="toast-action"
                onClick={() => {
                  t.onAction?.();
                  setItems((cur) => cur.filter((x) => x.id !== t.id));
                }}
              >
                {t.actionLabel}
              </button>
            )}
            <button
              className="toast-action dismiss"
              aria-label="Dismiss message"
              onClick={() => setItems((cur) => cur.filter((x) => x.id !== t.id))}
            >
              ×
            </button>
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}

// ---------------------------------------------------------------------------
// Drawer and modal dialog
// ---------------------------------------------------------------------------

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

// Escape closes, Tab stays inside the dialog, and focus returns to what opened it.
function useDialogBehaviour(onClose: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  // Keep the latest onClose without re-running the setup below. Screens pass a new function
  // on every render, and re-running would pull focus out of the field being typed in.
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    ref.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        closeRef.current();
        return;
      }
      if (e.key !== 'Tab' || !ref.current) return;
      const items = [...ref.current.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => el.offsetParent !== null);
      if (items.length === 0) {
        e.preventDefault();
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement;
      if (e.shiftKey && (active === first || active === ref.current)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && active === last) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      previous?.focus?.();
    };
  }, []);
  return ref;
}

export function Drawer({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useDialogBehaviour(onClose);
  return (
    <>
      <div className="scrim" onClick={onClose} />
      <div className="drawer" role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} ref={ref}>
        <button className="btn alt sm" onClick={onClose}>
          Close
        </button>
        {children}
      </div>
    </>
  );
}

export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useDialogBehaviour(onClose);
  // Rendered at the top of the page so a dialog never inherits the look of the menu it was opened from.
  return createPortal(
    <>
      <div className="scrim" onClick={onClose} />
      <div className="modal card" role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} ref={ref}>
        <h2>{title}</h2>
        {children}
      </div>
    </>,
    document.body,
  );
}

// ---------------------------------------------------------------------------
// Searchable item picker
// ---------------------------------------------------------------------------

export function ItemPicker(props: {
  items: Item[];
  label: string;
  onPick: (item: Item) => void;
  onAddNew?: (name: string) => void;
}) {
  const { items, label, onPick, onAddNew } = props;
  const [q, setQ] = useState('');
  const id = useMemo(() => `picker-${Math.random().toString(36).slice(2, 8)}`, []);
  const matches = useMemo(() => {
    const s = q.trim().toLowerCase();
    const found = s ? items.filter((i) => `${i.name} ${variantText(i)}`.toLowerCase().includes(s)) : items;
    return found.slice(0, 8);
  }, [q, items]);

  function pick(item: Item) {
    onPick(item);
    setQ('');
  }

  return (
    <div className="picker">
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        value={q}
        placeholder="Search by name, brand or size"
        autoComplete="off"
        onChange={(e) => setQ(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            if (matches[0]) pick(matches[0]);
          }
          if (e.key === 'Escape') setQ('');
        }}
      />
      {q.trim() !== '' && (
        <ul className="picker-list" aria-label="Matching items">
          {matches.map((i) => (
            <li key={i.id}>
              <button type="button" className="row click" onClick={() => pick(i)}>
                <span className="grow">
                  <b>{i.name}</b>
                  {variantText(i) && <small>{variantText(i)}</small>}
                </span>
              </button>
            </li>
          ))}
          {matches.length === 0 && <li className="sub" style={{ padding: 10 }}>No match</li>}
          {onAddNew && (
            <li>
              <button
                type="button"
                className="row click"
                onClick={() => {
                  onAddNew(q.trim());
                  setQ('');
                }}
              >
                <span className="grow">
                  <b>+ Add “{q.trim()}” as a new item</b>
                </span>
              </button>
            </li>
          )}
        </ul>
      )}
    </div>
  );
}
