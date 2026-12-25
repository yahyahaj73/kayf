/** Row shape and column list shared by the release modules. */
export interface ReleaseRow {
  id: string;
  version_code: number;
  version_name: string;
  size_bytes: number;
  sha256: string;
  signer_sha256: string;
  status: "draft" | "testing" | "published" | "archived" | "withdrawn";
  mandatory: boolean;
  was_mandatory: boolean;
  notes: string;
  commit_sha: string | null;
  update_signature: string | null;
  owner_verified_at: Date | null;
  created_at: Date;
  published_at: Date | null;
  has_file?: boolean;
}

export const COLUMNS = `r.id, r.version_code, r.version_name, r.size_bytes, r.sha256, r.signer_sha256,
  r.status, r.mandatory, r.was_mandatory, r.notes, r.commit_sha, r.update_signature,
  r.owner_verified_at, r.created_at, r.published_at`;
