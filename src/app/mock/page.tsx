import type { Metadata } from "next";
import { getSubjects } from "@/lib/quiz";
import { MockExam } from "@/components/MockExam";
import { ArenaShell } from "@/components/ArenaShell";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "JAMB Mock Exam · 4 Subjects · 20 Minutes",
  description:
    "Take a full 4-subject JAMB mock exam: Use of English plus any 3 subjects, 15 questions and 5 minutes per subject (20 minutes total). Weekly ranking with points for the top 3.",
};

export default async function MockPage() {
  const subjects = await getSubjects();

  return (
    <ArenaShell>
      <MockExam subjects={subjects} />
    </ArenaShell>
  );
}
