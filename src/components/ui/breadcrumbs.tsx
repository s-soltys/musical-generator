"use client";

import Link from "next/link";
import { ChevronRight } from "lucide-react";

export type Crumb = { label: string; href?: string };

export function Breadcrumbs({ items }: { items: Crumb[] }) {
  return (
    <nav aria-label="Breadcrumb">
      <ol className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-widest">
        {items.map((item, i) => {
          const isLast = i === items.length - 1;
          return (
            <li key={i} className="flex items-center gap-1.5">
              {isLast ? (
                <span aria-current="page" className="text-[var(--color-fg)]">
                  {item.label}
                </span>
              ) : (
                <>
                  <Link
                    href={item.href ?? "#"}
                    className="text-[var(--color-muted)] hover:text-[var(--color-accent)]"
                  >
                    {item.label}
                  </Link>
                  <ChevronRight className="h-3 w-3 text-[var(--color-muted)]/50" />
                </>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
