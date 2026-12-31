// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';

// Provide jsdom stubs for browser APIs used by page components
Object.defineProperty(window, 'matchMedia', {
  writable: true,
  value: vi.fn().mockImplementation((query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: vi.fn(),
    removeListener: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn(),
  })),
});

vi.mock('next/link', () => ({
  default: ({ children, href, ...props }: { children: React.ReactNode; href: string; [key: string]: unknown }) => (
    <a href={href} {...props}>{children}</a>
  ),
}));

import Home from '../page';
import NotFound from '../not-found';

describe('Home page', () => {
  it('renders without crashing', async () => {
    const { container } = render(await Home());
    expect(container.querySelector('main')).toBeInTheDocument();
  });

  it('renders the hero headline', async () => {
    render(await Home());
    expect(screen.getByText('AI lives in the command line')).toBeInTheDocument();
    expect(screen.getByText('Now, so does your helpdesk')).toBeInTheDocument();
  });

  it('renders the Start Pro Hosted CTA link', async () => {
    render(await Home());
    const signupLinks = screen.getAllByText('Start Pro Hosted');
    expect(signupLinks[0].closest('a')).toHaveAttribute('href', '/sign-up');
  });

  it('renders the Sign In link', async () => {
    render(await Home());
    const signinLink = screen.getAllByText('Sign in')[0];
    expect(signinLink.closest('a')).toHaveAttribute('href', '/sign-in');
  });

  it('renders pricing section with three tiers', async () => {
    render(await Home());
    expect(screen.getAllByText('BYOC').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('Pro Hosted')).toBeInTheDocument();
    expect(screen.getByText('Enterprise')).toBeInTheDocument();
  });

  it('shows Ides of March promo', async () => {
    render(await Home());
    const matches = screen.getAllByText(/Ides of March/);
    expect(matches.length).toBeGreaterThanOrEqual(1);
  });

  it('renders connector names', async () => {
    render(await Home());
    expect(screen.getByText('Zendesk')).toBeInTheDocument();
    expect(screen.getByText('Intercom')).toBeInTheDocument();
  });

  it('shows $59/mo for Pro Hosted with $79 strikethrough', async () => {
    render(await Home());
    expect(screen.getByText('$79')).toBeInTheDocument();
    expect(screen.getByText('$59')).toBeInTheDocument();
  });
});

describe('NotFound page', () => {
  it('renders without crashing', () => {
    const { container } = render(<NotFound />);
    expect(container.firstChild).toBeInTheDocument();
  });

  it('displays 404 text', () => {
    render(<NotFound />);
    expect(screen.getByText('404')).toBeInTheDocument();
  });

  it('displays "Route not found" message', () => {
    render(<NotFound />);
    expect(screen.getByText('Route not found')).toBeInTheDocument();
  });

  it('renders a return link to home', () => {
    render(<NotFound />);
    const returnLink = screen.getByText('Return to dashboard');
    expect(returnLink.closest('a')).toHaveAttribute('href', '/');
  });
});
