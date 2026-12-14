module.exports = (req, res, hearingOutcomeState, previousOutcomeType) => ({
  who: res.locals.user.username,
  subjectType: 'NOT_APPLICABLE',
  correlationId: req.id,
  details: {
    hearingId: req.params.hearingId,
    defendantId: req.params.defendantId,
    targetHearingId: req.body.targetHearingId,
    targetDefendantId: req.body.targetDefendantId,
    hearingOutcomeType: req.body.hearingOutcomeType,
    ...(hearingOutcomeState && { hearingOutcomeState }),
    ...(previousOutcomeType && { previousOutcomeType })
  }
})
