import { staffDraftNamespace } from "@floorplanner/lib/runtime";
import { requireAdminSession } from "@/lib/admin-auth";
import { FloorplanEditorPage } from "@/app/floorplanner/editor-page";

export const dynamic = "force-dynamic";

export default async function AdminFloorplannerPage() {
  const session = await requireAdminSession("/admin/floorplanner");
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
          href: "/admin",
          label: "Back to Admin",
          detail: cloudReady ? "Cloud save enabled" : `Cloud save not configured · ${missingEnvVars.join(", ")}`,
        }}
        cloudBasePath="/api/floorplanner"
        showLabel="Admin Workspace"
        storageNamespace={staffDraftNamespace("admin", session.user.id)}
      />
    </div>
  );
}
