"use client";

/**
 * What the school got back for what it posted.
 *
 * The office's screen alone — it reads across every family's posts, which is
 * exactly the reach no teacher and no parent should have, and the action
 * answers them with nothing.
 *
 * Two numbers that are easy to confuse are kept apart on purpose: views is how
 * many times posts were looked at, reach is how many different people did the
 * looking. One parent opening the wall ten times is ten views and one person.
 */
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Eye, Heart, Images, MessageCircle, Timer, Users } from "lucide-react";

import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/shared/ui/side-dialog";

import { mediaInsightsAction } from "../actions";
import type { InsightRow } from "../types";

/**
 * The stretches of time worth asking about, and a way to name your own.
 *
 * The two quick ones answer "how are we doing"; the custom pair answers a
 * question a school actually asks — how the week of the concert went.
 */
const RANGES = [
  { key: "7", label: "Last 7 days", days: 7 },
  { key: "30", label: "Last 30 days", days: 30 },
  { key: "custom", label: "Custom", days: 0 },
] as const;

/** A date as `YYYY-MM-DD` in the reader's own day, not in UTC. */
function isoDay(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function windowFor(days: number) {
  const to = new Date();
  const from = new Date();
  from.setDate(from.getDate() - (days - 1));
  return { from: isoDay(from), to: isoDay(to) };
}

export function MediaInsightsDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [range, setRange] = useState<string>("30");
  const [group, setGroup] = useState<"by_room" | "by_student" | "by_uploader">(
    "by_room",
  );
  /* Either end left empty falls back to the last 30 days' start, and to today —
     a half-filled range still answers something. */
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");

  const days = RANGES.find((r) => r.key === range)?.days ?? 30;
  const fallback = windowFor(days > 0 ? days : 30);
  const span =
    range === "custom"
      ? { from: from || fallback.from, to: to || fallback.to }
      : fallback;

  const insights = useQuery({
    queryKey: ["media", "insights", span.from, span.to],
    queryFn: () => mediaInsightsAction({ from: span.from, to: span.to }),
    enabled: open,
  });

  const data = insights.data;
  const rows: InsightRow[] = data ? data[group] : [];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Insights</DialogTitle>
          <DialogDescription>
            What the school got back for what it posted.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="flex flex-wrap gap-2">
            {RANGES.map((option) => (
              <Button
                key={option.key}
                size="sm"
                variant={range === option.key ? "secondary" : "ghost"}
                className={cn(
                  range === option.key &&
                    "bg-primary-muted text-primary-muted-foreground",
                )}
                onClick={() => setRange(option.key)}
              >
                {option.label}
              </Button>
            ))}
          </div>

          {range === "custom" ? (
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-2">
                <Label htmlFor="insights-from">From</Label>
                <Input
                  id="insights-from"
                  type="date"
                  max={isoDay(new Date())}
                  value={from}
                  onChange={(event) => setFrom(event.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="insights-to">To</Label>
                <Input
                  id="insights-to"
                  type="date"
                  max={isoDay(new Date())}
                  value={to}
                  onChange={(event) => setTo(event.target.value)}
                />
              </div>
            </div>
          ) : null}

          {insights.isPending ? (
            <div className="grid grid-cols-3 gap-3">
              {Array.from({ length: 6 }).map((_, index) => (
                <Skeleton key={index} className="h-20" />
              ))}
            </div>
          ) : (
            <>
              <div className="grid grid-cols-3 gap-3">
                <Metric
                  icon={<Eye className="size-4" />}
                  tone="info"
                  value={data?.impressions ?? 0}
                  label="Views"
                />
                <Metric
                  icon={<Users className="size-4" />}
                  tone="success"
                  value={data?.reach ?? 0}
                  label="People reached"
                />
                <Metric
                  icon={<Images className="size-4" />}
                  tone="neutral"
                  value={data?.posts ?? 0}
                  label="Posts"
                />
                <Metric
                  icon={<Heart className="size-4" />}
                  tone="danger"
                  value={data?.likes ?? 0}
                  label="Likes"
                />
                <Metric
                  icon={<MessageCircle className="size-4" />}
                  tone="success"
                  value={data?.comments ?? 0}
                  label="Comments"
                />
                <Metric
                  icon={<Timer className="size-4" />}
                  tone="warning"
                  value={data?.pending ?? 0}
                  label="Waiting"
                />
              </div>

              {/* The product's one tab strip: bordered pills, the one you are
                  on in soft amber. */}
              <nav className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    ["by_room", "By room"],
                    ["by_student", "By child"],
                    ["by_uploader", "By staff"],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setGroup(key)}
                    aria-current={group === key ? "page" : undefined}
                    className={cn(
                      "rounded-control border px-3.5 py-1.5 text-sm font-semibold transition-colors",
                      group === key
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-border text-muted-foreground hover:bg-muted hover:text-foreground",
                    )}
                  >
                    {label}
                  </button>
                ))}
              </nav>

              <div className="space-y-2">
                {rows.length === 0 ? (
                  <p className="rounded-lg border p-4 text-xs text-muted-foreground">
                    Nothing was posted in this stretch of time.
                  </p>
                ) : (
                  rows.map((row, index) => (
                    <div
                      key={`${group}-${row.id ?? "none"}-${index}`}
                      className="flex items-center gap-3 rounded-lg border p-3"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-semibold">
                          {row.label}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {row.posts} {row.posts === 1 ? "post" : "posts"} ·{" "}
                          {row.likes} {row.likes === 1 ? "like" : "likes"} ·{" "}
                          {row.comments}{" "}
                          {row.comments === 1 ? "comment" : "comments"}
                        </p>
                      </div>
                      <div className="text-right">
                        <p className="text-base font-bold">{row.impressions}</p>
                        <p className="text-[12px] text-muted-foreground">
                          views
                        </p>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

const TONES = {
  info: "bg-info-soft text-info-foreground",
  success: "bg-success-soft text-success-foreground",
  danger: "bg-danger-soft text-danger-foreground",
  warning: "bg-warning-soft text-warning-foreground",
  neutral: "bg-neutral-soft text-neutral-foreground",
} as const;

function Metric({
  icon,
  tone,
  value,
  label,
}: {
  icon: React.ReactNode;
  tone: keyof typeof TONES;
  value: number;
  label: string;
}) {
  return (
    <div className={cn("rounded-lg p-3", TONES[tone])}>
      {icon}
      <p className="mt-1.5 text-lg font-bold">{value}</p>
      <p className="text-[12px]">{label}</p>
    </div>
  );
}
