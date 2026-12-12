import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { FloorplanEditorPage } from "@/app/floorplanner/editor-page";
import { getFloorplannerWorkspaceSession } from "@/lib/floorplanner-workspace-auth";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Floor Planner Workspace",
  description: "Build and save your card-show floor plan.",
  robots: { index: false, follow: false },
};

export default async function FloorplannerWorkspacePage() {
  const session = await getFloorplannerWorkspaceSession();
  if (!session) {
    redirect("/floorplanner");
  }

  const returnHref =
    session.role === "ADMIN"
      ? "/admin"
      : session.role === "MODERATOR"
        ? "/moderator"
        : session.role === "ORGANIZER"
          ? "/promoter"
          : "/account";
  const showLabel = session.user.name?.trim() || "My Card Show";

  return (
    <div className="h-dvh overflow-hidden">
      <FloorplanEditorPage
        navigation={{
          href: returnHref,
          label: "Back to dashboard",
          detail: (session.role === "ORGANIZER" && session.accessSource === "subscription" ? "Promoter Pro · " : "") + `Up to ${session.maxCloudProjects} cloud ${session.maxCloudProjects === 1 ? "save" : "saves"}`,
          billing: session.accessSource === "subscription",
        }}
        cloudBasePath="/api/floorplanner"
        showLabel={showLabel}
        storageNamespace={`account-${session.user.id}`}
      />
    </div>
  );
}
