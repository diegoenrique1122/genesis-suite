// F7.4 de diciembre (entregable B) · Formulario del cuestionario con paso «Revisa antes de enviar». La validación es la de
// siempre (questionErrors replica required/maxLength/min/max/step y la regla del servidor); el envío lo hace el formulario
// dueño con la MISMA carga útil que antes. Mientras se revisa, el formulario queda montado y oculto: nada se pierde al editar.
import { useState } from 'react';
import { questionnaireText } from '../../utils/questionnaireChoices.js';
import { AnswerSummary } from './QuestionnaireControls.jsx';
import { focusFirstInvalid, useReviewStep } from './reviewStep.js';

export default function QuestionnaireForm({
  testId, dataFields, validate, blocks, onSend, sendLabel, sendTestId, busy = false, locale, onCancel, cancelLabel, children,
}) {
  const t = questionnaireText(locale);
  const { reviewing, formRef, summaryRef, open, edit, back } = useReviewStep();
  const [attempted, setAttempted] = useState(false);
  const errors = attempted ? validate() : {};
  const invalid = Object.keys(errors).length > 0;
  const tryReview = (event) => {
    event.preventDefault();
    setAttempted(true);
    if (Object.keys(validate()).length) {
      window.requestAnimationFrame(() => focusFirstInvalid(formRef.current));
      return;
    }
    open();
  };
  return <>
    <form ref={formRef} hidden={reviewing} className="genesis-q-form" data-testid={testId} data-fields={dataFields} noValidate onSubmit={tryReview}>
      {invalid ? <p className="genesis-q-form__alert" role="alert">{t.fixErrors}</p> : null}
      {children(errors)}
      <div className="genesis-q-form__actions">
        <button type="submit" data-q-review="true" className="genesis-q-button" disabled={busy}>{t.review}</button>
        {onCancel ? <button type="button" className="genesis-q-button genesis-q-button--secondary" disabled={busy} onClick={onCancel}>{cancelLabel}</button> : null}
      </div>
    </form>
    {reviewing ? <AnswerSummary blocks={blocks()} onEdit={edit} onBack={back} headingRef={summaryRef} locale={locale} busy={busy} testId={testId ? `${testId}-summary` : undefined}>
      <button type="button" className="genesis-q-button" data-testid={sendTestId} disabled={busy} onClick={() => void onSend()}>{sendLabel}</button>
    </AnswerSummary> : null}
  </>;
}
