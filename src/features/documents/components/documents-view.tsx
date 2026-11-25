"use client";

/**
 * Documents — what the school sends out and what it files.
 *
 * Two lists, as in the app: **Forms & Requests** go out to be signed and come
 * back, **Documents** are there to be read. The tabs sit at the left of the
 * table's own toolbar, beside the search, because they narrow the same list
 * the search does.
 */
import { useState } from "react";

import { cn } from "@/lib/utils";

import { DOCUMENT_TYPE } from "../types";
import { DocumentsTable } from "./documents-table";

const VIEWS = [
  { key: "forms", label: "Forms & Requests", type: DOCUMENT_TYPE.FORM_REQUEST },
  { key: "documents", label: "Documents", type: DOCUMENT_TYPE.DOCUMENT },
] as const;

export function DocumentsView() {
  const [view, setView] = useState<"forms" | "documents">("forms");

  const tabs = (
    <div className="flex flex-wrap items-center gap-1.5">
      {VIEWS.map((entry) => (
        <button
          key={entry.key}
          type="button"
          onClick={() => setView(entry.key)}
          aria-current={view === entry.key ? "page" : undefined}
          className={cn(
            "rounded-control border px-3.5 py-1.5 text-sm font-semibold transition-colors",
            view === entry.key
              ? "border-warning-soft bg-warning-soft text-warning-foreground"
              : "border-border text-muted-foreground hover:bg-muted hover:text-foreground",
          )}
        >
          {entry.label}
        </button>
      ))}
    </div>
  );

  /* Each list keeps its own search and filters — `key` gives it its own
     table rather than one that carries the other's state across. */
  const current = VIEWS.find((entry) => entry.key === view) ?? VIEWS[0];
  return <DocumentsTable key={current.key} type={current.type} tabs={tabs} />;
}
