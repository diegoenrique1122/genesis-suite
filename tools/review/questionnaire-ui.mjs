// F7.4 de diciembre (entregable B) · Cómo responden los arneses de regresión a los formularios de evaluación, igual en la
// interfaz base (select, input y textarea con su etiqueta) y en el cuestionario de selección (fieldset [data-q-field]).
// Solo cambia CÓMO se responde; lo que se comprueba y lo que se guarda es lo mismo:
// - texto libre (alimentos, alergias, evitar): sin opciones marcadas y escrito en «Otro», que se guarda tal cual;
// - códigos (actividad, experiencia, objetivo, sexo): su tarjeta, como antes su <option>;
// - números (comidas, sesiones, días, minutos): su opción rápida o, si no la hay, «Otro» con el número;
// - con respuesta anterior se pasa primero a «Cambiar respuesta»;
// - enviar pasa por «Revisar respuestas» y el botón del resumen (mismo nombre y data-testid que el envío de antes).
// La pregunta nueva se localiza por su campo (data-q-field, estable); la de la base, por su etiqueta de siempre.

const pageOf = (scope) => (typeof scope.page === 'function' ? scope.page() : scope);
const parentLabel = (input) => input.locator('xpath=..');

/** { question } en el cuestionario de selección o { legacy } con el control de la base. */
async function locate(scope, field, label, exact, timeout) {
  const question = scope.locator(`[data-q-field="${field}"]`);
  const legacy = scope.getByLabel(label, { exact });
  await question.or(legacy).first().waitFor(timeout ? { timeout } : undefined);
  return (await question.count()) ? { question: question.first() } : { legacy: legacy.first() };
}

/** Espera a que la pregunta esté en pantalla (fieldset del cuestionario o control de la base). */
export async function waitForQuestion(scope, field, label, { exact = false, timeout } = {}) {
  await locate(scope, field, label, exact, timeout);
}

/**
 * ¿Se ofrece la encuesta completa? En la base, su botón «Enviar respuestas al entrenador» está siempre a la vista; en el
 * cuestionario de selección ese botón está en el resumen, así que también cuenta el propio formulario (survey-form).
 */
export async function surveyOffered(page) {
  return (await page.getByTestId('survey-form').count()) + (await page.getByRole('button', { name: 'Enviar respuestas al entrenador' }).count());
}

/** Responde una pregunta con el mismo valor que antes se elegía o se escribía. */
export async function answer(scope, field, label, value, { exact = false } = {}) {
  const text = String(value);
  const { question, legacy } = await locate(scope, field, label, exact);
  if (legacy) {
    if ((await legacy.evaluate((element) => element.tagName)) === 'SELECT') await legacy.selectOption(text);
    else await legacy.fill(text);
    return;
  }
  // Datos físicos del cambio de objetivo: siguen siendo campos con su <label>.
  if ((await question.evaluate((element) => element.tagName)) !== 'FIELDSET') {
    await question.locator('input, textarea').first().fill(text);
    return;
  }
  if ((await question.getAttribute('data-q-mode')) === 'KEEP') await question.locator('.genesis-q__previous label').nth(1).click();
  if (await question.locator('.genesis-q__chooser').count()) {
    for (const box of await question.locator('.genesis-q__chooser input[type="checkbox"]:checked').all()) await parentLabel(box).click();
    await question.locator('.genesis-q__other input').fill(text);
    return;
  }
  const option = question.locator(`input[type="radio"][value="${text}"]`);
  if (await option.count()) {
    await parentLabel(option.first()).click();
    return;
  }
  const other = question.locator('input[type="radio"][value=""]');
  if (await other.count()) {
    await parentLabel(other.first()).click();
    await question.locator('.genesis-q__other input').fill(text);
    return;
  }
  await question.locator('textarea, input[type="text"]').first().fill(text);
}

// ------------------------------------------------------------------ una sola respuesta (objetivo, sexo): <select> o tarjetas
/** Control de una pregunta de una sola respuesta: el fieldset de tarjetas o el <select> de la base. */
export async function choiceControl(scope, field, label, { exact = false } = {}) {
  const { question, legacy } = await locate(scope, field, label, exact);
  return question || legacy;
}

const isSelect = async (control) => (await control.evaluate((element) => element.tagName)) === 'SELECT';

