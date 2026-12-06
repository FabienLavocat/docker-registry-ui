export function formatBytes(bytes?: number): string {
  if (bytes === undefined || Number.isNaN(bytes)) {
    return '—';
  }

  if (bytes === 0) {
    return '0 B';
  }

  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const exponent = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const value = bytes / 1024 ** exponent;
  return `${value >= 10 ? value.toFixed(1) : value.toFixed(2)} ${units[exponent]}`;
}

export function formatDateTime(value?: string): string {
  if (!value) {
    return '—';
  }

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return value;
  }

  return new Intl.DateTimeFormat(undefined, {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    timeZoneName: 'short',
  }).format(date);
}

export function compactDigest(digest?: string): string {
  if (!digest) {
    return '—';
  }

  if (digest.length <= 24) {
    return digest;
  }

  return `${digest.slice(0, 15)}…${digest.slice(-6)}`;
}

export function formatRelativeTime(value?: string): string {
  if (!value) {
    return '—';
  }

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return '—';
  }

  const diffSeconds = Math.max(0, Math.floor((Date.now() - date.getTime()) / 1000));
  if (diffSeconds < 60) {
    return '<1 minute ago';
  }

  const intervals: Array<[number, string]> = [
    [31536000, 'year'],
    [2592000, 'month'],
    [86400, 'day'],
    [3600, 'hour'],
    [60, 'minute'],
  ];

  for (const [seconds, unit] of intervals) {
    const amount = Math.floor(diffSeconds / seconds);
    if (amount >= 1) {
      return `${amount} ${unit}${amount === 1 ? '' : 's'} ago`;
    }
  }

  return '<1 minute ago';
}

export function formatDateTimeWithAge(value?: string): string {
  if (!value) {
    return '—';
  }

  const dateTime = formatDateTime(value);
  const age = formatRelativeTime(value);
  return age === '—' ? dateTime : `${dateTime} (${age})`;
}

export function shortImageId(configDigest?: string): string {
  if (!configDigest) {
    return '—';
  }

  const [, hex = ''] = configDigest.split(':');
  return hex.slice(0, 12) || '—';
}
