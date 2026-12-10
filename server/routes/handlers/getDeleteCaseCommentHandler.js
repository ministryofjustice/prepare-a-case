const commentAuditEvent = require('./commentAuditEvent')

const getDeleteCaseCommentHandler = ({ deleteCaseComment, auditOperation }) => async (req, res) => {
  const { params: { courtCode, hearingId, defendantId, commentId }, body: { caseId }, session } = req

  await auditOperation(
    'DELETE_CASE_COMMENT',
    commentAuditEvent(req, res, caseId, commentId),
    () => deleteCaseComment(caseId, defendantId, commentId)
  )

  session.deleteCommentSuccess = caseId
  res.redirect(302, `/${courtCode}/hearing/${hearingId}/defendant/${defendantId}/summary#caseComments`)
}

module.exports = getDeleteCaseCommentHandler
