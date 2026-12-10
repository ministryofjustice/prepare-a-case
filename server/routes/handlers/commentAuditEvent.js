module.exports = (req, res, caseId, commentId) => ({
  who: res.locals.user.username,
  subjectType: 'NOT_APPLICABLE',
  correlationId: req.id,
  details: {
    hearingId: req.params.hearingId,
    defendantId: req.params.defendantId,
    caseId,
    ...(commentId != null ? { commentId } : {})
  }
})
