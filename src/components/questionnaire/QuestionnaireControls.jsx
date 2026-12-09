// F7.4 de diciembre (entregable B) · Controles del cuestionario de selección. Solo interfaz: cada control entrega el MISMO
// valor que antes (texto, código o cadena numérica); el formulario que los usa arma la misma carga útil que la versión base.
// Accesibilidad: radios y casillas nativos (teclado del navegador), grupos con <fieldset>/<legend> cuyo nombre es la etiqueta
// de siempre, objetivos táctiles de 44 px, foco visible, estado elegido con marca dibujada (no solo color) y sin animaciones
// obligatorias. Todos los textos salen de questionnaireText (ES/EN) o de las etiquetas existentes (uiText).
import { useId, useState } from 'react';
import { NONE_LABEL, choiceLabel, choicesFor, questionnaireText } from '../../utils/questionnaireChoices.js';

const cx = (...parts) => parts.filter(Boolean).join(' ');
const hasText = (value) => typeof value === 'string' && value.trim() !== '';

/**
 * Pregunta: <fieldset> con la etiqueta de siempre como <legend>. Con respuesta anterior muestra «Sigue igual» / «Cambiar
 * respuesta»; el editor (children) solo aparece al cambiar o cuando no hay respuesta anterior.
 */
export function Question({
  label, hint, error = '', missing = false, previous = '', previousDisplay, previousCaption, keep = false, onKeepChange,
  field, block, value, testId, locale, children, className,
}) {
  const t = questionnaireText(locale);
  const uid = useId();
  const withPrevious = hasText(previous) && typeof onKeepChange === 'function';
  const describedBy = [hint ? `${uid}-hint` : '', error ? `${uid}-error` : ''].filter(Boolean).join(' ') || undefined;
  return <fieldset
    className={cx('genesis-q', error && 'genesis-q--invalid', className)}
    data-testid={testId}
    data-q-field={field}
    data-q-block={block}
    data-q-mode={withPrevious ? (keep ? 'KEEP' : 'CHANGE') : 'EDIT'}
    data-q-value={typeof value === 'string' ? value : undefined}
    aria-describedby={describedBy}
  >
    <legend className="genesis-q__legend">{label}</legend>
    {hint ? <p id={`${uid}-hint`} className="genesis-q__hint">{hint}</p> : null}
    {withPrevious ? <div className="genesis-q__previous">
      <p className="genesis-q__previous-text"><span>{previousCaption || t.previous}</span> <strong>{previousDisplay || previous}</strong></p>
      <div className="genesis-q__pills">
        <label className="genesis-q__pill"><input type="radio" className="genesis-q__input" name={`${uid}-mode`} checked={keep} onChange={() => onKeepChange(true)} /><span className="genesis-q__pill-face">{t.keep}</span></label>
        <label className="genesis-q__pill"><input type="radio" className="genesis-q__input" name={`${uid}-mode`} checked={!keep} onChange={() => onKeepChange(false)} /><span className="genesis-q__pill-face">{t.change}</span></label>
      </div>
    </div> : null}
    {!withPrevious || !keep ? children : null}
    {missing ? <p className="genesis-q__missing">{t.missing}</p> : null}
    {error ? <p id={`${uid}-error`} className="genesis-q__error">{error}</p> : null}
  </fieldset>;
}

function ChoiceCard({ name, option, checked, required, onChange }) {
  const uid = useId();
  const detail = [option.detail, option.note].filter(Boolean);
  return <label className={cx('genesis-q__card', option.disabled && 'is-disabled')}>
    <input
      type="radio" className="genesis-q__input" name={name} value={option.value} checked={checked} required={required}
      disabled={option.disabled} onChange={() => onChange(option.value)}
      aria-labelledby={`${uid}-title`} aria-describedby={detail.length ? `${uid}-detail` : undefined}
    />
    <span className="genesis-q__card-face">
      <span className="genesis-q__mark" aria-hidden="true" />
      <span className="genesis-q__card-text">
        <span id={`${uid}-title`} className="genesis-q__card-title">{option.title}</span>
        {detail.length ? <span id={`${uid}-detail`} className="genesis-q__card-detail">{detail.join(' · ')}</span> : null}
      </span>
    </span>
  </label>;
}

/** Tarjetas de opción única (objetivo, nivel de actividad, experiencia, sexo). Sin selección previa si no hay dato. */
export function ChoiceCards({ name, options, value, onChange, required = false, layout = 'list', testId }) {
  return <div className={cx('genesis-q__cards', `genesis-q__cards--${layout}`)} data-testid={testId}>
    {options.map((option) => <ChoiceCard key={option.value} name={name} option={option} checked={value === option.value} required={required} onChange={onChange} />)}
  </div>;
}

/**
 * Opciones rápidas para números con la MISMA regla de siempre; «Otro» (si se permite) abre un campo numérico con los
 * mismos límites. El valor es la cadena que se guardaba antes ('3', '45'…).
 */
