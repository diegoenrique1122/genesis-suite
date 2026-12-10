// F7.3 de diciembre · Recorrido guiado: diálogo modal nativo a pantalla completa (foco atrapado, fondo inerte, Escape = saltar)
// con un recorte sobre el control del paso y una tarjeta con contador, «Anterior», «Siguiente»/«Terminar» y «Saltar».
// - Solo explica: no pulsa, no guarda, no navega. El control resaltado se desplaza a la vista si hace falta.
// - Si el control desaparece durante el recorrido (p. ej. cambió la vista), la tarjeta queda centrada con el mismo texto.
// - Movimiento: el contenido de cada paso entra con opacidad y desplazamiento (tokens F7.1); con movimiento reducido, nada se anima.
// - Foco: la tarjeta no se desmonta entre pasos (el botón enfocado sigue enfocado). Mientras se mide, la tarjeta es transparente
//   (nunca `visibility: hidden`, que haría perder el foco).
// - Lectores de pantalla: nombre y descripción del diálogo = título y cuerpo del paso; una región viva anuncia cada paso.
import { useCallback, useEffect, useRef, useState } from 'react';
import { guidanceText } from '../../guidance/guidanceText.js';
import { placeTourCard } from '../../guidance/tours.js';
import { findTourTarget, prefersReducedMotion } from '../../guidance/tourDom.js';

const SPOT_PAD = 6;

export default function GuidedTour({ steps, index, locale = 'es', onNext, onPrev, onSkip }) {
  const t = guidanceText(locale);
  const dialogRef = useRef(null);
  const cardRef = useRef(null);
  const primaryRef = useRef(null);
  const skipRef = useRef(onSkip);
  const [layout, setLayout] = useState({ key: null, rect: null, card: null, viewport: null });
  const step = steps[index];
  const total = steps.length;
  const last = index + 1 === total;
  const stepKey = `${index}:${step?.id}`;

  useEffect(() => {
    skipRef.current = onSkip;
  }, [onSkip]);

  // Apertura modal (una vez) y Escape = saltar. `showModal()` enfoca el primer control del diálogo («Saltar»); el foco inicial
  // va a «Siguiente», el paso natural con el teclado (Enter avanza; Escape sigue saltando).
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return undefined;
    const onCancel = (event) => {
      event.preventDefault();
      skipRef.current?.();
    };
    dialog.addEventListener('cancel', onCancel);
    if (!dialog.open) {
      if (typeof dialog.showModal === 'function') dialog.showModal();
      else dialog.setAttribute('open', '');
    }
    primaryRef.current?.focus({ preventScroll: true });
    return () => {
      dialog.removeEventListener('cancel', onCancel);
      if (dialog.open && typeof dialog.close === 'function') dialog.close();
    };
  }, []);

  const measure = useCallback(() => {
    const node = findTourTarget(step?.target);
    const box = node ? node.getBoundingClientRect() : null;
    const card = cardRef.current ? { width: cardRef.current.offsetWidth, height: cardRef.current.offsetHeight } : null;
    setLayout({
      key: stepKey,
      rect: box ? { top: box.top - SPOT_PAD, left: box.left - SPOT_PAD, width: box.width + SPOT_PAD * 2, height: box.height + SPOT_PAD * 2 } : null,
      card,
      viewport: { width: window.innerWidth, height: window.innerHeight },
    });
  }, [step?.target, stepKey]);

  // Cada paso: lleva el control a la vista y mide (en el cuadro siguiente); se vuelve a medir al desplazar o redimensionar.
  useEffect(() => {
    const node = findTourTarget(step?.target);
    if (node) node.scrollIntoView({ block: 'center', inline: 'nearest', behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
    let frame = window.requestAnimationFrame(measure);
    const schedule = () => {
      window.cancelAnimationFrame(frame);
      frame = window.requestAnimationFrame(measure);
    };
    window.addEventListener('resize', schedule);
    window.addEventListener('scroll', schedule, true);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener('resize', schedule);
      window.removeEventListener('scroll', schedule, true);
    };
  }, [measure, step?.target]);

  // El foco se queda en la tarjeta: al abrir va a «Siguiente»; si el control enfocado deja de servir (Anterior en el paso 1),
  // vuelve a «Siguiente».
  useEffect(() => {
    const active = document.activeElement;
    if (!cardRef.current?.contains(active) || active?.disabled) primaryRef.current?.focus({ preventScroll: true });
  }, [index]);

  if (!step) return null;
  const measured = Boolean(layout.card && layout.viewport);
  const current = measured && layout.key === stepKey;
  // Entre pasos se conserva la última posición (transparente) hasta medir la nueva: sin saltos ni pérdida de foco.
  const place = measured ? placeTourCard({ target: layout.rect, card: layout.card, viewport: layout.viewport }) : null;
  const spot = current ? layout.rect : null;

  return (
    <dialog
      ref={dialogRef}
      className="genesis-tour"
      aria-labelledby="genesis-tour-title"
      aria-describedby="genesis-tour-body"
      data-testid="guided-tour"
      data-step={step.id}
      data-index={index}
      data-total={total}
      data-target={spot ? step.target : 'none'}
    >
      {spot ? (
        <div className="genesis-tour__spotlight" aria-hidden="true" style={{ top: spot.top, left: spot.left, width: spot.width, height: spot.height }} />
      ) : (
        <div className="genesis-tour__shade" aria-hidden="true" />
      )}
      <section
        ref={cardRef}
        className="genesis-tour__card"
        data-side={current ? place.side : 'pending'}
        data-ready={current ? 'true' : 'false'}
        style={place ? { top: place.top, left: place.left } : { top: 0, left: 0 }}
      >
        <div key={stepKey} className="genesis-tour__content">
          <p className="genesis-tour__counter" data-testid="tour-counter">{t.counter(index + 1, total)}</p>
          <h2 id="genesis-tour-title" className="genesis-tour__title">{step.title}</h2>
          <p id="genesis-tour-body" className="genesis-tour__body">{step.body}</p>
          {step.state === 'disabled' ? <p className="genesis-tour__note" data-testid="tour-note">{t.unavailableNote}</p> : null}
        </div>
        <div className="genesis-tour__actions">
          <button type="button" className="genesis-tour__button genesis-tour__button--ghost" onClick={() => onSkip()} data-testid="tour-skip">{t.skip}</button>
          <span className="genesis-tour__spacer" />
          <button type="button" className="genesis-tour__button" onClick={() => onPrev()} disabled={index === 0} data-testid="tour-prev">{t.previous}</button>
          <button type="button" ref={primaryRef} className="genesis-tour__button genesis-tour__button--primary" onClick={() => onNext()} data-testid="tour-next">
            {last ? t.finish : t.next}
          </button>
        </div>
      </section>
      <p className="sr-only" aria-live="polite" data-testid="tour-live">{t.announce(index + 1, total, step.title, step.body)}</p>
    </dialog>
  );
}
