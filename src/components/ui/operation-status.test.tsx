import React from "react";
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { OperationStatus } from "./operation-status";

describe("OperationStatus component", () => {
  it("renders nothing when state is idle", () => {
    const { container } = render(<OperationStatus state="idle" />);
    expect(container).toBeEmptyDOMElement();
  });

  it("shows Saving… with status role and polite live region while saving", () => {
    render(<OperationStatus state="saving" />);
    const status = screen.getByRole("status");
    expect(status).toHaveAttribute("aria-live", "polite");
    expect(screen.getByText(/saving/i)).toBeInTheDocument();
  });

  it("shows Saved with status role when saved", () => {
    render(<OperationStatus state="saved" />);
    const status = screen.getByRole("status");
    expect(status).toHaveAttribute("aria-live", "polite");
    expect(screen.getByText("Saved")).toBeInTheDocument();
  });

  it("shows the error message with alert role when in error state", () => {
    render(<OperationStatus state="error" errorMessage="Autosave failed" />);
    const alert = screen.getByRole("alert");
    expect(alert).toHaveAttribute("aria-live", "polite");
    expect(screen.getByText("Autosave failed")).toBeInTheDocument();
  });

  it("falls back to 'Save failed' when no errorMessage is provided", () => {
    render(<OperationStatus state="error" />);
    expect(screen.getByRole("alert")).toBeInTheDocument();
    expect(screen.getByText("Save failed")).toBeInTheDocument();
  });

  it("fires onRetry when the Retry button is clicked", async () => {
    const onRetry = vi.fn();
    render(<OperationStatus state="error" errorMessage="Boom" onRetry={onRetry} />);
    const retry = screen.getByRole("button", { name: /retry/i });
    await userEvent.click(retry);
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it("does not render a Retry button when onRetry is not provided", () => {
    render(<OperationStatus state="error" errorMessage="Boom" />);
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });
});
