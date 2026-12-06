import { useId, useRef, useState, type KeyboardEvent } from 'react';
import type { SearchResult } from '@/api/types';
import { Icon, Spinner } from '@/components/ui';
import { useSearch } from '@/hooks/api';
import { useDebounced } from '@/hooks/useDebounced';
import { S } from '@/lib/strings';
import { CITY_LABEL } from '@/lib/format';

/** FR-12: suggestions after 3 characters, debounced 250 ms, max 6, ARIA combobox with keyboard support. */
export function SearchBox({ onPick, className = '' }: { onPick: (r: SearchResult) => void; className?: string }) {
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const debounced = useDebounced(q.trim(), 250);
  const search = useSearch(debounced);
  const listId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const results = search.data?.results ?? [];
  const show = open && debounced.length >= 3;
  const loading = search.isFetching || (q.trim().length >= 3 && q.trim() !== debounced);

  const pick = (r: SearchResult) => {
    setQ(r.label);
    setOpen(false);
    setActive(-1);
    inputRef.current?.blur();
    onPick(r);
  };
  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setOpen(true);
      setActive((a) => Math.min(results.length - 1, a + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((a) => Math.max(0, a - 1));
    } else if (e.key === 'Enter') {
      const r = results[active] ?? results[0];
      if (r) {
        e.preventDefault();
        pick(r);
      }
    } else if (e.key === 'Escape') {
      setOpen(false);
    }
  };

  return (
    <div className={`relative ${className}`}>
      <label htmlFor={`${listId}-input`} className="sr-only">
        {S.search.label}
      </label>
      <div className="flex h-11 items-center gap-2 rounded-ds border border-ds-border bg-ds-canvas px-3.5 transition-colors duration-200 focus-within:border-ds-accent">
        <Icon name="search" size={18} className="shrink-0 text-ds-muted" />
        <input
          ref={inputRef}
          id={`${listId}-input`}
          type="search"
          role="combobox"
          aria-expanded={show}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={show && active >= 0 ? `${listId}-${active}` : undefined}
          autoComplete="off"
          spellCheck={false}
          maxLength={200}
          value={q}
          placeholder={S.search.placeholder}
          onChange={(e) => {
            setQ(e.target.value);
            setOpen(true);
            setActive(-1);
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 150)}
          onKeyDown={onKey}
          className="h-full w-full border-0 bg-transparent p-0 text-[15px] text-ds-text placeholder:text-ds-muted focus:outline-hidden focus:ring-0"
        />
        {loading && <Spinner label="Searching" className="shrink-0" />}
      </div>
      {show && (
        <div className="absolute inset-x-0 top-full z-50 mt-2 overflow-hidden rounded-ds-md border border-ds-border bg-ds-card animate-fade-in">
          {search.isError ? (
            <p role="alert" className="px-4 py-3 text-sm text-ds-muted">{S.search.unavailable}</p>
          ) : search.data && results.length === 0 && !loading ? (
            <div className="px-4 py-3 text-sm">
              <p className="text-ds-text">{search.data.notice ?? (search.data.geocoder === 'unavailable' ? S.search.geocoderDown : S.search.noResults)}</p>
              <p className="mt-1 text-ds-muted">{S.search.tip}</p>
            </div>
          ) : (
            <ul id={listId} role="listbox" aria-label="Search results" className="max-h-80 overflow-auto py-1">
              {results.map((r, i) => (
                <li
                  key={`${r.type}-${r.label}-${i}`}
                  id={`${listId}-${i}`}
                  role="option"
                  aria-selected={i === active}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => pick(r)}
                  onMouseEnter={() => setActive(i)}
                  className={`flex cursor-pointer items-center gap-3 px-4 py-2.5 ${i === active ? 'bg-ds-canvas' : ''}`}
                >
                  <Icon name={r.type === 'area' ? 'map' : 'pin'} size={18} className="shrink-0 text-ds-muted" />
                  <span className="min-w-0">
                    <span className="block truncate text-[15px] text-ds-text">{r.label}</span>
                    <span className="block truncate text-[13px] text-ds-muted">
                      {r.type === 'area' ? r.sublabel : `${r.approximate ? S.search.approximate : r.sublabel || CITY_LABEL[r.city]}`}
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          )}
          {search.data?.geocoder === 'unavailable' && results.length > 0 && <p className="border-t border-ds-border px-4 py-2 text-[13px] text-ds-muted">{S.search.geocoderDown}</p>}
        </div>
      )}
    </div>
  );
}
