/**
 * Makes `.next/standalone` ready to upload to cPanel.
 *
 * Two things the plain build cannot know:
 *
 *  - Passenger sets `HOSTNAME` to the server's own hostname, and Next's
 *    standalone server binds to it, so Apache never reaches the app (every
 *    route but `/` answered 500). The host is pinned to loopback here.
 *  - The build runs on macOS, so `sharp` comes with a Darwin binary only.
 *    The Linux one is copied in beside it; sharp picks the right one at boot.
 *
 * Then it lays the folder out the way the server expects — static assets and
 * `public/` inside the standalone tree — and zips it.
 */
import { execSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";

const root = process.cwd();
const standalone = path.join(root, ".next", "standalone");
if (!existsSync(standalone)) {
  console.error("No .next/standalone — run `next build` first.");
  process.exit(1);
}

/* 1. Pin the host. */
const serverFile = path.join(standalone, "server.js");
const server = readFileSync(serverFile, "utf8").replace(
  "process.env.HOSTNAME || '0.0.0.0'",
  "'127.0.0.1'",
);
writeFileSync(serverFile, server);

/* 2. The assets the standalone tree does not carry. */
cpSync(
  path.join(root, ".next", "static"),
  path.join(standalone, ".next", "static"),
  {
    recursive: true,
  },
);
cpSync(path.join(root, "public"), path.join(standalone, "public"), {
  recursive: true,
});

/* 3. Linux sharp, beside the Darwin one the build produced. */
const img = path.join(standalone, "node_modules", "@img");
if (existsSync(img)) {
  const tmp = path.join(root, ".sharp-linux");
  rmSync(tmp, { recursive: true, force: true });
  mkdirSync(tmp, { recursive: true });
  writeFileSync(path.join(tmp, "package.json"), "{}");
  execSync(
    "npm install --no-save --silent --os=linux --cpu=x64 --libc=glibc sharp",
    {
      cwd: tmp,
      stdio: "inherit",
    },
  );
  for (const pkg of ["sharp-linux-x64", "sharp-libvips-linux-x64"]) {
    const from = path.join(tmp, "node_modules", "@img", pkg);
    if (existsSync(from))
      cpSync(from, path.join(img, pkg), { recursive: true });
  }
  rmSync(tmp, { recursive: true, force: true });
}

/* 4. The local .env travels with the build — the server has its own. */
rmSync(path.join(standalone, ".env"), { force: true });

/* 5. One file to upload. */
const zip = path.join(root, "ss-new-deploy.zip");
rmSync(zip, { force: true });
execSync(`cd "${standalone}" && zip -rq "${zip}" . -x "*.DS_Store"`, {
  stdio: "inherit",
});
console.log("\nReady: ss-new-deploy.zip");
