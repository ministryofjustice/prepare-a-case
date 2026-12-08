const commentAuditEvent = require('./commentAuditEvent')

const getCancelCaseCommentDraftHandler = ({ deleteCaseCommentDraft, auditOperation }) => async (req, res) => {
  const { params: { courtCode, hearingId, defendantId, caseId } } = req

  await auditOperation(
    'DELETE_CASE_COMMENT_DRAFT',
    commentAuditEvent(req, res, caseId),
    () => deleteCaseCommentDraft(caseId, defendantId)
  )

  res.redirect(`/${courtCode}/hearing/${hearingId}/defendant/${defendantId}/summary#caseComments`)
}

module.exports = getCancelCaseCommentDraftHandler
