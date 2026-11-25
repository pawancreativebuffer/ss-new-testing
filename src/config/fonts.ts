/**
 * App fonts, loaded via `next/font` (self-hosted, zero layout shift).
 * Exposed as CSS variables consumed by Tailwind's `--font-sans` / `--font-mono` /
 * `--font-heading`.
 *
 * Quicksand is the school's typeface — it is what the phone app sets for every
 * word it draws (`ss_mobile/tailwind.config.js`). The portal ran on Inter and
 * Poppins, which is how the same school ended up looking like two products; one
 * rounded family across both is most of what makes them feel like one.
 *
 * - `fontSans` (Quicksand)  — body and UI text.
 * - `fontHeading` (Quicksand) — headings and KPI numerals, the same family at
 *   heavier weights, so a card title and its number are cut from one cloth.
 * - `fontMono` (JetBrains)  — tabular/code contexts, where a rounded face is
 *   the wrong tool.
 */
import { JetBrains_Mono, Quicksand } from "next/font/google";

export const fontSans = Quicksand({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-sans",
  display: "swap",
});

export const fontHeading = Quicksand({
  subsets: ["latin"],
  weight: ["500", "600", "700"],
  variable: "--font-heading",
  display: "swap",
});

export const fontMono = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-mono",
  display: "swap",
});
