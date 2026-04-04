/**
 * Market validation service — validation reports (stub for Phase 3).
 * Named marketValidationService to avoid clash with existing validationService.js.
 */

import * as validationReportRepo from '../repos/validationReportRepo.js'
import { NotFoundError } from '../utils/errors.js'

export function getReport(id) {
  const report = validationReportRepo.findById(id)
  if (!report) throw new NotFoundError('ValidationReport', id)
  return report
}

export function getReportForProject(projectId) {
  return validationReportRepo.findByProjectId(projectId) || null
}

export function getReportForProposal(proposalId) {
  return validationReportRepo.findByProposalId(proposalId)
}

export function getReportForIdea(ideaId) {
  return validationReportRepo.findByIdeaId(ideaId)
}

export function triggerForProposal(_proposalId) {
  return { error: 'Not implemented' }
}

export function triggerForProject(_projectId) {
  return { error: 'Not implemented' }
}

export function triggerForIdea(_ideaId) {
  return { error: 'Not implemented' }
}
