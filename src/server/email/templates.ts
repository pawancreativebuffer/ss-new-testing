import "server-only";

/**
 * Transactional email templates (Phase 9) — minimal HTML for the in-scope mailables. The
 * legacy app rendered Blade-markdown mails from `team@superschool.org`; these reproduce the
 * password-reset mail. Commerce/registration mailables land with Phase 10.
 */

const BRAND = "#d85a30"; // terracotta brand colour

function shell(title: string, bodyHtml: string): string {
  return `<!doctype html><html><body style="margin:0;background:#f5f3f0;font-family:Arial,Helvetica,sans-serif;color:#333">
  <div style="max-width:560px;margin:24px auto;background:#fff;border-radius:12px;overflow:hidden;border:1px solid #eee">
    <div style="background:${BRAND};padding:20px 24px;color:#fff;font-size:18px;font-weight:bold">Super School</div>
    <div style="padding:24px">
      <h2 style="margin:0 0 12px;font-size:18px;color:#222">${title}</h2>
      ${bodyHtml}
    </div>
    <div style="padding:16px 24px;color:#999;font-size:12px;border-top:1px solid #eee">Super School · Plantation, FL</div>
  </div></body></html>`;
}

export function jobApplicationEmail(data: {
  name: string;
  email: string;
  phone: string | null;
  position: string;
  experience: string | null;
  resumeUrl: string | null;
}): { subject: string; html: string; text: string } {
  const subject = `New job application: ${data.position}`;
  const rows = [
    ["Name", data.name],
    ["Email", data.email],
    ["Phone", data.phone ?? "—"],
    ["Position", data.position],
    ["Experience", data.experience ?? "—"],
  ]
    .map(
      ([k, v]) =>
        `<tr><td style="padding:6px 12px;color:#777;font-size:13px">${k}</td><td style="padding:6px 12px;font-size:13px">${v}</td></tr>`,
    )
    .join("");
  const resume = data.resumeUrl
    ? `<p style="margin-top:16px"><a href="${data.resumeUrl}" style="color:${BRAND}">Download résumé</a></p>`
    : "";
  const html = shell(
    "New job application",
    `<table style="width:100%;border-collapse:collapse">${rows}</table>${resume}`,
  );
  const text = `New job application: ${data.position}\n\nName: ${data.name}\nEmail: ${data.email}\nPhone: ${data.phone ?? "—"}\nExperience: ${data.experience ?? "—"}\n${data.resumeUrl ? `Résumé: ${data.resumeUrl}` : ""}`;
  return { subject, html, text };
}

/**
 * Donation thank-you (legacy `App\Mail\MakeDonation`, subject "Thanks for the Donation!").
 * Sent to the dedicatee email when a website donation completes. `amount` is a formatted
 * currency string (e.g. "$50.00").
 */
export function donationThankYouEmail(data: { name: string; amount: string }): {
  subject: string;
  html: string;
  text: string;
} {
  const subject = "Thanks for the Donation!";
  const html = shell(
    "Thank you for your donation",
    `<p style="font-size:14px;line-height:1.6">Dear ${data.name},</p>
     <p style="font-size:14px;line-height:1.6">Thank you so much for your generous donation of <strong>${data.amount}</strong> to Super School. Your support helps us care for and educate our students.</p>
     <p style="font-size:14px;line-height:1.6">With gratitude,<br>The Super School Team</p>`,
  );
  const text = `Dear ${data.name},\n\nThank you so much for your generous donation of ${data.amount} to Super School. Your support helps us care for and educate our students.\n\nWith gratitude,\nThe Super School Team`;
  return { subject, html, text };
}

/**
 * Camp registration thank-you to the parent (legacy `App\Mail\SummerRegistration`, subject
 * "Thanks for the Registration!"). The invoice PDF is attached by the caller.
 */
export function campRegistrationEmail(data: { name: string; amount: string }): {
  subject: string;
  html: string;
  text: string;
} {
  const subject = "Thanks for the Registration!";
  const html = shell(
    "Summer camp registration confirmed",
    `<p style="font-size:14px;line-height:1.6">Dear ${data.name},</p>
     <p style="font-size:14px;line-height:1.6">Thank you for your Summer Camp registration of <strong>${data.amount}</strong> to Super School. We can't wait to see you this summer! Your invoice is attached.</p>
     <p style="font-size:14px;line-height:1.6">Warm regards,<br>The Super School Team</p>`,
  );
  const text = `Dear ${data.name},\n\nThank you for your Summer Camp registration of ${data.amount} to Super School. We can't wait to see you this summer! Your invoice is attached.\n\nWarm regards,\nThe Super School Team`;
  return { subject, html, text };
}

/**
 * Admin alert for a new camp registration (legacy `App\Mail\AdminSummerRegistration`, subject
 * "New Summer Registration on Super School").
 */
