'use client';

import { useEffect, useId, useRef, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { useLocale } from './locale';

export function Dialog({
  open,
  onClose,
  title,
  description,
  children,
  preventClose = false,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  children: ReactNode;
  preventClose?: boolean;
}) {
  const { t } = useLocale();
  const ref = useRef<HTMLDialogElement>(null);
  const heading = useId();
  const subtitle = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      aria-labelledby={heading}
      aria-describedby={description ? subtitle : undefined}
      className="dialog"
      onClose={onClose}
      onCancel={(event) => {
        if (preventClose) event.preventDefault();
      }}
      onClick={(event) => {
        if (!preventClose && event.target === event.currentTarget) event.currentTarget.close();
      }}
    >
      <div className="dialog-content">
        <div className="dialog-heading">
          <div>
            <h2 id={heading}>{title}</h2>
            {description && <p id={subtitle}>{description}</p>}
          </div>
          <button
            className="icon-button"
            type="button"
            onClick={() => ref.current?.close()}
            aria-label={t('common.close')}
            disabled={preventClose}
          >
            <X size={19} />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}
