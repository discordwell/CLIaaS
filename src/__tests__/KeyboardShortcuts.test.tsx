/** @vitest-environment jsdom */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const push = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }), usePathname: () => "/customers" }));

import KeyboardShortcuts from "@/components/KeyboardShortcuts";

const press = (key: string, target: Element = document.body) => fireEvent.keyDown(target, { key });

describe("keys on every page", () => {
  afterEach(() => { cleanup(); push.mockClear(); });

  it("G and a letter go to a page, a letter alone does not", () => {
    render(<KeyboardShortcuts />);
    press("a");
    expect(push).not.toHaveBeenCalled();
    press("g");
    press("a");
    expect(push).toHaveBeenCalledWith("/kb");
  });

  it("leaves somebody who types alone", () => {
    render(<><input aria-label="name" /><KeyboardShortcuts /></>);
    press("g", screen.getByLabelText("name"));
    press("i", screen.getByLabelText("name"));
    expect(push).not.toHaveBeenCalled();
  });

  it("? shows the keys and closes them again", () => {
    render(<KeyboardShortcuts />);
    press("?");
    expect(screen.getByRole("dialog")).toHaveTextContent("Inbox");
    press("?");
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
