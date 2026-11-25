"use client";

/**
 * The school's goal sheet, drawn on screen the way their workbook draws it.
 *
 * Row one names the quarter, row two is DATE and a column per item in orange,
 * a row per school day under it, then AVERAGE and PROMPT LEVEL. The quarters
 * sit side by side, the quarter's own average in the gap after each one —
 * the same sheet the "Report as Excel" download writes, so what is read here
 * and what is handed round agree.
 */
import { useEffect, useRef, useState } from "react";

import { cn } from "@/lib/utils";

import type {
  GoalReport,
  QuarterReport,
} from "../services/goal-report.service";

/** `YYYY-MM-DD` → `9/8/25`, the sheet's own date format. */
function shortDate(iso: string): string {
  const [year, month, day] = iso.split("-");
  return `${Number(month)}/${Number(day)}/${year?.slice(2)}`;
}

const cell = "border border-border px-2 py-1 text-xs whitespace-nowrap";
const header = `${cell} bg-[#FF9900] font-bold text-black`;
const total = `${cell} font-bold`;

/** One quarter's block. */
/** A filled cell someone clicked — what it says and who put it there. */
interface PickedCell {
  key: string;
  date: string;
  item: string;
  value: string;
  by: string | null;
  at: string | null;
  /** Absent in attendance with nothing saved — nobody typed it. */
  fromAttendance: boolean;
}

function QuarterBlock({
  block,
  picked,
  onPick,
}: {
  block: QuarterReport;
  picked: string | null;
  onPick: (cell: PickedCell | null) => void;
}) {
  const fieldKeys = [
    ...new Set(block.rows.flatMap((row) => Object.keys(row.fields))),
  ];
  const span = 1 + block.columns.length + fieldKeys.length;

  return (
    <table className="shrink-0 border-collapse">
      <thead>
        <tr>
          <th className={cn(cell, "text-left font-bold")} colSpan={span}>
            {block.quarter.name}
          </th>
          <th className="w-24" />
        </tr>
        <tr>
          <th className={cn(header, "text-left")}>DATE</th>
          {block.columns.map((column) => (
            <th key={column.item_id} className={header}>
              {column.title}
            </th>
          ))}
          {fieldKeys.map((key) => (
            <th key={key} className={header}>
              {key}
            </th>
          ))}
          <th />
        </tr>
      </thead>
      <tbody>
        {block.rows.map((row) => (
          <tr key={row.date}>
            <td className={cell}>{shortDate(row.date)}</td>
            {block.columns.map((column) => {
              const shown = row.day_status ?? row.values[column.item_id];
              const key = `${block.quarter.id}:${row.date}:${column.item_id}`;
              const who = row.day_status
                ? row.day_saved
                : (row.saved[column.item_id] ?? null);
              return (
                <td
                  key={column.item_id}
                  className={cn(
                    cell,
                    "text-center",
                    row.day_status && "bg-amber-50 text-amber-900",
                    shown != null &&
                      "cursor-pointer hover:outline hover:outline-1 hover:outline-primary",
                    picked === key && "outline outline-2 outline-primary",
                  )}
                  title={shown != null ? "Who entered this" : undefined}
                  onClick={
                    shown == null
                      ? undefined
                      : () =>
                          onPick(
                            picked === key
                              ? null
                              : {
                                  key,
                                  date: row.date,
                                  item: column.title,
                                  value: String(shown),
                                  by: who?.by ?? null,
                                  at: who?.at ?? null,
                                  fromAttendance: Boolean(
                                    row.day_status && !row.day_saved,
                                  ),
                                },
                          )
                  }
                >
                  {shown ?? ""}
                </td>
              );
            })}
            {fieldKeys.map((key) => (
              <td key={key} className={cell}>
                {row.fields[key] ?? ""}
              </td>
            ))}
            <td />
          </tr>
        ))}
        <tr>
          <td className={total}>AVERAGE</td>
          {block.columns.map((column) => (
            <td key={column.item_id} className={cn(total, "text-center")}>
              {column.average ?? ""}
            </td>
          ))}
          {fieldKeys.map((key) => (
            <td key={key} className={cell} />
          ))}
          {/* The quarter's own average, in the gap — as on the sheet. */}
          <td className={cn(total, "text-center")}>{block.average ?? ""}</td>
        </tr>
        <tr>
          <td className={total}>PROMPT LEVEL</td>
          {block.columns.map((column) => (
            <td key={column.item_id} className={cn(total, "text-center")}>
              {column.prompt_level ?? ""}
            </td>
          ))}
          {fieldKeys.map((key) => (
            <td key={key} className={cell} />
          ))}
          <td className={cn(total, "text-center")}>
            {block.prompt_level ?? ""}
          </td>
        </tr>
      </tbody>
    </table>
  );
}