export function QuickPick({ name, options, value = '', onChange, other = null, required = false, invalid = false, locale }) {
  const t = questionnaireText(locale);
  const current = value === null || value === undefined ? '' : String(value);
  const quick = options.includes(current);
  const [otherOpen, setOtherOpen] = useState(() => Boolean(other) && current !== '' && !quick);
  const otherActive = Boolean(other) && (otherOpen || (current !== '' && !quick));
  return <div className="genesis-q__quick">
    <div className="genesis-q__pills">
      {options.map((option) => <label key={option} className="genesis-q__pill genesis-q__pill--number">
        <input type="radio" className="genesis-q__input" name={name} value={option} checked={!otherActive && current === option}
          required={required && !otherActive} onChange={() => { setOtherOpen(false); onChange(option); }} />
        <span className="genesis-q__pill-face">{option}</span>
      </label>)}
      {other ? <label className="genesis-q__pill">
        <input type="radio" className="genesis-q__input" name={name} value="" checked={otherActive}
          onChange={() => { setOtherOpen(true); if (quick) onChange(''); }} />
        <span className="genesis-q__pill-face">{t.other}</span>
      </label> : null}
    </div>
    {otherActive ? <label className="genesis-q__other">
      <span>{other.label || t.otherNumber}</span>
      <input type="number" inputMode="numeric" min={other.min} max={other.max} step={other.step || 1} required={required}
        value={quick ? '' : current} onChange={(event) => onChange(event.target.value)} aria-invalid={invalid ? 'true' : undefined} />
    </label> : null}
  </div>;
}

/**
 * Selección múltiple con «Otro» en texto libre y, si corresponde, «Ninguna» explícita y exclusiva: marcarla limpia el resto;
 * marcar una opción o escribir en «Otro» la desmarca. El texto que se guarda lo compone composeChoices.
 */
export function ChipSelect({ kind, name, state, onChange, locale, otherLabel, noneOption = false, grouped = false, maxLength = 1000, invalid = false }) {
  const t = questionnaireText(locale);
  const options = choicesFor(kind);
  const groups = grouped ? [...new Set(options.map((option) => option.group))] : [null];
  const toggle = (value) => onChange({
    ...state, none: false,
    selected: state.selected.includes(value) ? state.selected.filter((item) => item !== value) : [...state.selected, value],
  });
  const setNone = (checked) => onChange(checked ? { ...state, none: true, selected: [], other: '' } : { ...state, none: false });
  const setOther = (text) => onChange({ ...state, none: hasText(text) ? false : state.none, other: text });
  return <div className="genesis-q__chooser">
    {noneOption && NONE_LABEL[kind] ? <div className="genesis-q__chips">
      <label className="genesis-q__chip genesis-q__chip--none">
        <input type="checkbox" className="genesis-q__input" name={`${name}-none`} checked={state.none} onChange={(event) => setNone(event.target.checked)} />
        <span className="genesis-q__chip-face"><span className="genesis-q__mark genesis-q__mark--check" aria-hidden="true" />{choiceLabel(NONE_LABEL[kind], locale)}</span>
      </label>
    </div> : null}
    {groups.map((group) => {
      const items = options.filter((option) => !group || option.group === group);
      const chips = <div className="genesis-q__chips">{items.map((option) => <label key={option.value} className="genesis-q__chip">
        <input type="checkbox" className="genesis-q__input" name={name} value={option.value} checked={state.selected.includes(option.value)} onChange={() => toggle(option.value)} />
        <span className="genesis-q__chip-face"><span className="genesis-q__mark genesis-q__mark--check" aria-hidden="true" />{choiceLabel(option, locale)}</span>
      </label>)}</div>;
      return group ? <div key={group} role="group" aria-label={t.groups[group]} className="genesis-q__chip-group">
        <p className="genesis-q__chip-group-title" aria-hidden="true">{t.groups[group]}</p>
        {chips}
      </div> : <div key="all">{chips}</div>;
    })}
    <label className="genesis-q__other">
      <span>{otherLabel || t.other}</span>
      <input type="text" value={state.other} maxLength={maxLength} disabled={state.none} onChange={(event) => setOther(event.target.value)}
        aria-invalid={invalid ? 'true' : undefined} />
    </label>
  </div>;
}

/** Resumen editable por bloques antes de enviar. Nada se envía desde aquí salvo con la acción que el formulario pasa. */
export function AnswerSummary({ blocks, onEdit, onBack, headingRef, locale, testId, busy = false, children }) {
  const t = questionnaireText(locale);
  const uid = useId();
  return <section className="genesis-q-summary" data-testid={testId} aria-labelledby={`${uid}-title`}>
    <h4 id={`${uid}-title`} ref={headingRef} tabIndex={-1} className="genesis-q-summary__title">{t.summaryTitle}</h4>
    <p className="genesis-q-summary__text">{t.summaryText}</p>
    {blocks.map((block) => <div key={block.id} className="genesis-q-summary__block" data-q-summary={block.id}>
      <div className="genesis-q-summary__head">
        <h5>{block.title}</h5>
        <button type="button" className="genesis-q-summary__edit" disabled={busy} onClick={() => onEdit(block.id)}>{t.edit}<span className="sr-only">{` ${block.title}`}</span></button>
      </div>
      <dl>{block.items.map((item) => <div key={item.field}>
        <dt>{item.label}</dt>
        <dd>{hasText(item.value) ? item.value : <span className="genesis-q-summary__empty">{t.empty}</span>}</dd>
      </div>)}</dl>
    </div>)}
    <div className="genesis-q-summary__actions">
      {children}
      <button type="button" className="genesis-q-summary__back" disabled={busy} onClick={onBack}>{t.backToEdit}</button>
    </div>
  </section>;
}
