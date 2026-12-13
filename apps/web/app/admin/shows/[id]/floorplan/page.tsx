import { staffDraftNamespace } from "@floorplanner/lib/runtime";
import type { Metadata } from "next";
import { getLatestShowFloorplan } from "@/lib/floorplans";
import { requireAdminFloorplanAccess } from "@/lib/floorplan-auth";
import { FloorplanEditorPage } from "@/app/floorplanner/editor-page";

export const metadata: Metadata = {
  title: "Admin Show Floorplanner",
  description: "Review and edit a show floorplan as an admin.",
  robots: { index: false, follow: false },
};

export default async function AdminShowFloorplanPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const access = await requireAdminFloorplanAccess(id);
  const initialCloudLayout = await getLatestShowFloorplan(id);

  return (
    <div className="h-dvh overflow-hidden">
      <FloorplanEditorPage
        navigation={{
          href: `/admin/shows/${encodeURIComponent(id)}`,
          label: "Back to show",
          detail: access.show.title,
        }}
        cloudBasePath={`/api/floorplanner/shows/${id}`}
        initialCloudLayout={initialCloudLayout}
        showLabel={`${access.show.title} (Admin)`}
        storageNamespace={staffDraftNamespace("admin", access.actorUserId, id)}
      />
    </div>
  );
}
