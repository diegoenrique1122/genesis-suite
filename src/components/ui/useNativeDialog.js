// F7.1 · Diálogo modal nativo (<dialog> + showModal): foco atrapado y fondo inerte por el navegador, Escape cierra y el foco
// vuelve al control que lo abrió. El componente controla `open`; el <dialog> recibe `ref` (ref de función: funciona aunque
// el diálogo se monte después, p. ej. tras una pantalla de carga).
import { useCallback, useEffect, useRef, useState } from 'react';

// F8: `initialFocus` (opcional) es una ref al control que recibe el foco al abrir; sin ella, el navegador elige el primero.
export function useNativeDialog(open, onClose, { initialFocus = null } = {}) {
  const [node, setNode] = useState(null);
  const opener = useRef(null);
  const closeRef = useRef(onClose);
  const focusRef = useRef(initialFocus);

  useEffect(() => {
    closeRef.current = onClose;
    focusRef.current = initialFocus;
  }, [onClose, initialFocus]);

  useEffect(() => {
    if (!node) return undefined;
    const handleCancel = (event) => {
      event.preventDefault();
      closeRef.current?.();
    };
    const handleClose = () => {
      const target = opener.current;
      opener.current = null;
      if (target?.isConnected) target.focus({ preventScroll: true });
    };
    node.addEventListener('cancel', handleCancel);
    node.addEventListener('close', handleClose);
    return () => {
      node.removeEventListener('cancel', handleCancel);
      node.removeEventListener('close', handleClose);
    };
  }, [node]);

  useEffect(() => {
    if (!node) return;
    if (open && !node.open) {
      opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      if (typeof node.showModal === 'function') node.showModal();
      else node.setAttribute('open', '');
      focusRef.current?.current?.focus({ preventScroll: true });
    } else if (!open && node.open) {
      if (typeof node.close === 'function') node.close();
      else node.removeAttribute('open');
    }
  }, [node, open]);

  // Un clic en el fondo (fuera del panel) cierra igual que Escape.
  const onBackdropClick = useCallback((event) => {
    if (event.target === node) closeRef.current?.();
  }, [node]);

  return { ref: setNode, onBackdropClick };
}
