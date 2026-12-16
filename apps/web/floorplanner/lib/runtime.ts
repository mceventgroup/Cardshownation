type FloorplannerRuntimeConfig = {
  cloudBasePath: string
  storageNamespace: string
  showLabel: string
}

const DEFAULT_RUNTIME_CONFIG: FloorplannerRuntimeConfig = {
  cloudBasePath: "",
  storageNamespace: "default",
  showLabel: "Floorplanner",
}

let runtimeConfig: FloorplannerRuntimeConfig = { ...DEFAULT_RUNTIME_CONFIG }

export function configureFloorplannerRuntime(nextConfig: Partial<FloorplannerRuntimeConfig>): void {
  runtimeConfig = {
    ...runtimeConfig,
    ...nextConfig,
  }
}

export function getFloorplannerCloudBasePath(): string {
  return runtimeConfig.cloudBasePath
}

export function getFloorplannerStorageNamespace(): string {
  return runtimeConfig.storageNamespace
}

export function getFloorplannerShowLabel(): string {
  return runtimeConfig.showLabel
}

/** Old role-only and show-only drafts have no verifiable owner. Never adopt them. */
export function staffDraftNamespace(role: 'admin' | 'moderator' | 'promoter', userId: string, showId?: string) {
  if (!userId || showId === '') throw new Error('Missing draft owner or show')
  return ['private', role, userId, ...(showId ? ['show', showId] : [])].map(encodeURIComponent).join('/')
}

// The server derives the actor from the session. This extra check stops a tab
// with a prior user's data from reading or auto-saving under a new sign-in.
export const WORKSPACE_HEADER = 'x-floorplanner-workspace'

export function matchesWorkspace(headers: Headers, userId: string, role: string, showId?: string) {
  const expected = headers.get(WORKSPACE_HEADER)
  if (!expected || !userId) return false
  if (!showId && expected === 'account-' + userId) return true
  if (role !== 'admin' && role !== 'moderator' && role !== 'promoter') return false
  return expected === staffDraftNamespace(role, userId, showId)
}
