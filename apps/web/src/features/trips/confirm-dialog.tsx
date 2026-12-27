import { useEffect, useRef } from "react";

export function ConfirmDialog({ title, text, action, pending, cancel, confirm }: {
  title: string; text: string; action: string; pending: boolean; cancel: () => void; confirm: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { dialog.current?.showModal(); }, []);
  return <dialog ref={dialog} className="trip-dialog" aria-labelledby="trip-dialog-title" onCancel={(event) => {
    event.preventDefault();
    if (!pending) cancel();
  }}>
    <div className="trip-section">
      <h2 id="trip-dialog-title">{title}</h2>
      <p>{text}</p>
      <div className="trip-actions">
        <button type="button" className="account-secondary" disabled={pending} onClick={cancel}>Отмена</button>
        <button type="button" className="trip-danger" disabled={pending} onClick={confirm}>{action}</button>
      </div>
    </div>
  </dialog>;
}
