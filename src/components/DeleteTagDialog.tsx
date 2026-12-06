import { useEffect } from 'react';

interface DeleteTagDialogProps {
  reference: string;
  digest?: string;
  deleting: boolean;
  error?: string;
  onCancel: () => void;
  onConfirm: () => void;
}

export function DeleteTagDialog({ reference, digest, deleting, error, onCancel, onConfirm }: DeleteTagDialogProps) {
  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape' && !deleting) {
        onCancel();
      }
    }

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [deleting, onCancel]);

  return (
    <div className="dialog-backdrop">
      <div className="confirm-dialog" role="dialog" aria-modal="true" aria-labelledby="delete-tag-title">
        <h2 id="delete-tag-title">Delete this tag?</h2>
        <p className="dialog-copy">
          This will delete the manifest digest referenced by <code>{reference}</code>.
        </p>
        {digest && (
          <div className="dialog-digest">
            <span>Manifest digest</span>
            <code>{digest}</code>
          </div>
        )}
        <div className="dialog-warning">
          If other tags point to the same manifest digest, those tags may stop resolving as well.
          This action cannot be undone from the UI.
        </div>
        {error && <div className="inline-error">{error}</div>}
        <div className="dialog-actions">
          <button className="secondary-button" type="button" onClick={onCancel} disabled={deleting}>
            Cancel
          </button>
          <button className="danger-button" type="button" onClick={onConfirm} disabled={deleting}>
            {deleting ? 'Deleting…' : 'Delete tag'}
          </button>
        </div>
      </div>
    </div>
  );
}
