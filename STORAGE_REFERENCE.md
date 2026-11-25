# 📁 Super School — File Storage & AWS S3 Integration Reference Guide

This document serves as the **single source of truth and practical developer reference** for how file uploads, replacements/edits, and URL resolutions work across the entire Super School platform (`ss_new`).

---

## 📑 Table of Contents

1. [Architecture Overview](#1-architecture-overview)
2. [Bucket & Environment Configuration](#2-bucket--environment-configuration)
3. [S3 Folder & Key Structure Reference](#3-s3-folder--key-structure-reference)
4. [How to Upload Files](#4-how-to-upload-files)
5. [How to Edit & Replace Files (Auto-Cleanup)](#5-how-to-edit--replace-files-auto-cleanup)
6. [How to Fetch / View Files (Pre-Signed URLs)](#6-how-to-fetch--view-files-pre-signed-urls)
7. [API Endpoint for Dynamic URL Resolution](#7-api-endpoint-for-dynamic-url-resolution)
8. [Frontend Rendering & Best Practices](#8-frontend-rendering--best-practices)

---

## 1. Architecture Overview

Super School uses a **direct AWS S3 integration** (`@aws-sdk/client-s3`) for production file persistence with automatic pre-signed SigV4 URLs for private, secure asset delivery.

```
┌─────────────────┐       ┌────────────────────────┐       ┌──────────────────────┐
│  Browser / UI   │ ────► │  Next.js Server Action │ ────► │    AWS S3 Bucket     │
│ (Upload / Form) │       │   (`saveUpload(...)`)  │       │ (Direct Multi-part)  │
└─────────────────┘       └────────────────────────┘       └──────────────────────┘
                                      │                               ▲
                                      ▼                               │
                          ┌────────────────────────┐                  │
                          │     MySQL Database     │                  │
                          │  (Stores relative key) │                  │
                          └────────────────────────┘                  │
                                      │                               │
                                      ▼                               │
                          ┌────────────────────────┐                  │
                          │   `resolveMediaUrl`    │ ─────────────────┘
                          │ (Generates Signed URL) │ (SigV4 1hr Expiry)
                          └────────────────────────┘
```

---

## 2. Bucket & Environment Configuration

All S3 credentials and bucket details are configured via environment variables in `.env` (`.env.example` contains placeholders):

```env
STORAGE_DRIVER=s3
AWS_REGION=us-east-2
AWS_BUCKET_NAME=superschool-164397838027-us-east-2-an
AWS_ACCESS_KEY_ID=YOUR_AWS_ACCESS_KEY_ID
AWS_SECRET_ACCESS_KEY=YOUR_AWS_SECRET_ACCESS_KEY
AWS_S3_PRESIGNED_EXPIRY_SECONDS=3600
```

---

## 3. S3 Folder & Key Structure Reference

| Module / Asset Type           | S3 Key Prefix / Path Structure                            | Database Stored Value Example                           | File Types                     |
| ----------------------------- | --------------------------------------------------------- | ------------------------------------------------------- | ------------------------------ |
| **Student Avatars**           | `storage/images/{timestamp}-{hash}.jpg`                   | `storage/images/1740-ab12.jpg` or `student.jpg`         | `.jpg`, `.png`, `.webp`        |
| **Staff / Teacher Avatars**   | `storage/images/{timestamp}-{hash}.png`                   | `storage/images/1740-cd34.png` or `teacher.jpg`         | `.jpg`, `.png`, `.webp`        |
| **Notes Attachments**         | `storage/file/{filename.pdf}`                             | `storage/file/progress_report.pdf`                      | `.pdf`, `.png`, `.jpg`, `.doc` |
| **Documents (Blank / Forms)** | `storage/file/documents/{filename.pdf}`                   | `storage/file/documents/enrollment.pdf`                 | `.pdf`                         |
| **Documents (Signed PDFs)**   | `storage/file/documents/{userId}signed_{ts}{file}.pdf`    | `storage/file/documents/42signed_174000_form.pdf`       | `.pdf`                         |
| **Incident Photos**           | `storage/images/incident/{timestamp}-{hash}.jpg`          | `storage/images/incident/1740-pic.jpg`                  | `.jpg`, `.png`                 |
| **Incident Signatures**       | `storage/incidents/{incidentId}/{filename.png}`           | `sign_url` = `incidents/37`, file = `6a1d7e314fd95.png` | `.png`                         |
| **Media / Daily Activity**    | `storage/media/file/{KidFolder}/{filename}`               | `storage/media/file/Bhawyanoor899/100065.jpg`           | `.jpg`, `.png`, `.mp4`, `.mov` |
| **Attendance & Sign-In/Out**  | `storage/attendance/{YYYY-MM-DD}/{KidStaffId}/{file.png}` | `sign_url` = `2026-08-25/John123`, file = `in_sign.png` | `.png`                         |
| **Messaging Attachments**     | `storage/file/message/{filename}`                         | `storage/file/message/chat_file.jpg`                    | `.jpg`, `.png`, `.pdf`         |

---

## 4. How to Upload Files

Use the unified storage functions in `@/server/storage`:

### 4.1. Uploading a Web `File` (Standard Form Upload)

```typescript
import { saveUpload } from "@/server/storage";

// In your server action / service:
export async function uploadStudentPhoto(studentId: number, file: File) {
  // Pass directory category (e.g. "images", "notes", "documents", "media")
  const stored = await saveUpload(file, "images");

  // stored.path = Canonical relative path for DB (e.g. "storage/images/174045-abc123.jpg")
  // stored.url  = Direct SigV4 Pre-signed S3 download URL

  await db.kids.update({
    where: { id: studentId },
    data: { image: stored.path },
  });

  return stored;
}
```

### 4.2. Uploading Base64 (Signature Pad / Canvas)

```typescript
import { saveBase64Upload } from "@/server/storage";

// Signature data URI from canvas ("data:image/png;base64,...")
export async function saveSignature(incidentId: number, dataUri: string) {
  const dir = `incidents/${incidentId}`;
  const stored = await saveBase64Upload(dataUri, dir);

  // stored.path = "storage/incidents/37/174045-def456.png"
  return stored;
}
```

### 4.3. Uploading Raw Bytes (Generated Stamped PDFs)

```typescript
import { saveBytes } from "@/server/storage";

export async function saveSignedPdf(pdfBytes: Uint8Array, fileName: string) {
  const stored = await saveBytes(pdfBytes, "documents", ".pdf");
  // stored.path = "storage/file/documents/174045-ghi789.pdf"
  return stored;
}
```

---

## 5. How to Edit & Replace Files (Auto-Cleanup)

When updating a record with a new file, **always delete the previous file** using `deleteUpload()` to keep S3 storage clean:

```typescript
import { deleteUpload, saveUpload } from "@/server/storage";

export async function updateTeacherAvatar(
  teacherId: number,
  newImageFile?: File | null,
) {
  const existing = await repo.findTeacher(teacherId);
  if (!existing) throw new Error("Teacher not found");

  let imagePath = existing.image;

  if (newImageFile) {
    // 1. Upload new image to S3
    const stored = await saveUpload(newImageFile, "images");
    imagePath = stored.path;

    // 2. Delete old image from S3 (automatic orphan cleanup)
    if (existing.image) {
      await deleteUpload(existing.image);
    }
  }

  // 3. Update DB
  await repo.updateTeacher(teacherId, { image: imagePath });
  return imagePath;
}
```

---

## 6. How to Fetch / View Files (Pre-Signed URLs)

Because S3 objects are stored privately, always resolve pre-signed URLs on the server before passing DTOs to UI components:

```typescript
import { resolveMediaUrl } from "@/server/storage";

export async function getStudentDetail(studentId: number) {
  const kid = await repo.findKid(studentId);
  if (!kid) return null;

  // Resolves to AWS S3 SigV4 Pre-signed URL (1 hour expiry)
  const imageUrl = await resolveMediaUrl(kid.image, {
    category: "images",
    expiresIn: 3600,
  });

  return {
    id: kid.id,
    name: kid.name,
    image: kid.image,
    image_url: imageUrl, // Safe for <img src="..." /> or <AvatarImage src="..." />
  };
}
```

### Attendance & Incident Signatures (Folder + File Joining)

```typescript
// Attendance punch signature resolution:
const inSignUrl = await resolveMediaUrl(
  row.sign_url && row.in_file_name
    ? `${row.sign_url.replace(/\/+$/, "")}/${row.in_file_name}`
    : row.in_file_name,
  { category: "attendance", expiresIn: 3600 },
);

// Incident signature resolution:
const teacherSignUrl = await resolveMediaUrl(
  incident.sign_url && incident.teacher_sign_file
    ? `${incident.sign_url.replace(/\/+$/, "")}/${incident.teacher_sign_file}`
    : incident.teacher_sign_file,
  { category: "incidents", expiresIn: 3600 },
);
```

---

## 7. Resolving a URL on demand

There used to be a `GET /api/storage/presigned-url` here, which turned any key
in the bucket into a signed link for whoever asked. Nothing in the portal or
the app ever called it, and it was a second way to the files that the gate on
`/api/uploads/[...path]` had to be taught about separately — so it was removed
rather than guarded.

A page that needs a link to a stored file has two ways in, both of which carry
the rules with them:

- **Reading one**: use the path the API already gives you (`uploadUrl()` builds
  `/uploads/<key>`), which goes through `/api/uploads/[...path]`. Files in a
  private folder — pick-up signatures, incident signatures — need a signed-in
  reader there, and an incident's signature needs one who may read that report.
- **Saving one**: `fileDownloadUrlAction` in `src/features/uploads/actions.ts`
  signs the key with `Content-Disposition: attachment`, asks the same question
  the route does, and is what the download buttons use.

---

## 8. Frontend Rendering & Best Practices

### 8.1. Native `<a>` Links vs Next.js `<Link>` for S3 Assets

> **CRITICAL RULE:** For external S3 files and pre-signed download URLs, **NEVER** use `<Link>` from `next/link`. `<Link>` intercepts client-side routing and will cause `404` errors.
>
> **Always use native HTML `<a>` tags:**

```tsx
// ✅ CORRECT:
<a
  href={item.file_url}
  target="_blank"
  rel="noopener noreferrer"
  className="inline-flex items-center gap-2 text-primary hover:underline"
>
  <Download className="size-4" />
  View Attachment
</a>

// ❌ INCORRECT (Do NOT use for S3 links):
// <Link href={item.file_url}>View Attachment</Link>
```

### 8.2. Avatar Component Rendering

```tsx
import { getInitials } from "@/lib/format";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";

export function UserAvatar({
  name,
  imageUrl,
}: {
  name: string;
  imageUrl?: string | null;
}) {
  return (
    <Avatar className="size-10">
      <AvatarImage src={imageUrl ?? undefined} alt={name} />
      <AvatarFallback>{getInitials(name)}</AvatarFallback>
    </Avatar>
  );
}
```

---

_Last Updated: 2026-08-25 | Super School Engineering Team_
