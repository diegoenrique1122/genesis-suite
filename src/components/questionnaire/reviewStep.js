// F7.4 de diciembre (entregable B) · Paso «Revisar antes de enviar» compartido por los formularios del cuestionario.
import { useEffect, useRef, useState } from 'react';

/**
 * Paso de revisión: el formulario sigue montado (oculto) mientras se revisa, así nada de lo elegido se pierde. Al revisar,
 * el foco va al título del resumen; al «Editar» un bloque, a su primera pregunta.
 */
export function useReviewStep() {
  const [reviewing, setReviewing] = useState(false);
  const formRef = useRef(null);
  const summaryRef = useRef(null);
  const target = useRef(null);
  useEffect(() => {
    if (reviewing) { summaryRef.current?.focus(); return; }
    const block = target.current;
    target.current = null;
    if (!block || !formRef.current) return;
    const question = formRef.current.querySelector(`[data-q-block="${block}"]`) || formRef.current.querySelector('[data-q-review]');
    const focusable = question?.matches?.('button, input, textarea, select') ? question
      : question?.querySelector('input:not([disabled]), textarea:not([disabled]), select:not([disabled]), button:not([disabled])');
    focusable?.focus();
    question?.scrollIntoView?.({ block: 'center' });
  }, [reviewing]);
  return {
    reviewing, formRef, summaryRef,
    open: () => setReviewing(true),
    edit: (block) => { target.current = block; setReviewing(false); },
    back: () => { target.current = '__review'; setReviewing(false); },
  };
}

/** Enfoca la primera pregunta con error (tras intentar revisar). */
export function focusFirstInvalid(container) {
  const question = container?.querySelector('.genesis-q--invalid');
  const focusable = question?.querySelector('input:not([disabled]), textarea:not([disabled]), select:not([disabled])');
  focusable?.focus();
  question?.scrollIntoView?.({ block: 'center' });
}
