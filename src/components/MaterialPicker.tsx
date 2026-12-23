import { useMemo, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import type { Material } from '../types';

interface MaterialPickerProps {
  materials: Material[];
  value: Material | null;
  onChange: (material: Material | null) => void;
}

/** Dropdown of the Raw Materials & Packaging list. Typing narrows it by code or name. */
export function MaterialPicker({ materials, value, onChange }: MaterialPickerProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const listRef = useRef<HTMLUListElement | null>(null);

  const matches = useMemo(() => {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    return materials.filter((m) => {
      const text = `${m.code} ${m.name}`.toLowerCase();
      return words.every((w) => text.includes(w));
    });
  }, [materials, query]);

  function openList() {
    setQuery('');
    setActive(0);
    setOpen(true);
  }

  function choose(material: Material) {
    onChange(material);
    setOpen(false);
  }

  function move(to: number) {
    const next = Math.max(0, Math.min(matches.length - 1, to));
    setActive(next);
    listRef.current?.children[next]?.scrollIntoView({ block: 'nearest' });
  }

  return (
    <div className="relative">
      <input
        type="text"
        role="combobox"
        aria-expanded={open}
        aria-controls="material-picker-list"
        aria-label="Material"
        required
        autoComplete="off"
        value={open ? query : value ? `${value.code} — ${value.name}` : ''}
        placeholder={value && open ? `${value.code} — ${value.name}` : 'Select or type to search…'}
        onFocus={openList}
        onClick={() => !open && openList()}
        onBlur={() => setOpen(false)}
        onChange={(e) => {
          setQuery(e.target.value);
          setActive(0);
          setOpen(true);
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            if (open) move(active + 1);
            else openList();
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            move(active - 1);
          } else if (e.key === 'Enter' && open) {
            e.preventDefault();
            if (matches[active]) choose(matches[active]);
          } else if (e.key === 'Escape') {
            setOpen(false);
          }
        }}
        className="w-full border border-slate-200 rounded pl-2.5 pr-8 py-1.5 text-sm"
      />
      <ChevronDown className="w-4 h-4 text-slate-400 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
      {open && (
        <ul
          id="material-picker-list"
          ref={listRef}
          role="listbox"
          className="absolute z-10 mt-1 w-full max-h-64 overflow-y-auto bg-white border border-slate-200 rounded-md shadow-lg py-1"
        >
          {matches.map((m, i) => (
            <li
              key={m.id}
              role="option"
              aria-selected={value?.id === m.id}
              // Keep focus in the box, so the list doesn't close before the click arrives.
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => choose(m)}
              onMouseEnter={() => setActive(i)}
              className={`px-2.5 py-1.5 text-sm cursor-pointer ${i === active ? 'bg-teal-50' : ''}`}
            >
              <div className="text-slate-900">{m.name}</div>
              <div className="text-[11px] text-slate-500">
                <span className="font-mono">{m.code}</span> ·{' '}
                {m.category === 'Packaging' ? 'Packaging' : 'Raw material'}
              </div>
            </li>
          ))}
          {matches.length === 0 && (
            <li className="px-2.5 py-2 text-xs text-slate-500">
              {materials.length === 0
                ? 'The list is empty. An Admin adds items in Raw Materials & Packaging.'
                : 'Not in the list. Ask an Admin to add it in Raw Materials & Packaging.'}
            </li>
          )}
        </ul>
      )}
    </div>
  );
}
