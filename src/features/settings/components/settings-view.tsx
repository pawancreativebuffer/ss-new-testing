"use client";

/**
 * Settings — the app's screen, and only that: one card in the middle of the
 * page with the face at the top, the fields under it and Save at the foot.
 *
 * No password box and no approvals queue: the app carries neither, so neither
 * belongs here.
 */
import type { ProfileDetail } from "../types";
import { ProfileForm } from "./profile-form";

export function SettingsView({ profile }: { profile: ProfileDetail }) {
  return (
    <div className="mx-auto w-full max-w-2xl">
      <div className="rounded-card border border-border bg-card p-5 shadow-card">
        <ProfileForm profile={profile} />
      </div>
    </div>
  );
}
