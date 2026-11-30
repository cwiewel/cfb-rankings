import { useId, useMemo, useState, type KeyboardEvent } from 'react';

export interface TeamOption {
  id: string;
  name: string;
  color: string;
  /** Best rank in the selected range, for sorting and display. */
  bestRank: number;
}

export interface SelectedTeam {
  id: string;
  name: string;
  color: string;
  /** False when the team isn't ranked in the current season/poll/range. */
  inView: boolean;
}

interface Props {
  options: TeamOption[];
  selected: SelectedTeam[];
  max: number;
  onAdd: (id: string) => void;
  onRemove: (id: string) => void;
  onClear: () => void;
}

const MAX_RESULTS = 8;

/** Ranks matches: name starts with the query, then a word starts with it, then contains it; best rank breaks ties. */
function search(options: TeamOption[], query: string): TeamOption[] {
  const q = query.trim().toLowerCase();
  const scored = options
    .map((o) => {
      const name = o.name.toLowerCase();
      const score = !q ? 0 : name.startsWith(q) ? 0 : name.split(/[\s&()-]+/).some((w) => w.startsWith(q)) ? 1 : name.includes(q) ? 2 : -1;
      return { o, score };
    })
    .filter(({ score }) => score >= 0);
  scored.sort((a, b) => a.score - b.score || a.o.bestRank - b.o.bestRank || a.o.name.localeCompare(b.o.name));
  return scored.slice(0, MAX_RESULTS).map(({ o }) => o);
}

/** Autocomplete for picking teams to highlight, with removable chips for the current picks. */
export function TeamSearch({ options, selected, max, onAdd, onRemove, onClear }: Props) {
  const id = useId();
  const listId = `${id}-list`;
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);

  const full = selected.length >= max;
  const available = useMemo(() => options.filter((o) => !selected.some((s) => s.id === o.id)), [options, selected]);
  const results = useMemo(() => search(available, query), [available, query]);
  const showList = open && !full && results.length > 0;

  function pick(option: TeamOption) {
    onAdd(option.id);
    setQuery('');
    setActive(0);
  }

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault();
        setOpen(true);
        setActive((i) => Math.min(i + 1, results.length - 1));
        break;
      case 'ArrowUp':
        e.preventDefault();
        setActive((i) => Math.max(i - 1, 0));
        break;
      case 'Enter': {
        const option = results[active];
        if (showList && option) {
          e.preventDefault();
          pick(option);
        }
        break;
      }
      case 'Escape':
        setOpen(false);
        break;
    }
  }

  return (
    <div className="control team-search">
      <label className="control-label" htmlFor={`${id}-input`}>
        Highlight teams
      </label>
      <div className="combobox">
        <input
          id={`${id}-input`}
          type="text"
          role="combobox"
          autoComplete="off"
          spellCheck={false}
          aria-expanded={showList}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={showList && results[active] ? `${id}-opt-${results[active]!.id}` : undefined}
          placeholder={full ? `${max} teams max` : 'Search teams…'}
          disabled={full}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setActive(0);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => setOpen(false)}
          onKeyDown={onKeyDown}
        />
        {showList && (
          <ul className="combobox-list" id={listId} role="listbox">
            {results.map((o, i) => (
              <li
                key={o.id}
                id={`${id}-opt-${o.id}`}
                role="option"
                aria-selected={i === active}
                className={i === active ? 'active' : undefined}
                // mousedown, not click, so the input keeps focus
                onMouseDown={(e) => {
                  e.preventDefault();
                  pick(o);
                }}
                onMouseEnter={() => setActive(i)}
              >
                <span className="line-key" style={{ background: o.color }} aria-hidden="true" />
                <span className="option-name">{o.name}</span>
                <span className="option-meta">best #{o.bestRank}</span>
              </li>
            ))}
          </ul>
        )}
      </div>

      {selected.length > 0 && (
        <div className="chips">
          {selected.map((s) => (
            <span key={s.id} className={`chip${s.inView ? '' : ' out'}`} title={s.inView ? undefined : 'Not ranked in this view'}>
              <span className="line-key" style={{ background: s.color }} aria-hidden="true" />
              {s.name}
              {!s.inView && <span className="chip-note"> (not ranked)</span>}
              <button type="button" aria-label={`Remove ${s.name}`} onClick={() => onRemove(s.id)}>
                ×
              </button>
            </span>
          ))}
          <button type="button" className="clear-all" onClick={onClear}>
            Clear all
          </button>
        </div>
      )}
    </div>
  );
}
