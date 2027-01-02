import type { CSSProperties, ReactNode } from 'react';
import { createPortal } from 'react-dom';

/**
 * Dark layer over the whole screen with a window in its middle. It is placed outside of the page,
 * because pages are animated, and a window inside would be centred in the page, not on the screen.
 */
export function ModalBackdrop({
  onClick,
  style,
  children,
}: {
  onClick?: () => void;
  style?: CSSProperties;
  children: ReactNode;
}) {
  return createPortal(
    <div className="modal-backdrop" style={style} onClick={onClick}>
      {children}
    </div>,
    document.body
  );
}
