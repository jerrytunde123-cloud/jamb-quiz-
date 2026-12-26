import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  const icons = [
    {
      src: "/logo.png",
      sizes: "500x500",
      type: "image/png",
      purpose: "any" as const,
    },
    {
      src: "/logo.png",
      sizes: "500x500",
      type: "image/png",
      purpose: "maskable" as const,
    },
  ];

  return {
    name: "UTME LAB · JAMB Mock Arena",
    short_name: "UTME LAB",
    description:
      "Practice 4-subject JAMB mock exams, track your weekly ranking and manage your wallet on UTME LAB.",
    start_url: "/",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#070a14",
    theme_color: "#070a14",
    icons,
    shortcuts: [
      {
        name: "JAMB Mock Exam",
        short_name: "Mock",
        description: "Start a 4-subject JAMB mock exam",
        url: "/mock",
        icons,
      },
      {
        name: "Weekly Ranking",
        short_name: "Weekly",
        description: "See this week's top mock scorers",
        url: "/weekly",
        icons,
      },
      {
        name: "Wallet & Plans",
        short_name: "Wallet",
        description: "Top up your wallet and unlock unlimited practice",
        url: "/wallet",
        icons,
      },
    ],
  };
}