/** A goal's whole report: its quarters, side by side. */
/** `2026-11-12T19:14:00Z` → `Nov 12, 2026, 2:14 PM`, in the reader's clock. */
function savedAt(iso: string): string {
  return new Date(iso).toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

export function GoalSheetGrid({ report }: { report: GoalReport }) {
  const [picked, setPicked] = useState<PickedCell | null>(null);
  if (report.quarters.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        Nothing to show yet — set up the school year&apos;s quarters first.
      </p>
    );
  }
  return (
    <div className="space-y-2">
      {/* Who entered a value — click any filled cell. */}
      <p
        className={cn(
          "rounded-md border px-3 py-2 text-xs",
          picked ? "border-primary/40 bg-primary/5" : "text-muted-foreground",
        )}
        aria-live="polite"
      >
        {!picked
          ? "Click any filled cell to see who entered it and when."
          : picked.fromAttendance
            ? `${shortDate(picked.date)} · ${picked.item}: ${picked.value} — marked absent in attendance; nothing was typed for this day.`
            : `${shortDate(picked.date)} · ${picked.item}: ${picked.value} — entered by ${picked.by ?? "an unknown user"}${picked.at ? ` on ${savedAt(picked.at)}` : ""}.`}
      </p>
      <div className="overflow-x-auto">
        <div className="flex items-start gap-0">
          {report.quarters.map((block) => (
            <QuarterBlock
              key={block.quarter.id}
              block={block}
              picked={picked?.key ?? null}
              onPick={setPicked}
            />
          ))}
        </div>
      </div>
    </div>
  );
}

/**
 * What a goal's sheet will look like, while it is being written.
 *
 * Its items become the sheet's columns, so seeing them as columns while
 * typing them is the quickest way to get the sheet the school expects.
 */
