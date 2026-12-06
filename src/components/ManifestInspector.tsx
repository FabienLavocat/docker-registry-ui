import { useState } from 'react';
import type { ImageReference, ManifestDetails } from '../types';
import { compactDigest, formatBytes, formatDateTimeWithAge } from '../utils/format';

interface ManifestInspectorProps {
  imageHost: string;
  selection?: ImageReference;
  details?: ManifestDetails;
  loading: boolean;
  error?: string;
}

export function ManifestInspector({ imageHost, selection, details, loading, error }: ManifestInspectorProps) {
  const [copied, setCopied] = useState<string>();

  async function copyValue(label: string, value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(label);
      window.setTimeout(() => setCopied((current) => (current === label ? undefined : current)), 1400);
    } catch {
      setCopied(undefined);
    }
  }

  if (!selection) {
    return (
      <aside className="inspector-panel" aria-labelledby="inspector-title">
        <div className="inspector-heading-row">
          <span className="section-label">Manifest inspector</span>
        </div>
        <div className="inspector-empty">
          <span className="material-symbols-outlined">deployed_code</span>
          <h2 id="inspector-title">Select an image tag</h2>
          <p>Choose a tag from the catalog to inspect its digest, media type, size, and pull command.</p>
        </div>
      </aside>
    );
  }

  const reference = `${imageHost}/${selection.repository}:${selection.tag}`;
  const pullCommand = `docker pull ${reference}`;

  return (
    <aside className="inspector-panel" aria-labelledby="inspector-title">
      <div className="inspector-heading-row">
        <span className="section-label">Manifest inspector</span>
      </div>
      <h2 id="inspector-title" className="inspector-title">{selection.repository}:{selection.tag}</h2>

      {loading ? (
        <div className="inspector-loading" aria-live="polite">
          <span className="loading-spinner" aria-hidden="true" />
          Loading manifest details…
        </div>
      ) : error ? (
        <div className="inline-error">{error}</div>
      ) : (
        <dl className="manifest-fields">
          <div>
            <dt>Repository</dt>
            <dd>{selection.repository}</dd>
          </div>
          <div>
            <dt>Tag</dt>
            <dd>{selection.tag}</dd>
          </div>
          <div className="manifest-field-wide">
            <dt>
              Digest
              {details?.digest && (
                <button type="button" onClick={() => copyValue('digest', details.digest!)}>
                  <span className="material-symbols-outlined" aria-hidden="true">
                    {copied === 'digest' ? 'check' : 'content_copy'}
                  </span>
                  {copied === 'digest' ? 'Copied' : 'Copy'}
                </button>
              )}
            </dt>
            <dd className="code-block" title={details?.digest}>{details?.digest ?? compactDigest(details?.digest)}</dd>
          </div>
          <div>
            <dt>Media type</dt>
            <dd className="mono-text">{details?.mediaType ?? '—'}</dd>
          </div>
          <div>
            <dt>Size</dt>
            <dd>{formatBytes(details?.size)}</dd>
          </div>
          <div>
            <dt>Created</dt>
            <dd>{formatDateTimeWithAge(details?.created)}</dd>
          </div>
        </dl>
      )}

      <div className="pull-command-block">
        <span className="section-label">Pull command</span>
        <div className="pull-command">
          <code>{pullCommand}</code>
          <button
            className={`copy-icon-button ${copied === 'pull' ? 'copied' : ''}`}
            type="button"
            aria-label="Copy pull command"
            onClick={() => copyValue('pull', pullCommand)}
          >
            <span className="material-symbols-outlined" aria-hidden="true">
              {copied === 'pull' ? 'check' : 'content_copy'}
            </span>
          </button>
        </div>
      </div>
    </aside>
  );
}