export function campAdminEmail(data: {
  studentName: string | null;
  parentName: string | null;
  email: string | null;
  phone: string | null;
  schoolName: string | null;
  date: string | null;
}): { subject: string; html: string; text: string } {
  const subject = "New Summer Registration on Super School";
  const rows = [
    ["Student Name", data.studentName ?? "—"],
    ["Parent / Guardian", data.parentName ?? "—"],
    ["Parent Email", data.email ?? "—"],
    ["Phone Number", data.phone ?? "—"],
    ["School Name", data.schoolName ?? "—"],
    ["Date", data.date ?? "—"],
  ]
    .map(
      ([k, v]) =>
        `<tr><td style="padding:6px 12px;color:#777;font-size:13px">${k}</td><td style="padding:6px 12px;font-size:13px">${v}</td></tr>`,
    )
    .join("");
  const html = shell(
    "New summer camp registration",
    `<p style="font-size:14px;line-height:1.6">We received a new summer camp registration.</p>
     <table style="width:100%;border-collapse:collapse">${rows}</table>`,
  );
  const text = `New summer camp registration\n\nStudent: ${data.studentName ?? "—"}\nParent: ${data.parentName ?? "—"}\nEmail: ${data.email ?? "—"}\nPhone: ${data.phone ?? "—"}\nSchool: ${data.schoolName ?? "—"}\nDate: ${data.date ?? "—"}`;
  return { subject, html, text };
}

/**
 * Incomplete-shift alert to a teacher (legacy `IncompleteShiftMail`, sent by `shift:check-overdue`
 * when the last 3 working days were all clocked in >30 min late).
 */
export function incompleteShiftEmail(data: {
  teacherName: string;
  rows: { date: string; intime: string; shiftName: string }[];
}): { subject: string; html: string; text: string } {
  const subject = "Your recent shift hours need attention";
  const rows = data.rows
    .map(
      (r) =>
        `<tr><td style="padding:6px 12px;font-size:13px">${r.date}</td><td style="padding:6px 12px;font-size:13px">${r.shiftName}</td><td style="padding:6px 12px;font-size:13px">${r.intime}</td></tr>`,
    )
    .join("");
  const html = shell(
    "Shift hours not completed",
    `<p style="font-size:14px;line-height:1.6">Hi ${data.teacherName},</p>
     <p style="font-size:14px;line-height:1.6">Our records show your sign-in time was more than 30 minutes late on each of the last three working days. Please review your schedule and reach out to your administrator if anything looks wrong.</p>
     <table style="width:100%;border-collapse:collapse;margin-top:8px">
       <tr><th style="text-align:left;padding:6px 12px;color:#777;font-size:12px">Date</th><th style="text-align:left;padding:6px 12px;color:#777;font-size:12px">Shift</th><th style="text-align:left;padding:6px 12px;color:#777;font-size:12px">Clock-in</th></tr>
       ${rows}
     </table>`,
  );
  const text = `Hi ${data.teacherName},\n\nYour sign-in time was more than 30 minutes late on each of the last three working days:\n${data.rows.map((r) => `- ${r.date} (${r.shiftName}): ${r.intime}`).join("\n")}\n\nPlease review your schedule.`;
  return { subject, html, text };
}

/**
 * Upcoming-shift reminder (legacy `UpcomingShiftReminderMail`, sent by
 * `shift:upcoming-shift-reminder` the day before a new shift assignment takes effect).
 */
export function upcomingShiftReminderEmail(data: {
  teacherName: string;
  shiftName: string;
  startTime: string;
  endTime: string;
  effectiveFrom: string;
}): { subject: string; html: string; text: string } {
  const subject = "Your shift changes tomorrow";
  const html = shell(
    "Upcoming shift reminder",
    `<p style="font-size:14px;line-height:1.6">Hi ${data.teacherName},</p>
     <p style="font-size:14px;line-height:1.6">Starting <strong>${data.effectiveFrom}</strong>, your shift is <strong>${data.shiftName}</strong> (${data.startTime} – ${data.endTime}). See you there!</p>`,
  );
  const text = `Hi ${data.teacherName},\n\nStarting ${data.effectiveFrom}, your shift is ${data.shiftName} (${data.startTime} - ${data.endTime}).`;
  return { subject, html, text };
}

export function passwordResetEmail(resetUrl: string): {
  subject: string;
  html: string;
  text: string;
} {
  const subject = "Reset your Super School password";
  const html = shell(
    "Reset your password",
    `<p style="font-size:14px;line-height:1.6">We received a request to reset your password. Click the button below to choose a new one. This link expires in 60 minutes.</p>
     <p style="margin:24px 0"><a href="${resetUrl}" style="background:${BRAND};color:#fff;text-decoration:none;padding:12px 20px;border-radius:8px;font-size:14px;display:inline-block">Reset password</a></p>
     <p style="font-size:12px;color:#777">If you didn't request this, you can safely ignore this email. Or copy this link:<br><span style="word-break:break-all">${resetUrl}</span></p>`,
  );
  const text = `Reset your Super School password\n\nOpen this link to choose a new password (expires in 60 minutes):\n${resetUrl}\n\nIf you didn't request this, ignore this email.`;
  return { subject, html, text };
}
