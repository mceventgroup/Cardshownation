ALTER TABLE floorplanner_cloud_layouts
  ADD COLUMN collaborators JSON NOT NULL DEFAULT ('[]'),
  ADD COLUMN public_key VARCHAR(36) COLLATE utf8mb4_bin NULL,
  ADD COLUMN published_map JSON NULL,
  ADD COLUMN published_revision INTEGER NULL,
  ADD UNIQUE INDEX floorplanner_public_key_idx (public_key);
