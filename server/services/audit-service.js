const { AuditServiceFactory } = require('@ministryofjustice/hmpps-audit-client')
const logger = require('../log')

const auditService = AuditServiceFactory.configureFromEnv(logger)

const send = async event => {
  try {
    await auditService.logAuditEvent(event, {
      logOnError: true,
      throwOnError: false
    })
  } catch (error) {
    logger.error(error, 'Unexpected error sending audit event')
  }
}

const auditOperation = async (action, event, operation) => {
  await send({ ...event, what: `${action}_ATTEMPT` })

  let result
  try {
    result = await operation()
  } catch (error) {
    await send({
      ...event,
      what: `${action}_FAILURE`,
      details: {
        ...event.details,
        failureReason: error.auditFailureReason || 'Unable to complete operation'
      }
    })
    throw error
  }

  await send({ ...event, what: `${action}_SUCCESS` })
  return result
}

module.exports = { auditOperation }
