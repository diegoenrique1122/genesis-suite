// F7.4 de diciembre (entregable B) · Conjunto de preguntas del cuestionario de selección (nutrición y entrenamiento).
// Recibe los MISMOS valores que el formulario base (texto, códigos y cadenas numéricas) y devuelve cambios con onChange(campo,
// valor). Solo pinta los campos pedidos (reevaluación por módulos, «Completar datos» con lo que falta).
import { useId, useState } from 'react';
import { uiText } from '../../i18n/interfaceText.js';
import {
  EXPERIENCE_CHOICES, activityLabel, activitySessionsNote, choiceFieldState, choiceFieldText, parseChoices, questionnaireText,
} from '../../utils/questionnaireChoices.js';
import { ChipSelect, ChoiceCards, Question, QuickPick } from './QuestionnaireControls.jsx';
import { QUESTION_SPECS, needsAllergyReview, validPrevious } from './questionSpecs.js';

const cards = (choices, locale) => choices.map((choice) => {
  const [title, detail] = choice[locale === 'en' ? 'en' : 'es'];
  return { value: choice.value, title, detail };
});

export function QuestionSet({ fields, values, previous = {}, captions = {}, labels = {}, missing = [], errors = {}, onChange, locale, testPrefix }) {
  const t = questionnaireText(locale);
  const uid = useId();
  const prevOf = (field) => validPrevious(field, previous?.[field]);
  const text = (field) => (values?.[field] === null || values?.[field] === undefined ? '' : String(values[field]));
  // Se parte de lo que hay ahora (borrador, precarga o lo ya cambiado antes de volver a montarse): «Sigue igual» solo si el
  // valor vigente es la respuesta anterior; las opciones marcadas salen siempre del valor vigente.
  const [keep, setKeep] = useState(() => Object.fromEntries(fields.map((field) => [field, prevOf(field) !== '' && text(field) === prevOf(field)])));
  const [chips, setChips] = useState(() => Object.fromEntries(fields.filter((field) => QUESTION_SPECS[field]?.kind === 'chips')
    .map((field) => [field, { ...choiceFieldState(field, prevOf(field), locale), ...parseChoices(field, text(field), locale) }])));
  const setKeepFor = (field, value) => {
    setKeep((current) => ({ ...current, [field]: value }));
    if (QUESTION_SPECS[field].kind === 'chips') onChange(field, choiceFieldText(field, { ...chips[field], keep: value }, locale));
    else if (value) onChange(field, prevOf(field));
  };
  const updateChips = (field, next) => {
    setChips((current) => ({ ...current, [field]: next }));
    onChange(field, choiceFieldText(field, { ...next, keep: false }, locale));
  };
  const display =(field) => (field === 'activityLevel' ? activityLabel(prevOf(field), locale)
    : field === 'experience' ? cards(EXPERIENCE_CHOICES, locale).find((card) => card.value === prevOf(field))?.title : prevOf(field));

  const editor = (field) => {
    const spec = QUESTION_SPECS[field];
    const name = `${uid}-${field}`;
    const legendId = `${uid}-${field}-legend`;
    const invalid = Boolean(errors[field]);
    if (spec.kind === 'chips') {
      return <>
        <ChipSelect kind={field} name={name} state={chips[field]} onChange={(next) => updateChips(field, next)} locale={locale}
          otherLabel={t[spec.other]} noneOption={Boolean(spec.none)} grouped={Boolean(spec.grouped)} maxLength={spec.max} invalid={invalid} />
        {field === 'allergies' && needsAllergyReview(text(field)) ? <p className="genesis-q__note" data-testid={testPrefix ? `${testPrefix}-allergy-review` : undefined}>{t.unknownAllergy}</p> : null}
      </>;
    }
    if (spec.kind === 'cards') {
      return <ChoiceCards name={name} options={cards(spec.choices, locale)} value={text(field)} onChange={(value) => onChange(field, value)} required />;
    }
    if (spec.kind === 'quick') {
      return <QuickPick name={name} options={spec.options} value={text(field)} onChange={(value) => onChange(field, value)} other={spec.other} required invalid={invalid} locale={locale} />;
    }
    const common = {
      className: 'genesis-q__text', maxLength: spec.max, value: text(field), 'aria-labelledby': legendId,
      'aria-invalid': invalid ? 'true' : undefined, onChange: (event) => onChange(field, event.target.value),
    };
    return spec.kind === 'textarea'
      ? <textarea {...common} rows={3} placeholder={spec.placeholder ? uiText(spec.placeholder, locale) : undefined} />
      : <input type="text" {...common} />;
  };

  const note = fields.includes('activityLevel') || fields.includes('trainingSessions')
    ? activitySessionsNote(text('activityLevel'), text('trainingSessions')) : null;

  return <>
    {fields.map((field) => {
      const spec = QUESTION_SPECS[field];
      if (!spec) return null;
      return <div key={field} className="genesis-q__slot">
        <Question
          field={field} block={spec.block} value={text(field)} locale={locale}
          testId={testPrefix ? `${testPrefix}-${field}` : undefined}
          label={<span id={`${uid}-${field}-legend`}>{uiText(labels[field] || spec.label, locale)}</span>}
          hint={spec.hint ? t[spec.hint] : undefined}
          error={errors[field] || ''} missing={missing.includes(field)}
          previous={prevOf(field)} previousDisplay={display(field)} previousCaption={captions[field]}
          keep={Boolean(keep[field])} onKeepChange={(value) => setKeepFor(field, value)}
        >{editor(field)}</Question>
        {field === 'trainingSessions' && note ? <p className="genesis-q__note" role="note" data-testid={testPrefix ? `${testPrefix}-activity-note` : undefined} data-note={note}>{note === 'SHARED_LIMIT' ? t.sharedLimit : t.outsideRange}</p> : null}
      </div>;
    })}
  </>;
}
