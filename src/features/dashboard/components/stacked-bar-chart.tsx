"use client";

/**
 * The month's bars, on their own.
 *
 * The chart lived inside the attendance panel and is now read in two places —
 * the panel, and the student / staff attendance cards — so it moved out here
 * unchanged rather than being drawn twice.
 */
import { CalendarClock } from "lucide-react";

import { useHydrated } from "@/hooks/use-hydrated";

import type { AttendancePoint } from "../types";

/** Present/absent color key for the stacked bars. */
export function ChartLegend({
  presentLabel = "Present",
  absentLabel = "Absent",
}: {
  presentLabel?: string;
  absentLabel?: string;
} = {}) {
  return (
    <div className="flex items-center justify-end gap-3 text-xs font-medium text-muted-foreground">
      <span className="flex items-center gap-1.5">
        <span
          className="size-2.5 rounded-sm"
          style={{ backgroundColor: "var(--chart-1)" }}
          aria-hidden
        />
        {presentLabel}
      </span>
      <span className="flex items-center gap-1.5">
        <span
          className="size-2.5 rounded-sm"
          style={{ backgroundColor: "var(--chart-2)" }}
          aria-hidden
        />
        {absentLabel}
      </span>
    </div>
  );
}

// Plot geometry (SVG user units; the svg scales to its container preserving ratio).
const W = 720;
const H = 240;
const PAD = { top: 14, right: 14, bottom: 26, left: 30 };
const PLOT_W = W - PAD.left - PAD.right;
const PLOT_H = H - PAD.top - PAD.bottom;
const TICKS = 4;

export function StackedBarChart({
  data,
  emptyHint = "Present vs absent will chart here once sign-ins are recorded this month.",
}: {
  data: AttendancePoint[];
  /** The line under "No attendance this month" — staff are not "absent". */
  emptyHint?: string;
}) {
  const hydrated = useHydrated();
  const hasActivity = data.some((d) => d.present > 0);

  const rawMax = Math.max(1, ...data.map((d) => d.present + d.absent));
  const niceMax = Math.max(TICKS, Math.ceil(rawMax / TICKS) * TICKS);

  const n = data.length;
  const baseline = PAD.top + PLOT_H;
  const h = (v: number) => (PLOT_H * v) / niceMax;
  // Bar slot width; bars fill ~70% of the slot with a small gap.
  const slot = n > 0 ? PLOT_W / n : PLOT_W;
  const barW = Math.max(3, Math.min(slot * 0.7, 26));
  const cx = (i: number) => PAD.left + slot * i + slot / 2;
  /*
   * Every date is written, not every third one.
   *
   * The axis used to thin the labels down to ten, so the bar somebody was
   * looking at — the day their child was absent — had no number under it and
   * had to be counted to from the nearest one that did. A month of two-digit
   * numbers fits across this chart; it only needs a smaller type.
   */
  const labelSize = n > 20 ? 9 : 10;

  if (!hasActivity) {
    return (
      <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-1.5 rounded-card-sm border border-dashed border-border bg-muted/20 px-4 py-5 text-center">
        <span className="flex size-8 items-center justify-center rounded-full bg-muted text-muted-foreground">
          <CalendarClock className="size-4" />
        </span>
        <p className="text-[14px] font-medium">No attendance this month</p>
        <p className="max-w-xs text-[12px] text-muted-foreground">
          {emptyHint}
        </p>
      </div>
    );
  }

  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      /*
        The chart takes the room it is given.

        It was a fixed 224px inside a panel that stretched to whatever the row
        was tall, so the difference showed up as a band of white under the
        bars. `h-full` inside a flexed card body means the panel's height and
        the chart's are the same thing.
      */
      className="h-full min-h-40 w-full"
      role="img"
      aria-label="Monthly attendance: present versus absent students, stacked per day"
    >
      {/* Y gridlines + labels */}
      {Array.from({ length: TICKS + 1 }, (_, i) => {
        const value = Math.round((niceMax / TICKS) * (TICKS - i));
        const yy = PAD.top + (PLOT_H * i) / TICKS;
        return (
          <g key={i}>
            <line
              x1={PAD.left}
              y1={yy}
              x2={W - PAD.right}
              y2={yy}
              stroke="var(--border)"
              strokeWidth={1}
              strokeDasharray={i === TICKS ? undefined : "4 5"}
            />
            <text
              x={PAD.left - 8}
              y={yy + 3}
              textAnchor="end"
              className="fill-muted-foreground"
              style={{ fontSize: 10 }}
            >
              {value}
            </text>
          </g>
        );
      })}

      {/* Stacked bars: present (bottom) + absent (top) */}
      {data.map((d, i) => {
        const x = cx(i) - barW / 2;
        const presentH = h(d.present);
        const absentH = h(d.absent);
        const presentY = baseline - presentH;
        const absentY = presentY - absentH;
        return (
          <g key={d.date}>
            {absentH > 0 ? (
              <rect
                x={x}
                y={absentY}
                width={barW}
                height={absentH}
                rx={2}
                fill="var(--chart-2)"
                opacity={0.85}
              />
            ) : null}
            {presentH > 0 ? (
              <rect
                x={x}
                y={presentY}
                width={barW}
                height={presentH}
                rx={2}
                fill="var(--chart-1)"
              />
            ) : null}
            <rect
              x={x}
              y={PAD.top}
              width={barW}
              height={PLOT_H}
              fill="transparent"
            >
              {hydrated && (
                <title>
                  {d.full}: {d.present} present · {d.absent} absent
                </title>
              )}
            </rect>
          </g>
        );
      })}

      {/* X labels — one per day. */}
      {data.map((d, i) => (
        <text
          key={d.date}
          x={cx(i)}
          y={H - 8}
          textAnchor="middle"
          className="fill-muted-foreground"
          style={{ fontSize: labelSize }}
        >
          {d.label}
        </text>
      ))}
    </svg>
  );
}
