import { staffDraftNamespace } from "@floorplanner/lib/runtime";
import type { Metadata } from "next";
import { getLatestShowFloorplan } from "@/lib/floorplans";
import { requirePromoterFloorplanAccess } from "@/lib/floorplan-auth";
import { FloorplanEditorPage } from "@/app/floorplanner/editor-page";

export const metadata: Metadata = {
  title: "Promoter Show Floorplanner",
  description: "Build and manage a show floorplan from the promoter portal.",
  robots: { index: false, follow: false },
};

export default async function PromoterShowFloorplanPage({
  params,
}: {
  params: Promise<{ showId: string }>;
}) {
  const { showId } = await params;
  const access = await requirePromoterFloorplanAccess(showId);
  const initialCloudLayout = await getLatestShowFloorplan(showId);

  return (
    <div className="h-dvh overflow-hidden">
      <FloorplanEditorPage
        navigation={{
          href: "/promoter",
          label: "Back to portal",
          detail: access.show.title,
        }}
        cloudBasePath={`/api/floorplanner/shows/${showId}`}
        initialCloudLayout={initialCloudLayout}
        showLabel={access.show.title}
        storageNamespace={staffDraftNamespace("promoter", access.actorUserId, showId)}
      />
    </div>
  );
}
