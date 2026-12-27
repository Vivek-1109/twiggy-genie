import type { Metadata } from "next";
import "./style.css";

export const metadata: Metadata = {
  title: "Twiggy Genie | Your food planner",
  description: "Plan dinner, compare options and order with Twiggy Genie.",
};
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body>{children}</body></html>;
}
