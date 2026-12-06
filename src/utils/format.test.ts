import { afterEach, describe, expect, it, vi } from 'vitest';
import { formatBytes, formatDateTimeWithAge, formatRelativeTime, shortImageId } from './format';

describe('formatBytes', () => {
  it('handles missing and zero byte values', () => {
    expect(formatBytes()).toBe('—');
    expect(formatBytes(Number.NaN)).toBe('—');
    expect(formatBytes(0)).toBe('0 B');
  });

  it('formats binary units', () => {
    expect(formatBytes(1024)).toBe('1.00 KB');
    expect(formatBytes(10 * 1024)).toBe('10.0 KB');
    expect(formatBytes(27.7 * 1024 ** 2)).toBe('27.7 MB');
  });
});

describe('formatRelativeTime', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('uses minutes, hours, days, months, and years only', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-15T12:00:00Z'));

    expect(formatRelativeTime('2026-01-15T11:59:40Z')).toBe('<1 minute ago');
    expect(formatRelativeTime('2026-01-15T11:58:00Z')).toBe('2 minutes ago');
    expect(formatRelativeTime('2026-01-15T09:00:00Z')).toBe('3 hours ago');
    expect(formatRelativeTime('2026-01-10T12:00:00Z')).toBe('5 days ago');
    expect(formatRelativeTime('2025-12-01T12:00:00Z')).toBe('1 month ago');
    expect(formatRelativeTime('2025-01-01T12:00:00Z')).toBe('1 year ago');
  });

  it('does not use weeks', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-15T12:00:00Z'));

    expect(formatRelativeTime('2026-01-08T12:00:00Z')).toBe('7 days ago');
  });
});

describe('formatDateTimeWithAge', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('combines the formatted timestamp and relative age', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 0, 15, 14, 0, 0));
    const created = new Date(2026, 0, 15, 12, 0, 0).toISOString();

    const formatted = formatDateTimeWithAge(created);
    expect(formatted).toContain('Jan 15, 2026');
    expect(formatted).toContain('(2 hours ago)');
  });

  it('handles missing values', () => {
    expect(formatDateTimeWithAge()).toBe('—');
  });
});

describe('shortImageId', () => {
  it('returns the first twelve hexadecimal digest characters', () => {
    expect(shortImageId('sha256:0123456789abcdef0123456789abcdef')).toBe('0123456789ab');
  });

  it('handles missing or malformed digests', () => {
    expect(shortImageId()).toBe('—');
    expect(shortImageId('sha256:')).toBe('—');
  });
});
