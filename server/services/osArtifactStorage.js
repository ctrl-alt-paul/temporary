/**
 * @module osArtifactStorage
 * Filesystem persistence helper for OS evidence artifacts. Stores files
 * under `{root}/attempts/{attemptId}/{filename}` so paths remain stable
 * across task reset/reject and never depend on /tmp.
 *
 * The root defaults to `OS_ARTIFACTS_DIR` from server/config.js but can be
 * overridden per-call (tests use a tempdir).
 *
 * Phase 3 Task 01 — backs osEvidenceService.attachArtifact.
 */
import fs from 'node:fs'
import path from 'node:path'
import { OS_ARTIFACTS_DIR } from '../config.js'

/** Resolve the on-disk directory for an attempt. Creates it if missing. */
export function getAttemptDir(attemptId, root = OS_ARTIFACTS_DIR) {
  if (!attemptId) throw new Error('attemptId is required')
  const dir = path.join(root, 'attempts', attemptId)
  fs.mkdirSync(dir, { recursive: true })
  return dir
}

/**
 * Write an artifact file under an attempt directory and return the
 * relative path (`attempts/{attemptId}/{filename}`) that should be stored
 * in `os_artifacts.path_or_ref`.
 */
export function writeArtifactFile(attemptId, filename, content, root = OS_ARTIFACTS_DIR) {
  const dir = getAttemptDir(attemptId, root)
  const safeName = sanitiseFilename(filename)
  const absPath = path.join(dir, safeName)
  // For nested artifact filenames like "reports/test.json", recreate the
  // intermediate directory.
  fs.mkdirSync(path.dirname(absPath), { recursive: true })
  fs.writeFileSync(absPath, content)
  return path.relative(root, absPath).split(path.sep).join('/')
}

/** Read an artifact file by its stored relative path. */
export function readArtifactFile(relativePath, root = OS_ARTIFACTS_DIR) {
  const absPath = path.join(root, relativePath)
  return fs.readFileSync(absPath, 'utf8')
}

/** Check whether an artifact file exists at the stored relative path. */
export function artifactFileExists(relativePath, root = OS_ARTIFACTS_DIR) {
  return fs.existsSync(path.join(root, relativePath))
}

/** Default filename for a given artifact_type. */
export function defaultFilenameForType(artifactType) {
  switch (artifactType) {
    case 'session_transcript': return 'transcript.jsonl'
    case 'jsonl_log':          return 'log.jsonl'
    case 'stdout_log':         return 'stdout.log'
    case 'stderr_log':         return 'stderr.log'
    case 'final_message':      return 'final.txt'
    case 'git_diff':           return 'diff.patch'
    case 'test_report':        return 'reports/test.json'
    case 'file_manifest':      return 'manifest.json'
    case 'parser_output':      return 'parser.json'
    case 'search_results':     return 'search.json'
    case 'validation_result':  return 'validation.json'
    case 'cost_record':        return 'cost.json'
    default:                   return `${artifactType}.txt`
  }
}

// Reject leading "/", parent traversal, and shell-relevant characters.
function sanitiseFilename(name) {
  if (!name) throw new Error('artifact filename is required')
  if (name.includes('..')) throw new Error(`unsafe artifact filename: ${name}`)
  return name.replace(/^\/+/, '')
}
