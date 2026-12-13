import { staffDraftNamespace } from "@floorplanner/lib/runtime";
import { requireModeratorSession } from "@/lib/moderator-auth";
import { FloorplanEditorPage } from "@/app/floorplanner/editor-page";

export const dynamic = "force-dynamic";

export default async function ModeratorFloorplannerPage() {
  const session = await requireModeratorSession("/moderator/floorplanner");
  const hasDatabaseUrl = Boolean(process.env.DATABASE_URL?.trim());
  const hasCloudSessionSecret =
    (process.env.FLOORPLANNER_SESSION_SECRET?.trim().length ?? 0) >= 32;
  const cloudReady = hasDatabaseUrl && hasCloudSessionSecret;
  const missingEnvVars = [
    !hasDatabaseUrl ? "DATABASE_URL" : null,
    !hasCloudSessionSecret ? "FLOORPLANNER_SESSION_SECRET" : null,
  ].filter((value): value is string => Boolean(value));

  return (
    <div className="h-dvh overflow-hidden">
      <FloorplanEditorPage
        navigation={{
          href: "/moderator",
          label: "Back to Moderator",
          detail: cloudReady ? "Cloud save enabled" : `Cloud save not configured · ${missingEnvVars.join(", ")}`,
        }}
        cloudBasePath="/api/floorplanner"
        showLabel="Moderator Workspace"
        storageNamespace={staffDraftNamespace("moderator", session.user.id)}
      />
    </div>
  );
}
