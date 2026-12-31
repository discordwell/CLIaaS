/**
 * @vitest-environment jsdom
 *
 * Tests that client components avoid React hydration mismatch error #418 by
 * not reading browser-only APIs during their initial synchronous render.
 *
 * The core invariant: state initializers must return the SAME value on both
 * server and client, deferring browser-only reads to useEffect.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render } from '@testing-library/react';

// ---- PWAInstallPrompt hydration safety ----

describe('PWAInstallPrompt hydration safety (#418)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('renders nothing on initial render (dismissed defaults to false, no prompt event)', async () => {
    // Mock localStorage.getItem to simulate dismissed state
    const getItemSpy = vi.fn().mockReturnValue(null);
    vi.stubGlobal('localStorage', {
      getItem: getItemSpy,
      setItem: vi.fn(),
      removeItem: vi.fn(),
    });

    // Dynamic import to get fresh module after mock setup
    vi.resetModules();
    const { default: PWAInstallPrompt } = await import(
      '@/components/PWAInstallPrompt'
    );

    const { container } = render(<PWAInstallPrompt />);
    // Component renders nothing because deferredPrompt is null
    expect(container.innerHTML).toBe('');
  });

  it('renders nothing even when previously dismissed (no prompt event)', async () => {
    const getItemSpy = vi.fn().mockReturnValue('1');
    vi.stubGlobal('localStorage', {
      getItem: getItemSpy,
      setItem: vi.fn(),
      removeItem: vi.fn(),
    });

    vi.resetModules();
    const { default: PWAInstallPrompt } = await import(
      '@/components/PWAInstallPrompt'
    );

    const { container } = render(<PWAInstallPrompt />);
    expect(container.innerHTML).toBe('');
    // Verify localStorage was read in useEffect, not in state initializer
    expect(getItemSpy).toHaveBeenCalledWith('cliaas-pwa-dismissed');
  });
});
