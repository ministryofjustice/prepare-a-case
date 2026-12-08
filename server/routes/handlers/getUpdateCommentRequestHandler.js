const trackEvent = require('../../utils/analytics')
const commentAuditEvent = require('./commentAuditEvent')

const getUpdateCaseCommentHandler = caseService => async (req, res) => {
  const { params: { courtCode, hearingId, defendantId }, body: { caseId, comment, commentId } } = req

  await caseService.auditOperation(
    'EDIT_CASE_COMMENT',
    commentAuditEvent(req, res, caseId, commentId),
    () => caseService.updateCaseComment(caseId, defendantId, commentId, comment, res.locals.user.name)
  )

  if (!res.locals.user.name) {
    trackEvent('PiCUpdateCaseCommentNoName')
  }

  res.redirect(`/${courtCode}/hearing/${hearingId}/defendant/${defendantId}/summary#caseComments`)
}

module.exports = getUpdateCaseCommentHandler
