/**
 * @module dex/revertBackends/osFileWrite
 * Compensating-action backend for recipes of type 'os_file_write'.
 *
 * STAGE 2.3 — stub. Real implementation needs osInventoryImporter.
 * importSingleFile() which requires refactoring the per-category importers
 * to accept an onlyPath option (docs/dex/08e-revert-mechanisms.md §7.4).
 * That's ~150 lines of refactor; landing in Stage 2.4 alongside the
 * revert_definition endpoint.
 *
 * Until then, this backend returns a not-implemented error. The toolbelt
 * will ledger the revert attempt; CEO gets a clear signal to handle the
 * OS definition revert manually for now.
 */

export async function apply(_recipe, _ctx) {
  return {
    ok: false,
    error: 'os_file_write_backend_not_implemented_yet_see_08e_72_and_stage_24',
    reason: 'pending_importer_refactor',
  }
}
