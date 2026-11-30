import { useEffect, useId, useRef, useState, type ReactNode } from 'react';

interface Props {
  /** One-line description of the current filters, shown next to the button. */
  summary: string;
  children: ReactNode;
}

/**
 * On narrow screens the controls live in a bottom sheet. Built on <dialog>
 * for focus trapping and Escape-to-close; tapping the backdrop also closes it.
 */
export function FiltersDrawer({ summary, children }: Props) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <>
      <div className="filter-bar">
        <button type="button" className="filter-button" aria-haspopup="dialog" onClick={() => setOpen(true)}>
          Filters
        </button>
        <span className="filter-summary">{summary}</span>
      </div>

      <dialog
        ref={ref}
        className="drawer"
        aria-labelledby={titleId}
        onClose={() => setOpen(false)}
        // The body fills the dialog, so a click on the dialog itself is a click on the backdrop.
        onClick={(e) => e.target === e.currentTarget && setOpen(false)}
      >
        <div className="drawer-body">
          <div className="drawer-header">
            <h2 id={titleId}>Filters</h2>
            <button type="button" onClick={() => setOpen(false)}>
              Done
            </button>
          </div>
          <div className="controls stacked">{children}</div>
        </div>
      </dialog>
    </>
  );
}