/** Opciones con su código, su texto y si están deshabilitadas (como antes los <option>). */
export async function choiceOptions(control) {
  if (await isSelect(control)) {
    return control.locator('option').evaluateAll((items) => items.map((item) => ({ value: item.value, label: item.textContent.trim(), disabled: item.disabled })));
  }
  return control.locator('input[type="radio"][value]').evaluateAll((items) => items.filter((item) => item.value !== 'on').map((item) => ({
    value: item.value,
    label: (document.getElementById(item.getAttribute('aria-labelledby') || '')?.textContent || item.closest('label')?.textContent || '').trim(),
    disabled: item.disabled,
  })));
}

/** Código elegido ('' si no hay ninguno). */
export async function choiceValue(control) {
  if (await isSelect(control)) return control.inputValue();
  const value = await control.getAttribute('data-q-value');
  return value ?? (await control.locator('input[type="radio"]:checked').first().getAttribute('value').catch(() => '')) ?? '';
}

/** Texto de la opción elegida (el <option> marcado o el título de la tarjeta marcada). */
export async function chosenLabel(control) {
  if (await isSelect(control)) return (await control.locator('option:checked').innerText()).trim();
  const value = await choiceValue(control);
  return (await choiceOptions(control)).find((option) => option.value === value)?.label ?? '';
}

/** Elige un código: selectOption en la base, su tarjeta en el cuestionario. */
export async function choose(control, value) {
  if (await isSelect(control)) await control.selectOption(String(value));
  else await parentLabel(control.locator(`input[type="radio"][value="${value}"]`).first()).click();
}

/** Valor vigente de una pregunta (el que se enviaría), en cualquiera de las dos interfaces. */
export async function readAnswer(scope, field, label, { exact = false } = {}) {
  const { question, legacy } = await locate(scope, field, label, exact);
  if (legacy) return legacy.inputValue();
  if ((await question.evaluate((element) => element.tagName)) !== 'FIELDSET') return question.locator('input, textarea').first().inputValue();
  return (await question.getAttribute('data-q-value')) ?? '';
}

/** ¿Está la pregunta en el formulario? (0 o 1, como antes el recuento de su campo). */
export async function questionPresent(scope, field, label, { exact = false } = {}) {
  return (await scope.locator(`[data-q-field="${field}"]`).count()) + (await scope.getByLabel(label, { exact }).count()) > 0 ? 1 : 0;
}

/** Preguntas visibles del formulario: fieldsets del cuestionario o controles de la base. */
export async function questionCount(form) {
  const questions = await form.locator('[data-q-field]').count();
  return questions || form.locator('input, select, textarea').count();
}

/** Primera etiqueta de pregunta (para medir su contraste): la legend del cuestionario o el <label> de la base. */
export async function firstQuestionLabel(form) {
  return (await form.locator('[data-q-field] > legend').count()) ? form.locator('[data-q-field] > legend').first() : form.locator('label').first();
}

/**
 * Envía el formulario: con el cuestionario de selección, «Revisar respuestas» y el botón del resumen; en la base, el botón
 * de envío directo. Si la revisión no pasa la validación, falla con el aviso del formulario.
 */
export async function send(scope, { name, testId } = {}) {
  const page = pageOf(scope);
  const review = scope.locator('[data-q-review]').first();
  if (!(await review.count())) {
    await (testId ? scope.getByTestId(testId) : scope.getByRole('button', { name, exact: true })).click();
    return;
  }
  const formId = await review.evaluate((element) => element.closest('form')?.getAttribute('data-testid') || '');
  const summary = formId ? page.getByTestId(`${formId}-summary`) : page.locator('.genesis-q-summary').first();
  if (await review.isVisible()) {
    await review.click();
    const alert = page.locator(formId ? `[data-testid="${formId}"] .genesis-q-form__alert` : '.genesis-q-form__alert').first();
    await summary.or(alert).first().waitFor();
    if (!(await summary.count())) throw new Error(`el cuestionario no pasó la revisión: ${await alert.innerText()}`);
  }
  await (testId ? summary.getByTestId(testId) : summary.getByRole('button', { name, exact: true })).click();
}

/**
 * ¿Impide guardar mientras falta algo? En la base, el botón deshabilitado; en el cuestionario de selección, «Revisar
 * respuestas» marca lo que falta y no muestra el resumen ni el botón de envío.
 */
export async function blocksIncomplete(form, name) {
  const review = form.locator('[data-q-review]').first();
  if (!(await review.count())) return form.getByRole('button', { name, exact: true }).isDisabled();
  const formId = await form.getAttribute('data-testid');
  await review.click();
  await form.locator('.genesis-q-form__alert').waitFor();
  return (await pageOf(form).getByTestId(`${formId}-summary`).count()) === 0;
}
