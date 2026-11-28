'use client';

import React, { useState, useRef, useEffect, useId } from 'react';
import { Search, Loader2, ArrowUpRight, X } from 'lucide-react';
import { cn } from '@/lib/utils';

export interface GooeySearchProps {
  /** Static list of searchable strings (ignored when `onSearch` is provided). */
  items?: string[];
  /** Async search callback. Receives the debounced query and returns matching strings. */
  onSearch?: (query: string) => Promise<string[]>;
  /** Input placeholder text. Defaults to "Type to search...". */
  placeholder?: string;
  /** Label shown on the button before activation. */
  buttonLabel?: string;
  /** Called when the user clicks or activates a result item. */
  onSelect?: (item: string) => void;
  /** Extra class names for the outermost wrapper. */
  className?: string;
  /** Input debounce delay in ms. Defaults to 400. */
  debounceMs?: number;
  /** Maximum number of results to render. Defaults to 5. */
  maxResults?: number;
  /** Default search text. */
  defaultValue?: string;
}

function useDebounce<T>(value: T, delay: number): T {
  const [debouncedValue, setDebouncedValue] = useState<T>(value);
  useEffect(() => {
    const handler = setTimeout(() => setDebouncedValue(value), delay);
    return () => clearTimeout(handler);
  }, [value, delay]);
  return debouncedValue;
}

export function GooeySearch({
  items = [],
  onSearch,
  placeholder = 'Search subject, course code, or folio...',
  onSelect,
  className,
  debounceMs = 300,
  maxResults = 6,
  defaultValue = '',
}: GooeySearchProps) {
  const listboxId = useId();
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const [searchText, setSearchText] = useState(defaultValue);
  const [results, setResults] = useState<string[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [isOpen, setIsOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);

  const debouncedQuery = useDebounce(searchText, debounceMs);

  // Close dropdown on outside click
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Fetch suggestions when debounced query updates
  useEffect(() => {
    let cancelled = false;

    const run = async () => {
      const trimmed = debouncedQuery.trim();
      if (!trimmed) {
        setResults([]);
        setIsLoading(false);
        return;
      }

      setIsLoading(true);
      try {
        let data: string[];
        if (onSearch) {
          data = await onSearch(trimmed);
        } else {
          data = items.filter((item) =>
            item.toLowerCase().includes(trimmed.toLowerCase())
          );
        }
        if (!cancelled) {
          setResults(data.slice(0, maxResults));
          setActiveIndex(-1);
        }
      } catch (err) {
        console.warn('Search fetch error:', err);
        if (!cancelled) setResults([]);
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    };

    run();
    return () => {
      cancelled = true;
    };
  }, [debouncedQuery, items, onSearch, maxResults]);

  const submitQuery = (value: string) => {
    const trimmed = value.trim();
    if (!trimmed) return;
    setIsOpen(false);
    onSelect?.(trimmed);
  };

  return (
    <div ref={containerRef} className={cn('relative w-full max-w-xl', className)}>
      <div className="flex items-center h-10 bg-paper border border-ink/20 focus-within:border-oxblood transition-colors">
        <span className="pl-3 pr-2 text-ash shrink-0 flex items-center" aria-hidden="true">
          {isLoading ? (
            <Loader2 className="w-4 h-4 animate-spin text-oxblood" />
          ) : (
            <Search className="w-4 h-4" />
          )}
        </span>

        <input
          ref={inputRef}
          type="text"
          value={searchText}
          placeholder={placeholder}
          aria-label="Search academic catalogue"
          aria-expanded={isOpen && results.length > 0}
          aria-controls={listboxId}
          aria-autocomplete="list"
          onFocus={() => {
            if (results.length > 0) setIsOpen(true);
          }}
          onChange={(e) => {
            setSearchText(e.target.value);
            setIsOpen(true);
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') {
              if (results.length > 0) {
                e.preventDefault();
                setIsOpen(true);
                setActiveIndex((prev) => (prev + 1) % results.length);
              }
            } else if (e.key === 'ArrowUp') {
              if (results.length > 0) {
                e.preventDefault();
                setIsOpen(true);
                setActiveIndex((prev) => (prev <= 0 ? results.length - 1 : prev - 1));
              }
            } else if (e.key === 'Enter') {
              e.preventDefault();
              if (isOpen && activeIndex >= 0 && results[activeIndex]) {
                submitQuery(results[activeIndex]);
              } else if (searchText.trim()) {
                submitQuery(searchText);
              }
            } else if (e.key === 'Escape') {
              setIsOpen(false);
              setActiveIndex(-1);
            }
          }}
          className="w-full h-full bg-transparent text-sm text-ink placeholder:text-ash/70 focus:outline-none pr-2"
        />

        {searchText && (
          <button
            type="button"
            onClick={() => {
              setSearchText('');
              setResults([]);
              setIsOpen(false);
              inputRef.current?.focus();
            }}
            aria-label="Clear input"
            className="p-1.5 text-ash hover:text-ink transition-colors cursor-pointer shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}

        <button
          type="button"
          onClick={() => submitQuery(searchText)}
          disabled={!searchText.trim()}
          className="h-full px-3.5 bg-ink text-paper hover:bg-oxblood disabled:opacity-40 disabled:hover:bg-ink text-xs meta-mono tracking-wider transition-colors cursor-pointer shrink-0 flex items-center gap-1.5"
        >
          <span>Search</span>
        </button>
      </div>

      {/* Clean Suggestions Dropdown */}
      {isOpen && results.length > 0 && (
        <div
          id={listboxId}
          role="listbox"
          aria-label="Search results"
          className="absolute left-0 right-0 top-full mt-1 bg-card border border-ink/20 shadow-lg z-50 divide-y divide-ink/10 max-h-72 overflow-y-auto"
        >
          {results.map((item, index) => (
            <button
              key={`${item}-${index}`}
              type="button"
              role="option"
              aria-selected={activeIndex === index}
              onClick={() => submitQuery(item)}
              className={cn(
                'w-full px-3.5 py-2.5 text-left text-xs sm:text-sm flex items-center justify-between gap-2 transition-colors cursor-pointer',
                activeIndex === index
                  ? 'bg-bone text-oxblood font-medium'
                  : 'text-ink hover:bg-bone/60'
              )}
            >
              <span className="truncate">{item}</span>
              <ArrowUpRight className="w-3.5 h-3.5 text-ash shrink-0" />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export default GooeySearch;
