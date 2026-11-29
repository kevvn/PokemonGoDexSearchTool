/**
 * Shared React 19 ref-cleanup helpers for native `<dialog>` elements and dismissible overlays:
 * - Reads & resets `dialog.returnValue = ''` on `close` so stale return values never leak.
 * - Attaches pointer bounding-rect light-dismiss fallback when `closedBy` is unsupported,
 *   guarding `e.target === dialog` and resetting state on `pointerup` / `pointercancel`.
 */
export function createDialogRefHandler(dialogRefObj, onClose) {
  return (dialog) => {
    dialogRefObj.current = dialog;
    if (!dialog) return undefined;

    const handleClose = () => {
      const returnValue = dialog.returnValue || '';
      dialog.returnValue = '';
      onClose?.(returnValue);
    };

    dialog.addEventListener('close', handleClose);

    let cleanupOutside = null;
    if (
      typeof HTMLDialogElement !== 'undefined' &&
      !('closedBy' in HTMLDialogElement.prototype)
    ) {
      const isOutside = (e) => {
        const r = dialog.getBoundingClientRect();
        return (
          e.clientX < r.left ||
          e.clientX > r.right ||
          e.clientY < r.top ||
          e.clientY > r.bottom
        );
      };

      let pressedOutside = false;
      const onPointerDown = (e) => {
        pressedOutside = e.target === dialog && isOutside(e);
      };
      const onPointerUp = (e) => {
        const shouldClose = pressedOutside && e.target === dialog && isOutside(e);
        pressedOutside = false;
        if (shouldClose) {
          dialog.close();
        }
      };
      const onPointerCancel = () => {
        pressedOutside = false;
      };

      dialog.addEventListener('pointerdown', onPointerDown);
      dialog.addEventListener('pointerup', onPointerUp);
      dialog.addEventListener('pointercancel', onPointerCancel);
      cleanupOutside = () => {
        dialog.removeEventListener('pointerdown', onPointerDown);
        dialog.removeEventListener('pointerup', onPointerUp);
        dialog.removeEventListener('pointercancel', onPointerCancel);
      };
    }

    return () => {
      dialog.removeEventListener('close', handleClose);
      cleanupOutside?.();
      if (dialogRefObj.current === dialog) {
        dialogRefObj.current = null;
      }
    };
  };
}

/**
 * React 19 ref-cleanup helper that dismisses an open drawer or popover on Escape.
 */
export function createEscapeDismissRef(active, onDismiss) {
  return (node) => {
    if (!node || !active || typeof window === 'undefined') return undefined;
    const handleKeyDown = (e) => {
      if (e.key !== 'Escape' || e.defaultPrevented || e.isComposing) return;
      if (typeof document !== 'undefined' && document.querySelector('dialog[open]')) return;
      e.preventDefault();
      e.stopPropagation();
      onDismiss?.();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  };
}
