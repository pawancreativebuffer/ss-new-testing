/**
 * Dashboard metric cards (CLAUDE.md §9a + legacy `DashboardController` stat cards): Total students,
 * Present today, Absent today, Active staff, plus the legacy Total Parents, Total Media, Total
 * Notes and Total Incidents counts.
 *
 * Design (reference): a row of compact white pill-cards, each with a soft pastel icon chip on the
 * left and a bold value + short muted label stacked on the right. Icon tones vary per card for a
 * clean, modern multi-tone grid. Each card links through to its module.
 *
 * The teacher row also gets an "Activities" card (legacy `schoolManagement/index.blade.php`): a
 * button that opens a modal with Incidents/Notes totals, each linking to its module.
 */
"use client";

import Link from "next/link";
import {
  AlertTriangle,
  ClipboardList,
  GraduationCap,
  Images,
  StickyNote,
  Users,
  UsersRound,
  type LucideIcon,
} from "lucide-react";

import { cn } from "@/lib/utils";
import { useCan } from "@/providers/auth-provider";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/shared/ui/side-dialog";

import type { DashboardMetrics } from "../types";

type Tone = "primary" | "success" | "danger" | "info" | "warning" | "cream";

/**
 * Per-tone styling. `card` tints the glossy gradient background + border + colored glow;
 * `icon` is the saturated, glossy icon chip. The `via-card to-card` base fades the tint
 * into the surface so the color reads as a soft wash, not a solid block.
 */
const TONE: Record<Tone, { card: string; icon: string }> = {
  primary: {
    card: "border-primary/15 shadow-[10px_0_16px_-22px_var(--primary)] group-hover/metric:shadow-[12px_0_20px_-20px_var(--primary)]",
    icon: "bg-gradient-to-br from-primary to-primary/75 text-primary-foreground shadow-[0_3px_8px_-4px_var(--primary)]",
  },
  success: {
    card: "border-success/15 shadow-[10px_0_16px_-22px_var(--success)] group-hover/metric:shadow-[12px_0_20px_-20px_var(--success)]",
    icon: "bg-gradient-to-br from-success to-success/75 text-white shadow-[0_3px_8px_-4px_var(--success)]",
  },
  danger: {
    card: "border-danger/15 shadow-[10px_0_16px_-22px_var(--danger)] group-hover/metric:shadow-[12px_0_20px_-20px_var(--danger)]",
    icon: "bg-gradient-to-br from-danger to-danger/75 text-white shadow-[0_3px_8px_-4px_var(--danger)]",
  },
  info: {
    card: "border-info/15 shadow-[10px_0_16px_-22px_var(--info)] group-hover/metric:shadow-[12px_0_20px_-20px_var(--info)]",
    icon: "bg-gradient-to-br from-info to-info/75 text-white shadow-[0_3px_8px_-4px_var(--info)]",
  },
  warning: {
    card: "border-warning/15 shadow-[10px_0_16px_-22px_var(--warning)] group-hover/metric:shadow-[12px_0_20px_-20px_var(--warning)]",
    icon: "bg-gradient-to-br from-warning to-warning/75 text-white shadow-[0_3px_8px_-4px_var(--warning)]",
  },
  cream: {
    card: "border-warning/15 shadow-[10px_0_16px_-22px_var(--warning)] group-hover/metric:shadow-[12px_0_20px_-20px_var(--warning)]",
    icon: "bg-gradient-to-br from-warning to-warning/75 text-white shadow-[0_3px_8px_-4px_var(--warning)]",
  },
};

/**
 * Shared card chrome (tinted gradient surface + glossy icon chip). Used by both the link cards
 * and the interactive Activities card so they read as one system.
 */
function StatCardShell({
  icon: Icon,
  tone,
  children,
}: {
  icon: LucideIcon;
  tone: Tone;
  children: React.ReactNode;
}) {
  return (
    <div
      className={cn(
        /* A card with weight: the app's own shadow under it, room around the
           number, and a tile big enough to read at a glance. */
        "relative flex h-full items-center gap-3 overflow-hidden rounded-card border bg-gradient-to-l via-card to-card p-4 shadow-card transition-all duration-200 group-hover/metric:-translate-y-0.5",
        TONE[tone].card,
      )}
    >
      {/* Dotted texture — subtle grain over the tinted surface. */}
      <span
        aria-hidden
        className="pointer-events-none absolute inset-0 [background-image:radial-gradient(circle_at_1px_1px,rgb(0_0_0/0.035)_1px,transparent_0)] [background-size:18px_18px] opacity-40"
      />
      {/* Glossy top sheen. */}
      <span
        aria-hidden
        className="pointer-events-none absolute inset-x-0 top-0 h-1/2 bg-gradient-to-b from-white/30 to-transparent"
      />
      <span
        className={cn(
          "relative z-10 flex size-10 shrink-0 items-center justify-center rounded-card-sm ring-1 ring-white/40 transition-transform duration-200 group-hover/metric:scale-105",
          TONE[tone].icon,
        )}
      >
        <Icon className="size-5" />
      </span>
      <div className="relative z-10 min-w-0">{children}</div>
    </div>
  );
}

