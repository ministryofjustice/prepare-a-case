module.exports = (req, res, targetHearingId, noteId) => ({
  who: res.locals.user.username,
  subjectType: 'NOT_APPLICABLE',
  correlationId: req.id,
  details: {
    hearingId: req.params.hearingId,
    defendantId: req.params.defendantId,
    targetHearingId,
    ...(noteId != null ? { noteId } : {})
  }
})
