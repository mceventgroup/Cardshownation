import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { FloorplanEditorPage } from "@/app/floorplanner/editor-page";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Floor Planner Test Workspace",
  robots: { index: false, follow: false },
};

export default async function FloorplannerTestWorkspacePage({
  searchParams,
}: { searchParams: Promise<{ privacy?: string }> }) {
  if (process.env.CSN_DATA_MODE !== "fixture") {
    notFound();
  }

  const checkAccess = (await searchParams).privacy === "1";
  return (
    <div className="h-dvh overflow-hidden">
      <FloorplanEditorPage
        cloudBasePath="/api/floorplanner"
        showLabel="Fixture Floor Planner"
        storageNamespace={checkAccess ? "account-fixture" : "e2e-floorplanner"}
      />
    </div>
  );
}
