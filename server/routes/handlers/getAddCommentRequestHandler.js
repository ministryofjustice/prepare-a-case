const trackEvent = require('../../utils/analytics')
const commentAuditEvent = require('./commentAuditEvent')

const getAddCaseCommentHandler = caseService => async (req, res) => {
  const { params: { courtCode, hearingId, defendantId }, session, body: { caseId, comment } } = req

  await caseService.auditOperation(
    'CREATE_CASE_COMMENT',
    commentAuditEvent(req, res, caseId),
    async () => {
      if (!comment) {
        return { failureReason: 'Comment was empty' }
      }

      await caseService.addCaseComment(caseId, defendantId, comment, res.locals.user.name)
      return {}
    },
    result => result.failureReason
  )

  if (!comment) {
    session.caseCommentBlankError = true
  } else {
    // Delete any draft so a late-arriving auto-save doesn't re-populate the textarea
    await caseService.deleteCaseCommentDraft(caseId, defendantId)

    if (!res.locals.user.name) {
      trackEvent('PiCAddCaseCommentNoName')
    }

    // todo remove?
    trackEvent('PiCCaseCommentSuccess', {
      court: courtCode,
      caseId
    })
  }

  res.redirect(`/${courtCode}/hearing/${hearingId}/defendant/${defendantId}/summary#caseComments`)
}

module.exports = getAddCaseCommentHandler
