"use client";

import Link from "next/link";
import { SettingsPanel } from "@/components/SettingsPanel";

export default function SettingsPage() {
  return (
    <div className="max-w-2xl">
      <h1 className="font-mono text-2xl uppercase tracking-widest mb-6">
        Settings
      </h1>
      <SettingsPanel />
      <div className="mt-6">
        <Link
          href="/"
          className="text-xs font-mono uppercase text-[var(--color-muted)] hover:text-[var(--color-fg)] transition-colors"
        >
          ← Back
        </Link>
      </div>
    </div>
  );
}