function StatCard({
  label,
  value,
  icon,
  tone,
  href,
}: {
  label: string;
  value: number;
  icon: LucideIcon;
  tone: Tone;
  href: string;
}) {
  return (
    <Link
      href={href}
      className="group/metric block rounded-card focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:outline-none"
    >
      <StatCardShell icon={icon} tone={tone}>
        <p className="font-heading text-2xl leading-none font-bold tracking-tight tabular-nums">
          {value}
        </p>
        <p className="mt-1 truncate text-xs font-medium text-muted-foreground">
          {label}
        </p>
      </StatCardShell>
    </Link>
  );
}

/**
 * Activities card (legacy `schoolManagement/index.blade.php` → `#activitiesModal`). A button
 * styled like the metric cards that opens a dialog with two option tiles: Incidents and Notes,
 * each showing its total and linking to its module.
 */
function ActivitiesCard({
  totalIncidents,
  totalNotes,
}: {
  totalIncidents: number;
  totalNotes: number;
}) {
  return (
    <Dialog>
      <DialogTrigger
        className="group/metric block w-full rounded-card text-left focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:outline-none"
        aria-label="Activities"
      >
        <StatCardShell icon={ClipboardList} tone="danger">
          <p className="font-heading text-base leading-tight font-bold tracking-tight">
            Activities
          </p>
          <p className="mt-0.5 truncate text-[12px] font-medium text-muted-foreground">
            Incidents &amp; Notes
          </p>
        </StatCardShell>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Activities</DialogTitle>
        </DialogHeader>
        <div className="grid grid-cols-2 gap-3">
          <Link
            href="/incidents"
            className="flex items-center gap-3 rounded-card bg-gradient-to-br from-danger to-danger/80 p-4 text-white shadow-sm transition-transform duration-200 hover:-translate-y-1 hover:shadow-lg focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
          >
            <AlertTriangle className="size-6 shrink-0" />
            <div className="min-w-0">
              <div className="font-heading font-semibold">Incidents</div>
              <div className="mt-0.5 text-xs font-medium opacity-90">
                Total: {totalIncidents}
              </div>
            </div>
          </Link>
          <Link
            href="/notes"
            className="flex items-center gap-3 rounded-card bg-gradient-to-br from-warning to-warning/80 p-4 text-white shadow-sm transition-transform duration-200 hover:-translate-y-1 hover:shadow-lg focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
          >
            <StickyNote className="size-6 shrink-0" />
            <div className="min-w-0">
              <div className="font-heading font-semibold">Notes</div>
              <div className="mt-0.5 text-xs font-medium opacity-90">
                Total: {totalNotes}
              </div>
            </div>
          </Link>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function MetricCards({
  metrics,
  isTeacher = false,
}: {
  metrics: DashboardMetrics;
  /** Hide the volume-count cards absent from the legacy teacher dashboard. */
  isTeacher?: boolean;
}) {
  /* A written role sees the counts of the modules it may open; built-in roles
     see them all. */
  const showStudents = useCan("students", "read") ?? true;
  const showStaff = useCan("staff", "read") ?? true;
  const showParents = useCan("parents", "read") ?? true;
  const showMedia = useCan("media", "read") ?? true;
  const showNotes = useCan("notes", "read") ?? true;
  const showIncidents = useCan("incidents", "read") ?? true;

  return (
    /*
     * One line, and the whole width to do it in.
     *
     * The tiles used to sit beside the attendance panel, wrapping onto a second
     * and third row. There are fewer of them now, and across the full width
     * they fit on one. A teacher has five — their Activities card stands where
     * the office's Notes and Incidents do — so the row divides by five for them
     * and by six for everyone else, and never leaves a gap at the end.
     */
    <div
      className={cn(
        "grid grid-cols-2 gap-2.5 sm:grid-cols-3",
        isTeacher ? "lg:grid-cols-5" : "lg:grid-cols-6",
      )}
    >
      {showStudents ? (
        <StatCard
          label="Students"
          value={metrics.totalStudents}
          icon={GraduationCap}
          tone="primary"
          href="/students"
        />
      ) : null}
      {/* Present/Absent live in the "Today Attendance" panel, not the metric pills. */}
      {showStaff ? (
        <StatCard
          label="Staff"
          value={metrics.activeStaff}
          icon={Users}
          tone="info"
          href="/staff"
        />
      ) : null}
      {showParents ? (
        <StatCard
          label="Parents"
          value={metrics.activeParents}
          icon={UsersRound}
          tone="warning"
          href="/parents"
        />
      ) : null}
      {showMedia ? (
        <StatCard
          label="Media"
          value={metrics.totalMedia}
          icon={Images}
          tone="info"
          href="/media"
        />
      ) : null}
      {/* Activities modal card — last card for teachers (legacy teacher dashboard). */}
      {isTeacher && (showNotes || showIncidents) ? (
        <ActivitiesCard
          totalIncidents={metrics.totalIncidents}
          totalNotes={metrics.totalNotes}
        />
      ) : null}
      {/* Volume counts not present on the legacy teacher dashboard — hidden for teachers. */}
      {!isTeacher ? (
        <>
          {showNotes ? (
            <StatCard
              label="Notes"
              value={metrics.totalNotes}
              icon={StickyNote}
              tone="cream"
              href="/notes"
            />
          ) : null}
          {showIncidents ? (
            <StatCard
              label="Incidents"
              value={metrics.totalIncidents}
              icon={AlertTriangle}
              tone="danger"
              href="/incidents"
            />
          ) : null}
        </>
      ) : null}
    </div>
  );
}
