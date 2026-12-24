import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { getSubjects } from "@/lib/quiz";
import { MockExam } from "@/components/MockExam";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "JAMB Mock Exam · 4 Subjects · 20 Minutes",
  description:
    "Take a full 4-subject JAMB mock exam: Use of English plus any 3 subjects, 15 questions and 5 minutes per subject (20 minutes total). Weekly ranking with points for the top 3.",
};

export default async function MockPage() {
  const subjects = await getSubjects();

  return (
    <>
      <header className="topbar">
        <div className="brand">
          <Image
            src="/logo.png"
            alt="Success Academy Logo"
            width={42}
            height={42}
            className="logo-img"
            priority
          />
          <div>
            <h1>SUCCESS ACADEMY</h1>
            <span>UTME LAB · JAMB/WAEC Practice</span>
          </div>
        </div>
        <nav className="socials">
          <Link className="contact-link" href="/">
            <i className="fas fa-arrow-left" /> Home
          </Link>
          <Link className="contact-link" href="/weekly">
            <i className="fas fa-trophy" /> Weekly
          </Link>
        </nav>
      </header>
      <main className="container">
        <MockExam subjects={subjects} />
      </main>
    </>
  );
}
