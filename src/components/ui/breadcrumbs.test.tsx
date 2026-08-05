import React from "react";
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { Breadcrumbs } from "./breadcrumbs";

vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    ...rest
  }: {
    href: string;
    children: React.ReactNode;
  }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

const items = [
  { label: "Worlds", href: "/" },
  { label: "Middle", href: "/middle" },
  { label: "Current" },
];

describe("Breadcrumbs", () => {
  it("renders all labels", () => {
    render(<Breadcrumbs items={items} />);
    expect(screen.getByText("Worlds")).toBeInTheDocument();
    expect(screen.getByText("Middle")).toBeInTheDocument();
    expect(screen.getByText("Current")).toBeInTheDocument();
  });

  it("renders links for non-last items", () => {
    render(<Breadcrumbs items={items} />);
    const worlds = screen.getByText("Worlds");
    const middle = screen.getByText("Middle");
    expect(worlds.tagName).toBe("A");
    expect(middle.tagName).toBe("A");
    expect(worlds).toHaveAttribute("href", "/");
    expect(middle).toHaveAttribute("href", "/middle");
  });

  it("marks the last item with aria-current", () => {
    render(<Breadcrumbs items={items} />);
    expect(screen.getByText("Current")).toHaveAttribute("aria-current", "page");
  });

  it("does not render the last item as a link", () => {
    render(<Breadcrumbs items={items} />);
    const current = screen.getByText("Current");
    expect(current.tagName).not.toBe("A");
    expect(
      screen.queryByRole("link", { name: "Current" }),
    ).not.toBeInTheDocument();
  });
});
