import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, Briefcase, MapPin } from "lucide-react";

import { ROUTES } from "@/config/routes";
import { htmlToPlainText } from "@/lib/format";
import { buildMetadata } from "@/lib/metadata";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { listAllJobs } from "@/features/vacancies";

export const metadata: Metadata = buildMetadata({
  title: "Careers",
  path: ROUTES.public.jobList,
});

/** Public job board (legacy `allJobList` / `/job-list`). Server-rendered list of open roles. */
export default async function JobListPage() {
  const jobs = await listAllJobs();

  return (
    <div className="space-y-8">
      <div className="space-y-2 text-center">
        <h1 className="text-3xl font-semibold">Join our team</h1>
        <p className="text-muted-foreground">
          Help us support our students. Explore our open positions below.
        </p>
      </div>

      {jobs.length === 0 ? (
        <p className="py-16 text-center text-muted-foreground">
          There are no open positions right now. Please check back soon.
        </p>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          {jobs.map((job) => (
            <Card key={job.id} className="transition-shadow hover:shadow-md">
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Briefcase className="size-4 text-primary" />
                  {job.title}
                </CardTitle>
                <CardDescription className="flex flex-wrap gap-3">
                  {job.location ? (
                    <span className="inline-flex items-center gap-1">
                      <MapPin className="size-3" /> {job.location}
                    </span>
                  ) : null}
                  {job.contract ? <span>{job.contract}</span> : null}
                </CardDescription>
              </CardHeader>
              <CardContent>
                {/* The teaser is three lines of the posting, so it has to be
                    the words rather than the markup they are stored in. */}
                <p className="line-clamp-3 text-sm text-muted-foreground">
                  {htmlToPlainText(job.description) ||
                    "View details to learn more."}
                </p>
                <Link
                  href={ROUTES.public.jobDetail(job.id)}
                  className="mt-4 inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline"
                >
                  View &amp; apply <ArrowRight className="size-3.5" />
                </Link>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
