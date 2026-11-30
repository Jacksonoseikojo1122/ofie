import type { Metadata } from "next";
import Compare from "@/components/Compare";

export const metadata: Metadata = { title: "One family, five climates: Ofie" };

export default function Page() {
  return <Compare />;
}
