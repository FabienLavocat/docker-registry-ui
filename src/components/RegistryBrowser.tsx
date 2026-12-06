import { useMemo, useState } from 'react';
import type { ImageReference, ManifestSummaryMap, RepositoryEntry } from '../types';
import { DeleteTagDialog } from './DeleteTagDialog';
import { formatBytes, formatRelativeTime, shortImageId } from '../utils/format';

interface RegistryBrowserProps {
  entries: RepositoryEntry[];
  imageHost: string;
  refreshing: boolean;
  selectedImage?: ImageReference;
  manifestSummaries: ManifestSummaryMap;
  onRefresh: () => void;
  onSelectImage: (image: ImageReference) => void;
  onDeleteTag: (image: ImageReference) => Promise<void>;
}

function namespaceOf(repository: string): string {
  const parts = repository.split('/');
  return parts.length > 1 ? parts[0] : '—';
}

export function RegistryBrowser({
  entries,
  imageHost,
  refreshing,
  selectedImage,
  manifestSummaries,
  onRefresh,
  onSelectImage,
  onDeleteTag,
}: RegistryBrowserProps) {
  const [query, setQuery] = useState('');
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [copiedReference, setCopiedReference] = useState<string>();
  const [deleteRequest, setDeleteRequest] = useState<ImageReference>();
  const [deleteError, setDeleteError] = useState<string>();
  const [deleting, setDeleting] = useState(false);

  const filteredEntries = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();
    if (!normalizedQuery) {
      return entries;
    }

    return entries.filter(
      (entry) =>
        entry.name.toLowerCase().includes(normalizedQuery) ||
        entry.tags.some((tag) => tag.toLowerCase().includes(normalizedQuery)),
    );
  }, [entries, query]);

  const allVisibleRepositoriesExpanded =
    filteredEntries.length > 0 && filteredEntries.every((entry) => expanded.has(entry.name));

  function toggleRepository(name: string) {
    setExpanded((current) => {
      const next = new Set(current);
      if (next.has(name)) {
        next.delete(name);
      } else {
        next.add(name);
      }
      return next;
    });
  }

  function toggleAllRepositories() {
    setExpanded((current) => {
      const next = new Set(current);
      if (allVisibleRepositoriesExpanded) {
        filteredEntries.forEach((entry) => next.delete(entry.name));
      } else {
        filteredEntries.forEach((entry) => next.add(entry.name));
      }
      return next;
    });
  }

  function requestDelete(image: ImageReference) {
    setDeleteError(undefined);
    setDeleteRequest(image);
  }

  async function confirmDelete() {
    if (!deleteRequest) {
      return;
    }

    setDeleting(true);
    setDeleteError(undefined);
    try {
      await onDeleteTag(deleteRequest);
      setDeleteRequest(undefined);
    } catch (error) {
      setDeleteError(error instanceof Error ? error.message : 'Unable to delete this tag.');
    } finally {
      setDeleting(false);
    }
  }

  async function copyReference(reference: string) {
    try {
      await navigator.clipboard.writeText(reference);
      setCopiedReference(reference);
      window.setTimeout(() => setCopiedReference((current) => (current === reference ? undefined : current)), 1400);
    } catch {
      setCopiedReference(undefined);
    }
  }

  return (
    <section className="catalog-panel" aria-labelledby="catalog-title">
      <div className="catalog-toolbar">
        <h2 id="catalog-title">Repositories and tags</h2>
        <div className="toolbar-actions">
          <button className="secondary-button" type="button" onClick={toggleAllRepositories}>
            <span className="material-symbols-outlined">unfold_more</span>
            {allVisibleRepositoriesExpanded ? 'Collapse all' : 'Expand all'}
          </button>
          <button className="secondary-button" type="button" onClick={onRefresh} disabled={refreshing}>
            <span className="material-symbols-outlined">refresh</span>
            {refreshing ? 'Refreshing…' : 'Refresh'}
          </button>
        </div>
      </div>

      <label className="search-box">
        <span className="material-symbols-outlined">search</span>
        <input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Filter repositories or tags…"
          aria-label="Filter repositories or tags"
        />
      </label>

      {entries.some((entry) => entry.error) && (
        <div className="warning-banner" role="status">
          <span className="material-symbols-outlined">warning</span>
          Some repositories could not be read completely. Expand affected rows for details.
        </div>
      )}

      {entries.length === 0 ? (
        <div className="empty-state">
          <span className="material-symbols-outlined">inventory_2</span>
          <h3>No repositories yet</h3>
          <p>Push an image to this registry and refresh the catalog.</p>
        </div>
      ) : filteredEntries.length === 0 ? (
        <div className="empty-state">
          <span className="material-symbols-outlined">search_off</span>
          <h3>No matching manifests</h3>
          <p>Active query or namespace filter returned 0 repositories.</p>
          <button className="secondary-button" type="button" onClick={() => setQuery('')}>Clear filters</button>
        </div>
      ) : (
        <div className="catalog-table" role="table" aria-label="Repositories">
          <div className="catalog-table-header" role="row">
            <span />
            <span role="columnheader">Repository</span>
            <span role="columnheader">Namespace</span>
            <span role="columnheader">Tags</span>
          </div>

          {filteredEntries.map((entry) => {
            const isExpanded = expanded.has(entry.name);
            return (
              <div className="repository-group" key={entry.name}>
                <button
                  className="repository-row"
                  type="button"
                  onClick={() => toggleRepository(entry.name)}
                  aria-expanded={isExpanded}
                >
                  <span className={`chevron ${isExpanded ? 'open' : ''}`} aria-hidden="true">›</span>
                  <span className="repository-name">{entry.name}</span>
                  <span className="repository-namespace">{namespaceOf(entry.name)}</span>
                  <span className="repository-count">{entry.tags.length}</span>
                </button>

                {isExpanded && (
                  <div className="expanded-tag-area">
                    {entry.error ? (
                      <div className="inline-error">{entry.error}</div>
                    ) : entry.tags.length === 0 ? (
                      <div className="muted-line">No tags are currently available for this repository.</div>
                    ) : (
                      entry.tags.map((tag) => {
                        const reference = `${imageHost}/${entry.name}:${tag}`;
                        const isSelected = selectedImage?.repository === entry.name && selectedImage.tag === tag;
                        const summary = manifestSummaries[`${entry.name}:${tag}`];
                        return (
                          <div className={`tag-row ${isSelected ? 'selected' : ''}`} key={tag}>
                            <button
                              className="tag-select-button"
                              type="button"
                              onClick={() => onSelectImage({ repository: entry.name, tag })}
                            >
                              <code>{reference}</code>
                              <span className="tag-badge">{tag}</span>
                              <span className="tag-image-id" title={summary?.configDigest ?? 'Image ID unavailable'}>
                                {summary === undefined ? '…' : shortImageId(summary?.configDigest)}
                              </span>
                              <span className="tag-size" title="Compressed image size">
                                {summary === undefined ? '…' : formatBytes(summary?.size)}
                              </span>
                              <span className="tag-age" title={summary?.created ? new Date(summary.created).toLocaleString() : 'Creation time unavailable'}>
                                {summary === undefined ? '…' : formatRelativeTime(summary?.created)}
                              </span>
                            </button>
                            <div className="tag-actions">
                              <button
                                className={`copy-icon-button ${copiedReference === reference ? 'copied' : ''}`}
                                type="button"
                                aria-label={`Copy ${reference}`}
                                onClick={() => copyReference(reference)}
                              >
                                <span className="material-symbols-outlined" aria-hidden="true">
                                  {copiedReference === reference ? 'check' : 'content_copy'}
                                </span>
                              </button>
                              <button
                                className="delete-icon-button"
                                type="button"
                                aria-label={`Delete ${reference}`}
                                onClick={() => requestDelete({ repository: entry.name, tag })}
                              >
                                <span className="material-symbols-outlined" aria-hidden="true">delete</span>
                              </button>
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
      {deleteRequest && (
        <DeleteTagDialog
          reference={`${imageHost}/${deleteRequest.repository}:${deleteRequest.tag}`}
          digest={manifestSummaries[`${deleteRequest.repository}:${deleteRequest.tag}`]?.digest}
          deleting={deleting}
          error={deleteError}
          onCancel={() => {
            if (!deleting) {
              setDeleteRequest(undefined);
              setDeleteError(undefined);
            }
          }}
          onConfirm={confirmDelete}
        />
      )}
    </section>
  );
}
