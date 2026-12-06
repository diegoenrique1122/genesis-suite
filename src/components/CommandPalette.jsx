// F7.1 · Paleta Cmd+K / Ctrl+K: búsqueda determinista sobre lo ya cargado, navegación con flechas, Ctrl+Inicio/Fin, Intro,
// Escape y devolución del foco al control que la abrió. Sin consulta muestra las vistas y acciones; desde dos caracteres,
// resultados agrupados en el orden de su puntuación.
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { Search, X } from 'lucide-react';
import { useNativeDialog } from './ui/useNativeDialog.js';
import { paletteDefaults, paletteText, searchPalette } from '../utils/commandPalette.js';
import { SEARCH_MIN_CHARS, queryTerms } from '../utils/searchText.js';

const COPY = {
  es: {
    title: 'Búsqueda rápida',
    placeholder: 'Busca una vista, una acción o un atleta…',
    close: 'Cerrar búsqueda rápida',
    hint: `Escribe al menos ${SEARCH_MIN_CHARS} caracteres para buscar. ↑↓ para moverte, Intro para abrir, Esc para cerrar.`,
    empty: 'Sin resultados para esta búsqueda.',
    results: (n) => (n === 1 ? '1 resultado' : `${n} resultados`),
    shortcuts: 'Vistas y acciones',
  },
  en: {
    title: 'Quick search',
    placeholder: 'Search a view, an action or an athlete…',
    close: 'Close quick search',
    hint: `Type at least ${SEARCH_MIN_CHARS} characters to search. ↑↓ to move, Enter to open, Esc to close.`,
    empty: 'No results for this search.',
    results: (n) => (n === 1 ? '1 result' : `${n} results`),
    shortcuts: 'Views and actions',
  },
};

/** Agrupa conservando el orden recibido: cada grupo aparece en la posición de su primera entrada. */
function groupInOrder(results) {
  const groups = [];
  for (const item of results) {
    let group = groups.find((entry) => entry.group === item.group);
    if (!group) {
      group = { group: item.group, items: [] };
      groups.push(group);
    }
    group.items.push(item);
  }
  return groups;
}

export default function CommandPalette({ open, onClose, items = [], onSelect, locale = 'es', coverage = '' }) {
  const lang = locale === 'en' ? 'en' : 'es';
  const t = COPY[lang];
  const groupLabels = paletteText(lang).groups;
  const id = useId();
  const inputRef = useRef(null);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);

  const close = useCallback(() => {
    setQuery('');
    setActive(0);
    onClose();
  }, [onClose]);
  const { ref, onBackdropClick } = useNativeDialog(open, close);

  const searching = queryTerms(query).length > 0;
  const groups = useMemo(() => groupInOrder(searching ? searchPalette(items, query) : paletteDefaults(items)), [items, query, searching]);
  // Orden visual = orden de navegación con el teclado.
  const ordered = useMemo(() => groups.flatMap((group) => group.items), [groups]);
  const activeIndex = ordered.length ? Math.min(active, ordered.length - 1) : -1;
  const optionId = (index) => `${id}-option-${index}`;

  useEffect(() => {
    if (!open) return undefined;
    const frame = requestAnimationFrame(() => inputRef.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, [open]);

  useEffect(() => {
    if (activeIndex >= 0) document.getElementById(optionId(activeIndex))?.scrollIntoView({ block: 'nearest' });
    // optionId depende solo de id (estable).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeIndex]);

  const choose = (item) => {
    if (!item) return;
    close();
    // El destino se aplica después de cerrar: el foco vuelve al control de origen y luego cambia la vista.
    queueMicrotask(() => onSelect?.(item));
  };

  const onKeyDown = (event) => {
    if (!ordered.length) return;
    const last = ordered.length - 1;
    if (event.key === 'ArrowDown') { event.preventDefault(); setActive(activeIndex >= last ? 0 : activeIndex + 1); }
    else if (event.key === 'ArrowUp') { event.preventDefault(); setActive(activeIndex <= 0 ? last : activeIndex - 1); }
    else if (event.key === 'Home' && event.ctrlKey) { event.preventDefault(); setActive(0); }
    else if (event.key === 'End' && event.ctrlKey) { event.preventDefault(); setActive(last); }
    else if (event.key === 'Enter') { event.preventDefault(); choose(ordered[activeIndex]); }
  };

  let position = -1;
  return (
    <dialog ref={ref} className="genesis-dialog" aria-labelledby={`${id}-title`} onClick={onBackdropClick} data-testid="command-palette">
      {open ? (
        <div className="genesis-palette">
          <h2 id={`${id}-title`} className="sr-only">{t.title}</h2>
          <div className="genesis-palette__field">
            <Search size={18} aria-hidden="true" className="shrink-0 opacity-70" />
            <input
              ref={inputRef}
              type="text"
              role="combobox"
              aria-expanded={ordered.length > 0}
              aria-controls={`${id}-list`}
              aria-autocomplete="list"
              aria-activedescendant={activeIndex >= 0 ? optionId(activeIndex) : undefined}
              aria-label={t.title}
              aria-describedby={`${id}-hint`}
              placeholder={t.placeholder}
              autoComplete="off"
              spellCheck={false}
              value={query}
              maxLength={80}
              onChange={(event) => { setQuery(event.target.value); setActive(0); }}
              onKeyDown={onKeyDown}
              data-testid="command-palette-input"
            />
            <button type="button" className="genesis-palette__close" onClick={close} aria-label={t.close}>
              <X size={18} aria-hidden="true" />
            </button>
          </div>
          <div id={`${id}-list`} role="listbox" aria-label={t.title} className="genesis-palette__list">
            {ordered.length === 0 ? (
              <p className="genesis-palette__empty">{t.empty}</p>
            ) : groups.map(({ group, items: entries }) => (
              <div key={group} role="group" aria-labelledby={`${id}-group-${group}`}>
                <div id={`${id}-group-${group}`} className="genesis-palette__group-title">{groupLabels[group]}</div>
                {entries.map((item) => {
                  position += 1;
                  const index = position;
                  return (
                    <div
                      key={item.id}
                      id={optionId(index)}
                      role="option"
                      aria-selected={index === activeIndex}
                      className="genesis-palette__option"
                      data-palette-id={item.id}
                      onMouseMove={() => { if (index !== activeIndex) setActive(index); }}
                      onClick={() => choose(item)}
                    >
                      <span className="min-w-0 truncate font-semibold">{item.label}</span>
                      {item.hint ? <span className="genesis-palette__option-hint">{item.hint}</span> : null}
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
          <div className="genesis-palette__footer">
            <span id={`${id}-hint`}>{t.hint}</span>
            <span role="status" aria-live="polite" data-testid="command-palette-status">
              {searching ? t.results(ordered.length) : t.shortcuts}{coverage ? ` · ${coverage}` : ''}
            </span>
          </div>
        </div>
      ) : null}
    </dialog>
  );
}
