const logger = require('../../log')
const trackEvent = require('../../utils/analytics')
const commentAuditEvent = require('./commentAuditEvent')

const getAutoSaveCaseCommentHandler = ({ saveDraftCaseComment, auditOperation }) => async (req, res) => {
  const { body: { caseId, comment }, params: { defendantId } } = req
  const isFailedResponse = response => response.status < 200 || response.status > 399

  if (comment) {
    // We don't currently know if a draft is being created or edited, so it will be recorded as EDIT
    const response = await auditOperation(
      'EDIT_CASE_COMMENT_DRAFT',
      commentAuditEvent(req, res, caseId),
      () => saveDraftCaseComment(caseId, defendantId, comment, res.locals.user.name),
      result => isFailedResponse(result)
        ? 'An error occurred when attempting to save comment draft'
        : undefined
    )

    if (isFailedResponse(response)) {
      logger.warn('Error while saving comment draft', { status: response.status, response: response.data, caseId })
    }
    if (!res.locals.user.name) {
      trackEvent('PiCAutoSaveCaseCommentNoName')
    }
    res.send(response.data, response.status)
  } else {
    logger.warn('Empty comment received to auto-save', { caseId })
    res.sendStatus(200)
  }
}

module.exports = getAutoSaveCaseCommentHandler