export function GoalSheetPreview({
  name,
  items,
}: {
  name: string;
  items: { title: string; extra?: string[] }[];
}) {
  const columns = items.filter((item) => item.title.trim());
  const extra = columns.flatMap((item) => item.extra ?? []);
  const blank = ["", ""];

  return (
    <div className="space-y-1.5">
      <p className="text-xs font-semibold text-muted-foreground">
        How the sheet will look{name.trim() ? ` — ${name.trim()}` : ""}
      </p>
      <div className="overflow-x-auto">
        <table className="border-collapse">
          <thead>
            <tr>
              <th
                className={cn(cell, "text-left font-bold")}
                colSpan={1 + Math.max(columns.length, 1) + extra.length}
              >
                Quarter 1
              </th>
            </tr>
            <tr>
              <th className={cn(header, "text-left")}>DATE</th>
              {columns.length === 0 ? (
                <th className={cn(header, "font-normal italic")}>
                  add an item
                </th>
              ) : (
                columns.map((item, index) => (
                  <th key={index} className={header}>
                    {item.title}
                  </th>
                ))
              )}
              {extra.map((label, index) => (
                <th key={`x${index}`} className={header}>
                  {label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {blank.map((_, row) => (
              <tr key={row}>
                <td className={cn(cell, "text-muted-foreground")}>
                  {row === 0 ? "9/8/25" : "9/9/25"}
                </td>
                {Array.from(
                  { length: Math.max(columns.length, 1) + extra.length },
                  (_, index) => (
                    <td key={index} className={cell} />
                  ),
                )}
              </tr>
            ))}
            {["AVERAGE", "PROMPT LEVEL"].map((label) => (
              <tr key={label}>
                <td className={total}>{label}</td>
                {Array.from(
                  { length: Math.max(columns.length, 1) + extra.length },
                  (_, index) => (
                    <td key={index} className={cell} />
                  ),
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/* ------------------------------ the year, drawn ------------------------------ */

/*
 * One fixed colour per item, in order — the validated categorical palette.
 * An item keeps its colour however many items a quarter happens to have.
 */
const SERIES = [
  "#2a78d6",
  "#eb6834",
  "#1baf7a",
  "#eda100",
  "#e87ba4",
  "#008300",
  "#6250d6",
  "#e34948",
];

/** The Monday of a `YYYY-MM-DD`, as `YYYY-MM-DD`. */
function mondayIso(iso: string): string {
  const date = new Date(`${iso}T00:00:00Z`);
  const back = (date.getUTCDay() + 6) % 7;
  date.setUTCDate(date.getUTCDate() - back);
  return date.toISOString().slice(0, 10);
}

interface WeekPoint {
  week: string;
  /** Item id → the week's average, or null when nothing was recorded. */
  values: Record<number, number | null>;
}

/**
 * The whole year of one goal, a line per item.
 *
 * Each point is a week's average of the day percentages, so a year reads as a
 * trend rather than two hundred jagged days; a week with nothing recorded is a
 * gap, not a zero. The quarters are marked across the top, and the dashed line
 * at 85 is where the sheet starts calling it IND.
 */
export function GoalYearChart({ report }: { report: GoalReport }) {
  const items = new Map<number, string>();
  for (const block of report.quarters) {
    for (const column of block.columns) {
      if (!items.has(column.item_id)) items.set(column.item_id, column.title);
    }
  }
  const series = [...items.entries()].slice(0, SERIES.length);

  const sums = new Map<string, Map<number, number[]>>();
  for (const block of report.quarters) {
    for (const row of block.rows) {
      const week = mondayIso(row.date);
      if (!sums.has(week)) sums.set(week, new Map());
      if (row.day_status) continue;
      for (const [id] of series) {
        const value = row.values[id];
        if (value == null) continue;
        const bucket = sums.get(week)!;
        bucket.set(id, [...(bucket.get(id) ?? []), value]);
      }
    }
  }
  const weeks: WeekPoint[] = [...sums.keys()].sort().map((week) => {
    const bucket = sums.get(week)!;
    return {
      week,
      values: Object.fromEntries(
        series.map(([id]) => {
          const list = bucket.get(id) ?? [];
          return [
            id,
            list.length
              ? Math.round(list.reduce((a, b) => a + b, 0) / list.length)
              : null,
          ];
        }),
      ),
    };
  });

  const [hover, setHover] = useState<number | null>(null);
  const [width, setWidth] = useState(800);
  const frame = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const element = frame.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setWidth(Math.max(320, entry.contentRect.width));
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const hasData = weeks.some((point) =>
    Object.values(point.values).some((value) => value != null),
  );
  if (!hasData) {
    return (
      <p className="text-sm text-muted-foreground">
        Nothing recorded this year yet — the chart fills in as days are saved.
      </p>
    );
  }

  const height = 240;
  const pad = { top: 28, right: 16, bottom: 24, left: 32 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;
  const x = (index: number) =>
    pad.left +
    (weeks.length <= 1 ? plotW / 2 : (index / (weeks.length - 1)) * plotW);
  const y = (value: number) => pad.top + plotH - (value / 100) * plotH;

  /* A line breaks where a week has nothing, rather than drawing through it. */
  const pathFor = (id: number) => {
    let d = "";
    let pen = false;
    weeks.forEach((point, index) => {
      const value = point.values[id];
      if (value == null) {
        pen = false;
        return;
      }
      d += `${pen ? "L" : "M"}${x(index).toFixed(1)},${y(value).toFixed(1)}`;
      pen = true;
    });
    return d;
  };

  /* Where each quarter begins, by the first week that falls in it. */
  const quarterMarks = report.quarters
    .map((block) => ({
      name: block.quarter.name,
      index: weeks.findIndex(
        (point) => point.week >= mondayIso(block.quarter.start_date),
      ),
    }))
    .filter((mark) => mark.index >= 0);

  const hovered = hover == null ? null : weeks[hover];

  return (
    <div className="space-y-2">
      {/* Legend — every item named, so colour is never the only clue. */}
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
        {series.map(([id, title], index) => (
          <span key={id} className="inline-flex items-center gap-1.5">
            <span
              className="inline-block h-0.5 w-4 rounded"
              style={{ backgroundColor: SERIES[index] }}
            />
            {title}
          </span>
        ))}
      </div>

      <div ref={frame} className="relative w-full">
        <svg
          width={width}
          height={height}
          role="img"
          aria-label={`${report.goal_name}: weekly average per item across the year`}
          onMouseLeave={() => setHover(null)}
          onMouseMove={(event) => {
            const box = event.currentTarget.getBoundingClientRect();
            const at = event.clientX - box.left - pad.left;
            const index = Math.round(
              (at / plotW) * Math.max(weeks.length - 1, 1),
            );
            setHover(Math.min(Math.max(index, 0), weeks.length - 1));
          }}
        >
          {/* Recessive grid: 0, 25, 50, 75, 100. */}
          {[0, 25, 50, 75, 100].map((tick) => (
            <g key={tick}>
              <line
                x1={pad.left}
                x2={width - pad.right}
                y1={y(tick)}
                y2={y(tick)}
                stroke="currentColor"
                className="text-border"
              />
              <text
                x={pad.left - 6}
                y={y(tick) + 3}
                textAnchor="end"
                className="fill-muted-foreground text-[10px]"
              >
                {tick}
              </text>
            </g>
          ))}

          {/* Where the sheet's ladder reaches IND. */}
          <line
            x1={pad.left}
            x2={width - pad.right}
            y1={y(85)}
            y2={y(85)}
            stroke="currentColor"
            strokeDasharray="4 4"
            className="text-muted-foreground"
          />
          <text
            x={width - pad.right}
            y={y(85) - 4}
            textAnchor="end"
            className="fill-muted-foreground text-[10px]"
          >
            IND above 85
          </text>

          {quarterMarks.map((mark) => (
            <g key={mark.name + mark.index}>
              <line
                x1={x(mark.index)}
                x2={x(mark.index)}
                y1={pad.top - 14}
                y2={pad.top + plotH}
                stroke="currentColor"
                className="text-border"
              />
              <text
                x={x(mark.index) + 4}
                y={pad.top - 6}
                className="fill-foreground text-[11px] font-semibold"
              >
                {mark.name}
              </text>
            </g>
          ))}

          {series.map(([id], index) => (
            <path
              key={id}
              d={pathFor(id)}
              fill="none"
              stroke={SERIES[index]}
              strokeWidth={2}
              strokeLinejoin="round"
              strokeLinecap="round"
            />
          ))}

          {/* A dot on every week that has a value — a lone week, or one with a
              gap on both sides, has no line to show it otherwise. */}
          {series.map(([id], index) =>
            weeks.map((point, weekIndex) => {
              const value = point.values[id];
              return value == null ? null : (
                <circle
                  key={`${id}-${point.week}`}
                  cx={x(weekIndex)}
                  cy={y(value)}
                  r={3}
                  fill={SERIES[index]}
                />
              );
            }),
          )}

          {hovered && hover != null ? (
            <g>
              <line
                x1={x(hover)}
                x2={x(hover)}
                y1={pad.top}
                y2={pad.top + plotH}
                stroke="currentColor"
                className="text-muted-foreground"
              />
              {series.map(([id], index) => {
                const value = hovered.values[id];
                return value == null ? null : (
                  <circle
                    key={id}
                    cx={x(hover)}
                    cy={y(value)}
                    r={4}
                    fill={SERIES[index]}
                    stroke="white"
                    strokeWidth={2}
                  />
                );
              })}
            </g>
          ) : null}

          <text
            x={pad.left}
            y={height - 6}
            className="fill-muted-foreground text-[10px]"
          >
            {weeks[0] ? shortDate(weeks[0].week) : ""}
          </text>
          <text
            x={width - pad.right}
            y={height - 6}
            textAnchor="end"
            className="fill-muted-foreground text-[10px]"
          >
            {weeks.at(-1) ? shortDate(weeks.at(-1)!.week) : ""}
          </text>
        </svg>

        {hovered && hover != null ? (
          <div
            className="pointer-events-none absolute top-0 z-10 rounded-md border bg-popover px-2.5 py-1.5 text-xs shadow-md"
            style={{
              left: Math.min(x(hover) + 10, width - 180),
            }}
          >
            <p className="mb-1 font-semibold">
              Week of {shortDate(hovered.week)}
            </p>
            {series.map(([id, title], index) => (
              <p key={id} className="flex items-center gap-1.5">
                <span
                  className="inline-block size-2 rounded-full"
                  style={{ backgroundColor: SERIES[index] }}
                />
                <span className="text-muted-foreground">{title}</span>
                <span className="ml-auto pl-3 font-semibold">
                  {hovered.values[id] ?? "—"}
                </span>
              </p>
            ))}
          </div>
        ) : null}
      </div>
    </div>
  );
}

/* ---------------------------- a quarter, by the day ---------------------------- */

/**
 * One quarter of one goal, a bar per item per day — the workbook's own chart.
 *
 * The school's spreadsheet draws each sheet's latest quarter as clustered bars:
 * the dates along the bottom, one bar for each column on every day. This is
 * that chart, for any quarter, opening on the latest one that has anything in
 * it. Days off and blank days are left out, as the spreadsheet's are.
 */
export function GoalQuarterBars({ report }: { report: GoalReport }) {
  const withData = report.quarters.filter((block) =>
    block.rows.some(
      (row) =>
        !row.day_status &&
        Object.values(row.values).some((value) => value != null),
    ),
  );
  const [chosen, setChosen] = useState<number | null>(null);
  const [hover, setHover] = useState<number | null>(null);
  const [width, setWidth] = useState(800);
  const frame = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const element = frame.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setWidth(Math.max(320, entry.contentRect.width));
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const block =
    withData.find((candidate) => candidate.quarter.id === chosen) ??
    withData.at(-1) ??
    null;

  if (!block) {
    return (
      <p className="text-sm text-muted-foreground">
        No day has been recorded yet — the bars fill in as days are saved.
      </p>
    );
  }

  /* The same colour per item as the year chart: by the item's place in the
     whole year, not in this quarter. */
  const order = new Map<number, number>();
  for (const each of report.quarters) {
    for (const column of each.columns) {
      if (!order.has(column.item_id)) order.set(column.item_id, order.size);
    }
  }
  const series = block.columns
    .filter((column) => (order.get(column.item_id) ?? 99) < SERIES.length)
    .map((column) => ({
      id: column.item_id,
      title: column.title,
      color: SERIES[order.get(column.item_id)!]!,
    }));
  const days = block.rows.filter(
    (row) =>
      !row.day_status && series.some((item) => row.values[item.id] != null),
  );

  const height = 260;
  const pad = { top: 16, right: 12, bottom: 44, left: 32 };
  /* A day keeps a readable width; a long quarter scrolls inside its frame. */
  const groupW = Math.max(
    (width - pad.left - pad.right) / Math.max(days.length, 1),
    series.length * 7 + 6,
  );
  const svgW = pad.left + pad.right + groupW * days.length;
  const plotH = height - pad.top - pad.bottom;
  const y = (value: number) => pad.top + plotH - (value / 100) * plotH;
  const barW = Math.max(
    Math.min((groupW - 6) / Math.max(series.length, 1) - 2, 18),
    3,
  );
  const hovered = hover == null ? null : days[hover];
  /* Every date when they fit, otherwise every few — never on top of each other. */
  const labelEvery = Math.max(1, Math.ceil(40 / groupW));

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
          {series.map((item) => (
            <span key={item.id} className="inline-flex items-center gap-1.5">
              <span
                className="inline-block size-2.5 rounded-sm"
                style={{ backgroundColor: item.color }}
              />
              {item.title}
            </span>
          ))}
        </div>
        {withData.length > 1 ? (
          <div className="flex rounded-md border p-0.5">
            {withData.map((each) => (
              <button
                key={each.quarter.id}
                type="button"
                onClick={() => {
                  setChosen(each.quarter.id);
                  setHover(null);
                }}
                className={cn(
                  "rounded px-2.5 py-0.5 text-xs font-medium",
                  each === block
                    ? "bg-primary text-primary-foreground"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {each.quarter.name}
              </button>
            ))}
          </div>
        ) : null}
      </div>

      <div ref={frame} className="relative w-full overflow-x-auto">
        <svg
          width={Math.max(svgW, width)}
          height={height}
          role="img"
          aria-label={`${report.goal_name}: each day of ${block.quarter.name}, a bar per item`}
          onMouseLeave={() => setHover(null)}
        >
          {[0, 25, 50, 75, 100].map((tick) => (
            <g key={tick}>
              <line
                x1={pad.left}
                x2={pad.left + groupW * days.length}
                y1={y(tick)}
                y2={y(tick)}
                stroke="currentColor"
                className="text-border"
              />
              <text
                x={pad.left - 6}
                y={y(tick) + 3}
                textAnchor="end"
                className="fill-muted-foreground text-[10px]"
              >
                {tick}
              </text>
            </g>
          ))}

          {days.map((row, dayIndex) => {
            const left = pad.left + groupW * dayIndex;
            const start = left + (groupW - series.length * (barW + 2) + 2) / 2;
            return (
              <g key={row.date} onMouseEnter={() => setHover(dayIndex)}>
                {/* The whole day is the hover target, not the thin bars. */}
                <rect
                  x={left}
                  y={pad.top}
                  width={groupW}
                  height={plotH}
                  fill={hover === dayIndex ? "currentColor" : "transparent"}
                  className="text-muted/60"
                />
                {series.map((item, index) => {
                  const value = row.values[item.id];
                  if (value == null) return null;
                  const top = y(Math.max(value, 0));
                  return (
                    <rect
                      key={item.id}
                      x={start + index * (barW + 2)}
                      y={top}
                      width={barW}
                      height={Math.max(pad.top + plotH - top, 1)}
                      rx={Math.min(2, barW / 2)}
                      fill={item.color}
                    />
                  );
                })}
                {dayIndex % labelEvery === 0 ? (
                  <text
                    x={left + groupW / 2}
                    y={height - pad.bottom + 14}
                    textAnchor="middle"
                    className="fill-muted-foreground text-[10px]"
                  >
                    {shortDate(row.date)}
                  </text>
                ) : null}
              </g>
            );
          })}
        </svg>

        {hovered && hover != null ? (
          <div
            className="pointer-events-none absolute top-0 z-10 rounded-md border bg-popover px-2.5 py-1.5 text-xs shadow-md"
            style={{
              left: Math.min(
                pad.left + groupW * (hover + 1) + 6,
                Math.max(svgW, width) - 190,
              ),
            }}
          >
            <p className="mb-1 font-semibold">{shortDate(hovered.date)}</p>
            {series.map((item) => (
              <p key={item.id} className="flex items-center gap-1.5">
                <span
                  className="inline-block size-2 rounded-sm"
                  style={{ backgroundColor: item.color }}
                />
                <span className="text-muted-foreground">{item.title}</span>
                <span className="ml-auto pl-3 font-semibold">
                  {hovered.values[item.id] ?? "—"}
                </span>
              </p>
            ))}
          </div>
        ) : null}
      </div>
    </div>
  );
}
